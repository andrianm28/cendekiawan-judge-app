import { useCallback, useEffect, useMemo, useState } from 'react'
import { EMPTY_DELIBERATION } from '../domain/deliberation'
import { OVERALL } from '../domain/ranking'
import { canPutOnStage, canStepBack, defaultRunOrder, leftBehind, showFinished, stepCurrent, timerClock } from '../domain/runOrder'
import { categoryOf, categoryOfGroup, groupOf, teamOf, text } from '../event/config'
import { useConfigVersion, useEvent } from '../event/context'
import { averagedFinal, finalScore, isComplete, type PartialSheet, type Sheet as ScoreSheet } from '../event/rubric'
import { fmt } from '../event/texts'
import type { EventConfig, Team } from '../event/types'
import type { TieSummary } from '../domain/ties'
import type { Judge } from '../judges'
import type { ScoreRecord } from '../storage/scoreStore'
import type { Api, AuditEntry, ServerState } from '../sync/api'
import { Header } from './Header'
import { JudgeAvatar, JudgeBadge } from './JudgeBadge'
import { Leaderboard } from './Leaderboard'
import { PrintSheets } from './PrintSheets'
import { Results, type DeliberationIO } from './Results'
import { RunOrderList } from './RunOrderList'
import { SettingsTab } from './SettingsTab'
import { ScoreForm } from './ScoreForm'
import { TiePick } from './TiePick'
import { Timer } from './Timer'
import { VotePanel } from '../vote/VotePanel'
import { publicTeamPage } from '../vote/teamPage'
import { missingLinks } from '../domain/links'

type View = { kind: 'board' } | { kind: 'correct'; judge: Judge; team: Team } | { kind: 'results' } | { kind: 'print' } | { kind: 'leaderboard' } | { kind: 'tie'; tie: TieSummary } | { kind: 'judge'; judge: Judge } | { kind: 'settings' } | { kind: 'vote' }

/**
 * The operator's laptop: runs the stage (team on stage, running order, pitch timer),
 * tracks every judge's sheets, closes categories, corrects scores with a reason.
 */
export function OperatorBoard({ api, onLogout }: { api: Api; onLogout: () => void }) {
  const [state, setState] = useState<ServerState | null>(null)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [error, setError] = useState('')
  const [qrPick, setQrPick] = useState<'auto' | 'stage' | 'next'>('auto')
  const [view, setView] = useState<View>({ kind: 'board' })
  const [now, setNow] = useState(Date.now())
  const ev = useEvent()
  const TEAMS = ev.teams
  const t = (k: string, v?: Record<string, string | number>) => fmt(text(ev, k), v)
  const minutes = Math.round(ev.pitch.seconds / 6) / 10
  const catName = (id: string) => categoryOf(ev, id)?.name ?? id

  const refresh = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.state(), api.audit()])
      setState(s)
      setAudit(a)
      setNow(Date.now())
      setError('')
    } catch (e) {
      if ((e as { status?: number }).status === 401) return onLogout()
      setError('Cannot reach the server. Showing the last known state.')
    }
  }, [api, onLogout])
  useConfigVersion(state?.configVersion)

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => void refresh(), ev.timing.pollMs)
    return () => clearInterval(timer)
  }, [refresh, ev.timing.pollMs])

  const records: ScoreRecord[] = useMemo(() => (state?.scores ?? []).map((s) => ({ ...s, synced: true })), [state])
  const io: DeliberationIO = useMemo(() => ({
    load: async () => (await api.state()).deliberation ?? EMPTY_DELIBERATION,
    save: async (d) => void (await api.putDeliberation(d)),
    loadTies: async () => (await api.state()).tieBreaks ?? {},
    pickTie: async (category, teamId) => void (await api.pickTieWinner(category, teamId)),
    setManual: async (id, v) => void (await api.setManualAward(id, v)),
  }), [api])

  /** Runs an operator action; false when it failed (already told with an alert). */
  const act = async (fn: () => Promise<unknown>): Promise<boolean> => {
    let ok = true
    try {
      await fn()
    } catch (e) {
      ok = false
      // fetch fails with a TypeError (or an abort) when the laptop has no connection.
      const offline = e instanceof TypeError || (e instanceof Error && e.message === 'No answer from the server')
      window.alert(offline ? t('unreachable') : e instanceof Error ? e.message : String(e))
    }
    await refresh()
    return ok
  }

  if (view.kind === 'vote') return <VotePanel token={api.token ?? ''} onBack={() => setView({ kind: 'board' })} />
  if (view.kind === 'settings') return <SettingsTab api={api} onBack={() => { setView({ kind: 'board' }); void refresh() }} />
  if (view.kind === 'results') {
    return <Results records={records} judges={state?.judges} io={io} onBack={() => setView({ kind: 'board' })} />
  }
  if (view.kind === 'judge') {
    return (
      <JudgeEditor
        judge={view.judge}
        judges={state?.judges ?? []}
        onSave={async (change) => {
          await api.updateJudge(view.judge.id, change)
          await refresh()
          setView({ kind: 'board' })
        }}
        onBack={() => setView({ kind: 'board' })}
      />
    )
  }
  if (view.kind === 'tie') {
    return (
      <TiePick
        tie={view.tie}
        onPick={async (teamId) => {
          await api.pickTieWinner(view.tie.category, teamId)
          await refresh()
        }}
        onBack={() => setView({ kind: 'board' })}
      />
    )
  }
  if (view.kind === 'leaderboard') {
    return <Leaderboard records={records} judges={state?.judges.length} tieBreaks={state?.tieBreaks} updatedAt={state ? now : null} error={error} onBack={() => setView({ kind: 'board' })} teamPage={publicTeamPage} />
  }
  if (view.kind === 'print') return <PrintSheets judges={state?.judges ?? []} order={state?.runOrder.order} onBack={() => setView({ kind: 'board' })} />
  if (view.kind === 'correct') {
    return (
      <Correction
        judge={view.judge}
        team={view.team}
        record={records.find((r) => r.judgeId === view.judge.id && r.teamId === view.team.id)}
        onSave={(r, reason) => act(() => api.correctScore(view.judge.id, view.team.id, r, reason)).then((ok) => { if (ok) setView({ kind: 'board' }) })}
        onBack={() => setView({ kind: 'board' })}
      />
    )
  }

  const judges = state?.judges ?? []
  const submitted = records.filter((r) => r.status === 'submitted' && isComplete(ev, r.sheet)).length
  const expected = TEAMS.length * Math.max(judges.length, 1)
  const run = state?.runOrder ?? defaultRunOrder(TEAMS, ev.categories.map((c) => c.id))
  const offset = state ? Date.parse(state.serverTime) - now : 0
  const onStage = teamOf(ev, run.current)
  // Between teams the QR is for the team being moved to: the next one once the current pitch has started, else the one on stage.
  const upNext = showFinished(TEAMS, run) ? undefined : teamOf(ev, run.order[onStage ? run.order.indexOf(onStage.id) + 1 : 0])
  const qrWho = qrPick === 'auto' ? (onStage && !run.startedAt ? 'stage' : 'next') : qrPick
  const qrTarget = qrWho === 'stage' ? onStage : upNext
  const qrShown = teamOf(ev, run.qrTeam ?? null)
  const setRun = (body: Parameters<Api['putRunOrder']>[0]) => act(() => api.putRunOrder(body))
  const sheetOf = (judgeId: string, teamId: string) => records.find((x) => x.judgeId === judgeId && x.teamId === teamId)
  // Teams that have been on stage, from the change log (it is wiped with the event data).
  const presented = new Set(audit.filter((a) => a.action === 'now_presenting').map((a) => String(a.detail.teamId)))
  /** Names of the teams `target` would leave without a pitch, for a warning; empty when none. */
  const missed = (target: string | null) => leftBehind(TEAMS, run, target, presented).map((id) => teamOf(ev, id)?.appName ?? id)
  const putOnStage = (id: string) => {
    const team = teamOf(ev, id)!
    const skip = missed(id)
    const leaving = onStage && team.category !== onStage.category
    if (skip.length && !window.confirm(`Put ${team.appName} on stage? ${skip.join(', ')} ${skip.length === 1 ? 'has' : 'have'} not been on stage yet, and the show can never go back to ${skip.length === 1 ? 'it' : 'them'}.`)) return
    if (!skip.length && leaving && !window.confirm(`Leave ${catName(onStage.category)}? The show cannot come back to this category.`)) return
    void setRun({ current: id })
  }

  return (
    <div className="screen wide">
      <Header>
        <div className="bar-title"><strong>Operator</strong><span className="sub">{submitted} of {expected} score sheets submitted</span></div>
        <button className="link" onClick={() => window.open('/?screen=stage', 'judging-stage', 'popup,width=1280,height=720')}>{t('stageScreenButton')}</button>
        <button className="link" onClick={() => setView({ kind: 'leaderboard' })}>Leaderboard</button>
        <button className="link" onClick={() => setView({ kind: 'results' })}>Deliberation ›</button>
        <button className="link" onClick={() => setView({ kind: 'print' })}>Print sheets</button>
        <button className="link" data-testid="vote-tab" onClick={() => setView({ kind: 'vote' })}>Audience vote</button>
        <button className="link" data-testid="settings-tab" onClick={() => setView({ kind: 'settings' })}>{t('settingsTab')}</button>
        <button className="link" onClick={onLogout}>{t('logout')}</button>
      </Header>
      {error && <p className="banner">{error}</p>}
      {(() => {
        const gaps = TEAMS.map((x) => ({ x, m: missingLinks(x) })).filter((g) => g.m.length)
        return gaps.length > 0 && (
          <p className="banner" data-testid="missing-links">Missing links for the stage laptop: {gaps.map((g) => `${g.x.appName} (${g.m.join(', ')})`).join('; ')}</p>
        )
      })()}
      {!state ? <p className="muted">Loading…</p> : (
        <>
          <section className="card stage">
            <div className="stage-now">
              <span className="eyebrow">On stage</span>
              <strong className="stage-team">{onStage ? `${onStage.order}. ${onStage.appName}` : showFinished(TEAMS, run) ? 'All teams have presented' : 'Nobody yet'}</strong>
              {onStage && <span className="muted small">{onStage.teamName} · {onStage.university} · {catName(onStage.category)}</span>}
              {onStage && judges.length > 0 && (() => {
                const waiting = judges.filter((j) => sheetOf(j.id, onStage.id)?.status !== 'submitted')
                return (
                  <span className={waiting.length ? 'small submit-status wait' : 'small submit-status ok'}>
                    {judges.length - waiting.length}/{judges.length} judges submitted{waiting.length ? ` · waiting for ${waiting.map((j) => j.name).join(', ')}` : ' ✓'}
                  </span>
                )
              })()}
            </div>
            <div className="stage-controls">
              <button className="secondary" onClick={() => void setRun(stepCurrent(TEAMS, run, -1))} disabled={!canStepBack(TEAMS, run)}
                title={run.current && !canStepBack(TEAMS, run) ? 'The previous category has finished; the show does not go back to it' : undefined}>‹ Previous</button>
              {onStage && (
                <span className="stage-timer">
                  <Timer clock={timerClock(run, offset)} />
                  {run.startedAt && ev.pitch.pausable && (
                    <button className="secondary" onClick={() => void setRun({ timer: run.pausedAt ? 'resume' : 'pause' })}>
                      {run.pausedAt ? '▶ Resume' : '⏸ Pause'}
                    </button>
                  )}
                  <button className="secondary" onClick={() => {
                    if (!run.startedAt || window.confirm(`Reset the timer for ${onStage.appName} back to ${minutes} minutes?`)) void setRun({ timer: run.startedAt ? 'reset' : 'start' })
                  }}>
                    {run.startedAt ? 'Reset timer' : 'Start timer'}
                  </button>
                </span>
              )}
              <button className="primary compact" disabled={showFinished(TEAMS, run)} onClick={() => {
                const next = stepCurrent(TEAMS, run, 1).current
                const leaving = run.current && (!next || teamOf(ev, next)?.category !== onStage?.category)
                const waiting = onStage ? judges.filter((j) => sheetOf(j.id, onStage.id)?.status !== 'submitted') : []
                if (waiting.length && !window.confirm(`${waiting.map((j) => j.name).join(', ')} ${waiting.length === 1 ? 'has' : 'have'} not submitted ${onStage!.appName} yet. Move on anyway? Their tablets stay on this team until they submit.`)) return
                const skip = leaving ? missed(next ?? null) : []
                if (leaving && !window.confirm(`Leave ${catName(onStage!.category)}? ${skip.length ? `${skip.join(', ')} ${skip.length === 1 ? 'has' : 'have'} not been on stage yet. ` : ''}The show cannot come back to this category.`)) return
                void setRun(stepCurrent(TEAMS, run, 1))
              }}>
                {showFinished(TEAMS, run) ? 'Show finished' : !run.current ? 'Start with first team ›' : run.order.indexOf(run.current) === run.order.length - 1 ? 'Finish ›' : 'Next team ›'}
              </button>
            </div>
            <div className="row qr-toggle" data-testid="qr-toggle">
              <span className="muted small">
                {qrShown ? <><strong>QR is showing</strong> for {qrShown.appName} on the stage and presenter screens. It hides when you start the timer.</> : 'Show a QR to a team\'s public page on the stage and presenter screens, so the audience can scan it.'}
              </span>
              <select aria-label="QR for" value={qrWho} onChange={(e) => {
                const v = e.target.value as 'stage' | 'next'
                setQrPick(v)
                const t = v === 'stage' ? onStage : upNext
                if (qrShown && t) void setRun({ qr: t.id })
              }}>
                <option value="stage">On-stage team</option>
                <option value="next">Next team</option>
              </select>
              <button className={qrShown ? 'secondary danger' : 'secondary'} aria-pressed={!!qrShown} disabled={!qrShown && !qrTarget}
                onClick={() => void setRun({ qr: qrShown ? null : qrTarget!.id })}>
                {qrShown ? 'Hide team QR' : `Show team QR${qrTarget ? ` · ${qrTarget.appName}` : ''}`}
              </button>
            </div>
            <div className="row deliberation-toggle">
              <span className="muted small">
                {run.deliberation
                  ? <><strong>Judges' deliberation is open.</strong> Judges can change submitted scores; a changed sheet must be submitted again.</>
                  : 'Submitted scores are locked on the tablets. Open the judges\' deliberation to let judges change them.'}
              </span>
              <button className={run.deliberation ? 'secondary' : 'secondary danger'} onClick={() => {
                if (run.deliberation || window.confirm('Open the judges\' deliberation? Judges will be able to change scores they already submitted.')) {
                  void setRun({ deliberation: !run.deliberation })
                }
              }}>{run.deliberation ? 'Close deliberation' : 'Open deliberation'}</button>
            </div>
            <p className="muted small">Judges' tablets open the team on stage and show this timer. Judges only score. <strong>Stage screen ↗</strong> opens the projector view (team, timer, up next; no scores): drag it to the projector and double-click for full screen.</p>
            <details className="run-order">
              <summary>Running order</summary>
              <p className="muted small">Drag a team to change the order inside its category. Judges' tablets follow it.</p>
              <RunOrderList
                run={run}
                judges={judges.length}
                scored={(id) => judges.filter((j) => sheetOf(j.id, id)?.status === 'submitted').length}
                onReorder={(order) => void setRun({ order })}
                canStage={(id) => canPutOnStage(TEAMS, run, id)}
                onStage={putOnStage}
              />
            </details>
          </section>

          <section className="card">
            <h2>Judges</h2>
            <ul className="board-judges">
              {judges.map((judge) => {
                const seen = state.presence?.[judge.id]
                const ago = seen ? now - Date.parse(seen) : Infinity
                const done = records.filter((r) => r.judgeId === judge.id && r.status === 'submitted').length
                const owns = categoryOf(ev, judge.category ?? '')
                return (
                  <li key={judge.id}>
                    <JudgeAvatar judge={judge} />
                    <span className="team-name">
                      <strong>{judge.group ? `${t('judgeLabel')} ${judge.group} · ` : ''}{judge.name}</strong>
                      {judge.title && <span className="small">{judge.title}</span>}
                      <span className="muted small">{owns ? `Owns ${owns.name} (tie-breaks) · ` : ''}{done}/{TEAMS.length} submitted</span>
                    </span>
                    <span className={ago < ev.timing.liveMs ? 'seen live' : 'seen muted'}>
                      {ago < ev.timing.liveMs ? '● online' : seen ? `seen ${Math.round(ago / 60000)} min ago` : 'not logged in'}
                    </span>
                    <button className="secondary" onClick={() => setView({ kind: 'judge', judge })}>Edit judge</button>
                    <button className="secondary danger" disabled={state.locked} onClick={() => {
                      if (window.confirm(`Mark ${judge.name} absent? Their scores stop counting: every team is then judged by the other ${judges.length - 1} judges, and the lock and ties no longer wait for ${judge.name}. You can bring them back later.`)) {
                        void act(() => api.setJudgeAbsent(judge.id, true))
                      }
                    }}>Mark absent</button>
                  </li>
                )
              })}
            </ul>
            {(state.absentJudges ?? []).length > 0 && (
              <>
                <p className="banner">
                  Absent: {state.absentJudges!.map((j) => j.name).join(', ')}. Their scores do not count; every team is judged by the {judges.length} judges above.
                </p>
                <ul className="board-judges">
                  {state.absentJudges!.map((judge) => (
                    <li key={judge.id}>
                      <JudgeAvatar judge={judge} />
                      <span className="team-name"><strong>{judge.group ? `${t('judgeLabel')} ${judge.group} · ` : ''}{judge.name}</strong><span className="muted small">Absent · scores not counted</span></span>
                      <button className="secondary" disabled={state.locked} onClick={() => void act(() => api.setJudgeAbsent(judge.id, false))}>Back on panel</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {(() => {
            const tie = state.ties.find((x) => x.category === OVERALL)
            return tie && (
              <section className="card"><p className="banner">
                Tie across the cut line for the last award place{tie.pick ? `: the operator chose ${teamOf(ev, tie.pick)?.appName}.` : '. The operator chooses which team takes the place.'}{' '}
                <button className="link" data-testid="overall-tie" onClick={() => setView({ kind: 'tie', tie })}>Choose</button>
              </p></section>
            )
          })()}
          {ev.categories.map((c, ci) => {
            const group = ci + 1
            const closed = state.closedGroups.includes(group)
            const tie = state.ties.find((x) => x.category === c.id)
            const owner = judges.find((j) => j.category === c.id)
            const teams = run.order.map((id) => teamOf(ev, id)).filter((x): x is Team => x?.category === c.id)
            if (teams.length === 0) return null
            return (
              <section className="card board-group" key={c.id}>
                <div className="row">
                  <h2>{c.name} {closed && <span className="pill submitted">Closed</span>}</h2>
                  <button className={closed ? 'secondary' : 'secondary danger'} onClick={() => {
                    if (closed || window.confirm(`Close ${c.name}? Judges can no longer change these ${teams.length} teams' scores.`)) {
                      void act(() => api.setGroupClosed(group, !closed))
                    }
                  }}>{closed ? 'Reopen' : 'Close category'}</button>
                </div>
                {tie && (
                  <p className="banner">
                    Tie at the top{tie.pick ? `: ${owner?.name ?? 'the judge'} chose ${teamOf(ev, tie.pick)?.appName}.` : `. Waiting for ${owner?.name ?? 'the category judge'} to choose the winner.`}{' '}
                    <button className="link" onClick={() => setView({ kind: 'tie', tie })}>Record the pick for them</button>
                  </p>
                )}
                <div className="table-scroll">
                  <table className="matrix">
                    <thead>
                      <tr>
                        <th>Team</th>
                        {judges.map((j) => <th key={j.id} className="num" title={j.name}>{initials(j.name)}</th>)}
                        <th className="num">Avg</th>
                      </tr>
                    </thead>
                    <tbody>
                      {teams.map((t) => {
                        const sheets = judges.map((j) => sheetOf(j.id, t.id)).filter((r) => r?.status === 'submitted' && isComplete(ev, r.sheet)).map((r) => r!.sheet as ScoreSheet)
                        return (
                          <tr key={t.id} className={t.id === run.current ? 'live' : undefined}>
                            <td><strong>{t.appName}</strong> <span className="muted small">{t.university}</span></td>
                            {judges.map((j) => {
                              const r = sheetOf(j.id, t.id)
                              // A draft shows what the judge has picked so far: its score once all criteria are in, else how many.
                              const keys = ev.rubric.criteria.map((c) => c.key)
                              const label = !r ? '–' : isComplete(ev, r.sheet) ? String(finalScore(ev, r.sheet)) : `${keys.filter((k) => r.sheet[k] !== undefined).length}/${keys.length}`
                              return (
                                <td key={j.id} className="num">
                                  <button className={`cell ${!r ? 'empty' : r.status}`} title={!r ? `Enter ${j.name}'s paper sheet` : r.status === 'submitted' ? `Correct ${j.name}'s score` : `${j.name} is still scoring (draft, not submitted)`}
                                    onClick={() => setView({ kind: 'correct', judge: j, team: t })}>{label}</button>
                                </td>
                              )
                            })}
                            <td className="num">{sheets.length ? averagedFinal(ev, sheets) : ''}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )
          })}
        </>
      )}
      <ResetCard ev={ev} scores={records.length} locked={!!state?.locked} onReset={async (phrase) => void (await act(async () => {
        const r = await api.resetEventData(phrase)
        window.alert(`Reset done: ${r.scores} score ${r.scores === 1 ? 'sheet' : 'sheets'} removed (a copy is archived on the server). Tablets clear their copies on their next sync.`)
      }))} />
      <section className="card">
        <h2>Change log</h2>
        {audit.length === 0 ? <p className="muted small">No changes yet.</p> : (
          <ul className="audit">
            {[...audit].reverse().map((a, i) => (
              <li key={i}><time>{new Date(a.at).toLocaleTimeString()}</time>{describe(ev, a, [...judges, ...(state?.absentJudges ?? [])])}</li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/**
 * Wipe the rehearsal (UAT) data. Typing RESET is the guard against a mis-tap on the day;
 * once the result is locked it takes a longer phrase.
 */
function ResetCard({ ev, scores, locked, onReset }: { ev: EventConfig; scores: number; locked: boolean; onReset: (phrase: string) => Promise<void> }) {
  const phrase = locked ? text(ev, 'resetLockedPhrase') : text(ev, 'resetPhrase')
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <section className="card danger-zone">
      <h2>Reset event data</h2>
      <p className="small">
        After a rehearsal: deletes all {scores} score sheets, tie picks, closed categories, the running order, the
        deliberation and the change log, on the server and on every tablet. Judges, their names and all PINs stay.
        Never use this during the event itself.
      </p>
      {locked && <p className="banner">The result is locked. Resetting deletes the final result too.</p>}
      <div className="row reset-row">
        <input type="text" placeholder={`Type ${phrase}`} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Type ${phrase} to confirm`} />
        <button className="secondary danger" disabled={typed !== phrase || busy} onClick={() => {
          if (!window.confirm('Delete all event data now? A copy is kept on the server, but tablets lose sheets they have not sent yet.')) return
          setBusy(true)
          void onReset(phrase).finally(() => {
            setBusy(false)
            setTyped('')
          })
        }}>Reset all data</button>
      </div>
    </section>
  )
}

const initials = (name: string) => name.replace(/^(Mba|Pak|Bu|Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Prof\.?)\s+/i, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase() || name

function describe(ev: EventConfig, a: AuditEntry, judges: Judge[]): string {
  const d = a.detail as Record<string, string | number>
  const team = teamOf(ev, String(d.teamId))?.appName ?? d.teamId
  const groupName = (g: unknown) => categoryOfGroup(ev, Number(g))?.name ?? `Group ${g}`
  const judge = judges.find((j) => j.id === d.judgeId)?.name ?? d.judgeId
  switch (a.action) {
    case 'close_group': return `Closed ${groupName(d.group)}`
    case 'open_group': return `Reopened ${groupName(d.group)}`
    case 'correct_score': return `Corrected ${judge}'s score for ${team}: ${d.reason}`
    case 'change_submitted': return `${judge} changed their submitted score for ${team}${d.status === 'submitted' ? ' and submitted it again' : ' (now a draft)'}`
    case 'rename_judge': {
      const parts = [d.before === d.after ? `Updated ${d.after}'s profile` : `Renamed ${d.before} to ${d.after}`]
      if (d.toGroup) parts.push(`now owns ${groupName(d.toGroup)}${d.swappedWith ? ` (swapped with ${judges.find((j) => j.id === d.swappedWith)?.name ?? d.swappedWith})` : ''}`)
      if (d.pinChanged) parts.push('PIN changed')
      return parts.join(', ')
    }
    case 'reorder_rank': return `${team}: Rank ${d.from} → ${d.to}. ${d.reason}`
    case 'lock_result': return 'Locked the result'
    case 'open_deliberation': return 'Opened the judges\' deliberation'
    case 'close_deliberation': return 'Closed the judges\' deliberation'
    case 'set_order': return 'Changed the running order'
    case 'now_presenting': return d.teamId ? `On stage: ${team}` : 'Stage cleared'
    case 'start_timer': return `Timer started for ${team}`
    case 'judge_absent': return `${judge} marked absent: scores not counted`
    case 'judge_back': return `${judge} back on the panel`
    case 'reset': return `Event data reset (${d.scores} score sheets removed)`
    case 'manual_award': return `${ev.awards.manual.find((x) => x.id === d.awardId)?.name ?? d.awardId}: ${team || d.text || 'cleared'}`
    case 'config_update': return `Settings saved (version ${d.version})`
    case 'load_preset': return `Preset ${d.preset} loaded (version ${d.version})`
    case 'tie_pick': return `Tie ${d.category === OVERALL ? 'at the cut line' : `in ${categoryOf(ev, String(d.category))?.name ?? d.category}`}: ${a.actor === 'admin' ? 'operator recorded' : `${judges.find((j) => j.id === a.actor)?.name ?? a.actor} chose`} ${team}`
    default: return a.action
  }
}

/**
 * Operator sets up one judge: name, role, the category they own for tie-breaks and,
 * optionally, a new PIN. Picking a category another judge owns swaps the two.
 */
function JudgeEditor({ judge, judges, onSave, onBack }: {
  judge: Judge
  judges: Judge[]
  onSave: (change: { name: string; title: string; category: string; pin?: string }) => Promise<void>
  onBack: () => void
}) {
  const ev = useEvent()
  const [name, setName] = useState(judge.name)
  const [title, setTitle] = useState(judge.title ?? '')
  const [category, setCategory] = useState(judge.category ?? '')
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const holder = category ? judges.find((j) => j.id !== judge.id && j.category === category) : undefined
  const pinBad = pin !== '' && !new RegExp(`^\\d{${ev.limits.pinLength},8}$`).test(pin)
  const pinMismatch = pin !== '' && pin !== pin2
  const canSave = name.trim() !== '' && !pinBad && !pinMismatch && !busy
  const preview: Judge = { ...judge, name: name.trim() || judge.name, title: title.trim(), category, group: groupOf(ev, category) }

  return (
    <div className="screen judge-editor">
      <Header>
        <button className="link" onClick={onBack}>‹ Board</button>
        <div className="bar-title"><strong>Edit {judge.name}</strong><span className="sub">Name, role, category and PIN</span></div>
      </Header>
      <section className="card">
        <p className="muted small">This is what the judge sees at the top of their tablet:</p>
        <JudgeBadge judge={preview} />
      </section>
      <form className="card form-grid" onSubmit={(e) => {
        e.preventDefault()
        if (!canSave) return
        setBusy(true)
        setError('')
        onSave({ name: name.trim(), title: title.trim(), category, ...(pin ? { pin } : {}) })
          .catch((err) => setError(err instanceof Error ? err.message : String(err)))
          .finally(() => setBusy(false))
      }}>
        <label>
          <span>Name</span>
          <input type="text" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span>Role and organisation</span>
          <input type="text" value={title} maxLength={80} placeholder="e.g. Director, Company" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          <span>Category they own (decides a tie in that category)</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">None</option>
            {ev.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {category !== (judge.category ?? '') && holder && (
            <span className="small warn">{holder.name} owns this now and will take {categoryOf(ev, judge.category ?? '')?.name ?? 'no category'} instead.</span>
          )}
        </label>
        <label>
          <span>New PIN ({ev.limits.pinLength}–8 digits, leave empty to keep the current PIN)</span>
          <input type="password" inputMode="numeric" autoComplete="new-password" value={pin} maxLength={8} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          {pinBad && <span className="small warn">The PIN must be {ev.limits.pinLength} to 8 digits.</span>}
        </label>
        {pin !== '' && (
          <label>
            <span>Repeat the new PIN</span>
            <input type="password" inputMode="numeric" autoComplete="new-password" value={pin2} maxLength={8} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))} />
            {pin2 !== '' && pinMismatch && <span className="small warn">The two PINs do not match.</span>}
          </label>
        )}
        {pin !== '' && <p className="small muted">The judge's tablet logs out within a few seconds of saving, and any taps it has not sent yet stay on it until the judge logs in again with the new PIN on that tablet. Give them the new PIN in person, ideally while their tablet shows Synced.</p>}
        {error && <p className="banner">{error}</p>}
        <div className="editor-actions">
          <button type="button" className="secondary" onClick={onBack}>Cancel</button>
          <button type="submit" className="primary" disabled={!canSave}>Save judge</button>
        </div>
      </form>
    </div>
  )
}

/** Operator edits a judge's sheet; nothing is sent until a reason is given. */
function Correction({ judge, team, record, onSave, onBack }: {
  judge: Judge
  team: Team
  record: ScoreRecord | undefined
  onSave: (r: { sheet: PartialSheet; note: string; status: ScoreRecord['status'] }, reason: string) => Promise<void>
  onBack: () => void
}) {
  const [draft, setDraft] = useState<ScoreRecord>(record ?? {
    judgeId: judge.id, teamId: team.id, sheet: {}, note: '', status: 'draft', version: 0, updatedAt: '', synced: true,
  })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const ev = useEvent()
  const complete = isComplete(ev, draft.sheet)
  return (
    <ScoreForm
      team={team}
      record={draft}
      locked={false}
      onChange={(c) => setDraft((d) => ({ ...d, ...c, sheet: { ...d.sheet, ...c.sheet } }))}
      onBack={onBack}
      footer={
        <>
          <label className="reason">
            <span>Correcting {judge.name}'s score. Reason (required):</span>
            <input type="text" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button className="primary" disabled={!reason.trim() || busy} onClick={() => {
            setBusy(true)
            void onSave({ sheet: draft.sheet, note: draft.note, status: complete ? 'submitted' : draft.status }, reason.trim())
              .finally(() => setBusy(false))
          }}>Save correction</button>
        </>
      }
    />
  )
}
