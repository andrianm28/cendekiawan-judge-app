import { useCallback, useEffect, useMemo, useState } from 'react'
import { download } from '../ui/download'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { fmtDeadlineZones, timeLeft } from './logic'
import { standing, type JudgeStanding, type StatusJudge } from './domain/status'
import { statusCsv } from './domain/statusCsv'
import type { Status } from './types'

// shortcut: fixed 30 s refresh; make it a timing setting if the committee wants another rhythm.
const POLL_MS = 30_000
const SEEN_KEY = 'r1.status.feedbackSeen'

const Bar = ({ done, total }: { done: number; total: number }) => (
  <span className="r1-bar"><span style={{ width: `${total ? (100 * done) / total : 0}%` }} /></span>
)

const utc = (iso: string) => iso.slice(0, 16).replace('T', ' ') + ' UTC'
function ago(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  return m < 1 ? '<1m ago' : `${timeLeft(m * 60_000)} ago`
}
const readSeen = (): { app: string; team: string } => {
  try { return { app: '', team: '', ...JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}') } } catch { return { app: '', team: '' } }
}

export function StatusTab({ api, stageId }: { api: Round1Api; stageId: string }) {
  const { c, t } = useCfg()
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [seen, setSeen] = useState(readSeen)
  const [fetchedAt, setFetchedAt] = useState('')

  const load = useCallback(async () => {
    try {
      setStatus(await api.status(stageId)); setError(''); setNow(Date.now()); setFetchedAt(new Date().toISOString().slice(11, 19))
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [api, stageId])
  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    const timer = setInterval(() => void load(), POLL_MS)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [load])

  const teams = useMemo(() => [...(status?.teams ?? [])].sort((a, b) => a.judgesDone - b.judgesDone || a.appName.localeCompare(b.appName)), [status])
  if (!status) return <p className={error ? 'banner' : 'muted'} role={error ? 'alert' : undefined}>{error || 'Loading…'}</p>

  const { overall: o, health: h } = status
  const standingName: Record<JudgeStanding, string> = { done: t('dashStandingDone'), ok: t('dashStandingOk'), behind: t('dashStandingBehind'), overdue: t('dashStandingOverdue'), absent: t('dashAbsent') }
  const lockState = status.stage.locked ? t('dashLockedManual') : status.lockAtDeadline ? t('dashLockedDeadline') : t('dashOpen')
  const newOf = (times: string[], since: string) => times.filter((x) => x > since).length
  const newApp = newOf(status.feedback.appTimes, seen.app)
  const newTeam = newOf(status.feedback.teamTimes, seen.team)
  const markSeen = () => {
    const next = { app: status.serverTime, team: status.serverTime }
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)) } catch { /* private mode: new counts reset on reload */ }
    setSeen(next)
  }
  const deadlineOf = (j: StatusJudge) => {
    if (!j.deadlineAt) return ''
    const z = fmtDeadlineZones(j.deadlineAt, status.eventTimezone, j.timezone)
    const left = Date.parse(j.deadlineAt) - now
    return `${z.same ? z.event : z.local} · ${left > 0 ? timeLeft(left) : '0m'}`
  }
  // The global deadline line, for the judges that have none of their own.
  const global = status.judges.find((j) => j.deadlineAt)

  return (
    <>
      <section className="card r1-st-head">
        <div className="r1-st-actions">
          <button className="secondary" onClick={() => void load()}>{t('dashRefresh')}</button>
          <button className="secondary" onClick={() => download('round1-status.csv', statusCsv(status, now))}>{t('dashExport')}</button>
          <span className="muted small" role="status">{t('dashUpdated', { time: fetchedAt })}</span>
        </div>
        {error && <p className="banner" role="alert">{error}</p>}
      </section>

      <section className="card">
        <h2>{t('dashOverall')}</h2>
        <div className="r1-st-grid">
          <div className="r1-st-stat"><span className="muted small">{t('dashSheets')}</span><strong>{o.submitted}/{o.expected}</strong><Bar done={o.submitted} total={o.expected} /></div>
          <div className="r1-st-stat"><span className="muted small">{t('dashDone')}</span><strong>{o.pct}%</strong></div>
          <div className="r1-st-stat"><span className="muted small">{t('dashTeamsFull')}</span><strong>{o.teamsFull}/{o.teams}</strong></div>
          <div className="r1-st-stat"><span className="muted small">{t('dashTeamsZero')}</span><strong>{o.teamsZero}</strong></div>
          <div className="r1-st-stat"><span className="muted small">{t('dashDraft')}</span><strong>{o.draft}</strong></div>
        </div>
      </section>

      <section className="card">
        <h2>{t('dashDeadlines')}</h2>
        <ul className="r1-st-list">
          <li><span className="muted">{t('dashLockState')}</span> <strong>{lockState}</strong></li>
          {global && <li><span className="muted">{t('dashDeadline')}</span> <strong>{deadlineOf(global)}</strong></li>}
          {status.announceAt && <li><span className="muted">{t('dashAnnounce')}</span> <strong>{fmtDeadlineZones(status.announceAt, status.eventTimezone, status.eventTimezone).event}</strong> · {timeLeft(Date.parse(status.announceAt) - now)}</li>}
        </ul>
      </section>

      <section className="card">
        <h2>{t('dashJudges')}</h2>
        <ul className="r1-st-rows">
          {status.judges.map((j) => {
            const st = standing(j, now)
            return (
              <li key={j.id} className={`r1-st-row st-${st}`}>
                <div className="r1-st-who"><strong>{j.name}</strong><span className="muted small">{j.affiliation}</span></div>
                <div className="r1-st-prog"><Bar done={j.submitted} total={j.assigned} /> <span className="small">{t('dashSubmitted')} {j.submitted}/{j.assigned} · {t('dashDraft')} {j.draft}</span></div>
                <div className="r1-st-meta small">
                  <span>{t('dashLastActivity')}: {j.lastActivity ? ago(j.lastActivity, now) : t('dashNever')}</span>
                  {j.deadlineAt && <span>{t('dashDeadline')}: {deadlineOf(j)}</span>}
                </div>
                <span className={`pill r1-st-pill ${st}`}>{standingName[st]}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="card">
        <h2>{t('dashTeams')}</h2>
        {teams.length === 0 ? <p className="muted">{t('dashNoTeams')}</p> : (
          <div className="r1-st-scroll">
            <table className="r1-table">
              <thead><tr><th>{t('dashTeams')}</th><th className="num">{t('dashJudgesDone')}</th><th className="num">{t('dashAvg')}</th><th className="num">{t('dashSpread')}</th></tr></thead>
              <tbody>
                {teams.map((x) => (
                  <tr key={x.entryId} className={x.tiedAtCut ? 'r1-tied' : undefined}>
                    <td><strong>{x.appName}</strong><br /><span className="muted small">{x.university}</span></td>
                    <td className="num">{x.judgesDone}/{x.judgesTotal}</td>
                    <td className="num">{x.avg ?? '–'}</td>
                    <td className="num">{x.spread ?? '–'}{x.tiedAtCut && <><br /><span className="pill draft">{t('dashTie')}</span></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>{t('dashFeedback')}</h2>
        <ul className="r1-st-list">
          <li><span className="muted">{t('dashFeedbackApp')}</span> <strong>{status.feedback.appTimes.length}</strong>{newApp > 0 && <span className="pill draft">{t('dashNew', { n: newApp })}</span>}</li>
          {c.teamFeedback.enabled && <li><span className="muted">{t('dashFeedbackTeam')}</span> <strong>{status.feedback.teamTimes.length}</strong>{newTeam > 0 && <span className="pill draft">{t('dashNew', { n: newTeam })}</span>}</li>}
        </ul>
        {(newApp > 0 || newTeam > 0) && <button className="secondary" onClick={markSeen}>OK</button>}
      </section>

      <section className="card">
        <h2>{t('dashHealth')}</h2>
        <ul className="r1-st-list">
          <li><span className="muted">{t('dashLastSheet')}</span> <strong>{h.lastSheetAt ? `${utc(h.lastSheetAt)} · ${ago(h.lastSheetAt, now)}` : t('dashNever')}</strong></li>
          <li><span className="muted">{t('dashRefused')}</span> <strong>{t('dashRefusedNone')}</strong></li>
          <li><span className="muted">{t('dashLockouts')}</span> {h.lockouts.global === null && h.lockouts.sources.length === 0 ? <strong>{t('dashLockoutsNone', { minutes: h.lockouts.windowMinutes })}</strong> : (
            <ul className="r1-st-list">
              {h.lockouts.global && <li>all: {t('dashLockoutRow', { n: h.lockouts.global.count, max: h.lockouts.max })}{h.lockouts.global.locked && <span className="pill draft">{t('dashLockedOut')}</span>}</li>}
              {h.lockouts.sources.map((x) => <li key={x.id}>{x.id.replace('src#', '')}: {t('dashLockoutRow', { n: x.count, max: h.lockouts.max })}{x.locked && <span className="pill draft">{t('dashLockedOut')}</span>}</li>)}
            </ul>
          )}</li>
        </ul>
      </section>
    </>
  )
}
