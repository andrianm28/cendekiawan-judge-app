import { useEffect, useState } from 'react'
import { applyOrder, canSwap, EMPTY_DELIBERATION, lock, moveRank, type Deliberation, type FinalRank } from '../domain/deliberation'
import { resultsCsv, scoresCsv } from '../domain/exportCsv'
import { announcementOrder, exactFinal, OVERALL, proposeRanks, rankCategory } from '../domain/ranking'
import { categoryOf, groupOf, teamOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { isComplete, subtotal, subtotalLabels, type Sheet as ScoreSheet } from '../event/rubric'
import type { CategoryId, EventConfig, ManualAwardValue } from '../event/types'
import { categoryTies, type TieBreaks } from '../domain/ties'
import type { Judge } from '../judges'
import type { ScoreRecord } from '../storage/scoreStore'
import { download } from './download'
import { Header } from './Header'
import { getStore } from './useScores'

/** Deliberation view: standings, the proposed ranks the judges can reorder and lock, awards decided by hand, and the MC sheet. */
export interface DeliberationIO {
  load: () => Promise<Deliberation>
  save: (d: Deliberation) => Promise<void>
  /** Winners picked by each category's judge when its top finals are equal. */
  loadTies: () => Promise<TieBreaks>
  pickTie: (category: CategoryId, teamId: string) => Promise<void>
  /** An award decided by hand (config.awards.manual); allowed after the lock. */
  setManual: (awardId: string, v: ManualAwardValue) => Promise<void>
}

const localDeliberation: DeliberationIO = {
  load: async () => (await getStore()).getDeliberation(),
  save: async (d) => (await getStore()).saveDeliberation(d),
  loadTies: async () => (await getStore()).getTieBreaks(),
  pickTie: async (category, teamId) => {
    const store = await getStore()
    await store.saveTieBreaks({ ...(await store.getTieBreaks()), [category]: { teamId, by: 'local', at: new Date().toISOString() } })
  },
  setManual: async (awardId, v) => {
    const store = await getStore()
    const d = await store.getDeliberation()
    await store.saveDeliberation({ ...d, manual: { ...d.manual, [awardId]: v } })
  },
}

export function Results({ records, onBack, io = localDeliberation, judges = [] }: {
  records: ScoreRecord[]
  judges?: Judge[]
  onBack: () => void
  /** Where the order and lock are kept: this tablet by default, the server for the operator. */
  io?: DeliberationIO
}) {
  const [delib, setDelib] = useState<Deliberation>(EMPTY_DELIBERATION)
  // Edits are held back until the saved deliberation has loaded: the load replaces `delib`, which would wipe an edit made first.
  const [loaded, setLoaded] = useState(false)
  const [pending, setPending] = useState<{ from: number; to: number } | null>(null)
  const [reason, setReason] = useState('')
  const [ties, setTies] = useState<TieBreaks>({})
  const ev = useEvent()
  const TEAMS = ev.teams
  const catName = (id: string) => categoryOf(ev, id)?.name ?? id
  const appName = (id: string | null | undefined) => teamOf(ev, id)?.appName ?? id ?? ''
  const help = (x: { help: Record<string, number> }) =>
    ev.rubric.tieHelpKeys.map((k) => `${ev.rubric.criteria.find((c) => c.key === k)?.name ?? k} ${x.help[k]}`).join(', ')

  useEffect(() => {
    setLoaded(false)
    void io.load().then((d) => { setDelib(d); setLoaded(true) })
  }, [io])
  // A judge may pick a tie winner on their tablet while this screen is open.
  useEffect(() => {
    void io.loadTies().then(setTies)
  }, [io, records])
  const pickTie = async (category: CategoryId, teamId: string) => {
    try {
      await io.pickTie(category, teamId)
    } catch (e) {
      window.alert(`Not saved: ${e instanceof Error ? e.message : e}`)
    }
    setTies(await io.loadTies())
  }
  const persist = async (d: Deliberation) => {
    const before = delib
    setDelib(d)
    try {
      await io.save(d)
    } catch (e) {
      setDelib(before)
      window.alert(`Not saved: ${e instanceof Error ? e.message : e}`)
    }
  }

  const sheetsByTeam = new Map<string, ScoreSheet[]>()
  const notesByTeam = new Map<string, string[]>()
  for (const r of records) {
    if (r.status !== 'submitted' || !isComplete(ev, r.sheet)) continue
    sheetsByTeam.set(r.teamId, [...(sheetsByTeam.get(r.teamId) ?? []), r.sheet])
    if (r.note.trim()) notesByTeam.set(r.teamId, [...(notesByTeam.get(r.teamId) ?? []), r.note.trim()])
  }
  const avg = (teamId: string, f: (s: ScoreSheet) => number) => {
    const sheets = sheetsByTeam.get(teamId) ?? []
    return Math.round((sheets.reduce((a, s) => a + f(s), 0) / sheets.length) * 10) / 10
  }
  const standings = ev.categories.map((c) => rankCategory(ev, c.id, sheetsByTeam, ties[c.id])).filter((s) => s.ranked.length + s.missing.length > 0)
  const { ranks, stale } = applyOrder(ev, proposeRanks(ev, standings, ties[OVERALL]), delib)
  const openTies = categoryTies(ev, records, judges.length, ties)
  const overallTie = openTies.find((x) => x.category === OVERALL)
  const allIn = judges.length > 0 && [...sheetsByTeam.values()].reduce((a, x) => a + x.length, 0) >= TEAMS.length * judges.length
  const overall = ev.awards.mode === 'overall-top-n'
  const unresolved = overall ? !!overallTie && !overallTie.pick : standings.some((s) => s.tiedAtTop)
  const fullPodium = overall ? Math.min(ev.awards.ranks.length, TEAMS.length) : standings.length
  const locked = delib.lockedAt !== null

  const confirmMove = () => {
    if (!pending) return
    void persist(moveRank(ranks, delib, pending.from, pending.to, reason))
    setPending(null)
    setReason('')
  }

  const exportScores = () =>
    download(ev.csv.scoresFilename, scoresCsv(ev, records.filter((r) => teamOf(ev, r.teamId)).map((r) => ({
      team: teamOf(ev, r.teamId)!,
      judgeName: judges.find((j) => j.id === r.judgeId)?.name ?? r.judgeId,
      sheet: r.sheet, note: r.note, status: r.status, updatedAt: r.updatedAt,
    }))))

  return (
    <div className="screen wide">
      <Header>
        <button className="link" onClick={onBack}>‹ Back</button>
        <div className="bar-title"><strong>{text(ev, 'deliberationButton')}</strong><span className="sub">{[ev.event.title, ev.event.dateRange, ev.deliberation.windowText].filter(Boolean).join(' · ')}</span></div>
        <button className="link" onClick={exportScores}>Export scores</button>
        <button className="link" onClick={() => download(ev.csv.resultsFilename, resultsCsv(ev, ranks))}>Export results</button>
        <button className="link" onClick={() => window.print()}>Print / PDF</button>
      </Header>

      {!allIn && <p className="banner">Not all scores are in. Rankings below are provisional.</p>}
      {stale && <p className="banner">A later score change means the saved order no longer fits the scores (a winner changed, or a tie broke), so the order follows the scores again.</p>}

      <section className="card">
        <h2>Rank 1–{fullPodium} {locked && <span className="pill submitted">Locked</span>}</h2>
        <p className="muted small">
          {overall ? `The ${fullPodium} best teams overall` : 'Category winners'} ordered by final score (average of all judges). Only winners with exactly the same unrounded average can change places; confirm before locking.
        </p>
        {overallTie && (
          <div className="banner no-print">
            {overallTie.pick ? `Tie at the cut line: ${appName(overallTie.pick)} takes the last place.` : 'Tie at the cut line: the operator chooses which team takes the last place.'}
            {!locked && (
              <div className="row tie-choices">
                {overallTie.tied.map((x) => (
                  <button key={x.teamId} className="secondary" disabled={overallTie.pick === x.teamId}
                    onClick={() => window.confirm(`Give the last place to ${appName(x.teamId)}?`) && void pickTie(OVERALL, x.teamId)}>
                    {appName(x.teamId)}{help(x) && ` (${help(x)})`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <table>
          <thead><tr><th>Rank</th><th>Award</th><th>App</th><th>Category</th><th className="num">Final</th><th /></tr></thead>
          <tbody>
            {ranks.map((r) => (
              <tr key={r.winner.team.id}>
                <td>{r.rank}{r.proposedRank !== r.rank && <span className="muted small"> (was {r.proposedRank})</span>}</td>
                <td>{r.award}{r.tiedWithAbove && <span className="pill draft">tie</span>}</td>
                <td>{r.winner.team.appName} <span className="muted small">{r.winner.team.university}</span></td>
                <td>{catName(r.winner.team.category)}</td>
                <td className="num">{r.winner.final} <span className="muted small">({exactFinal(r.winner)})</span></td>
                <td className="moves">
                  {!locked && (
                    <>
                      <button className="small-btn" disabled={!loaded || !canSwap(ranks, r.rank, r.rank - 1)} aria-label="Move up"
                        onClick={() => setPending({ from: r.rank, to: r.rank - 1 })}>▲</button>
                      <button className="small-btn" disabled={!loaded || !canSwap(ranks, r.rank, r.rank + 1)} aria-label="Move down"
                        onClick={() => setPending({ from: r.rank, to: r.rank + 1 })}>▼</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {pending && (
          <div className="reason">
            <label>
              <span>Why move {ranks[pending.from - 1].winner.team.appName} to Rank {pending.to}?</span>
              <input autoFocus type="text" value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row">
              <button className="link" onClick={() => setPending(null)}>Cancel</button>
              <button className="primary compact" disabled={!reason.trim()} onClick={confirmMove}>Move</button>
            </div>
          </div>
        )}

        {delib.log.length > 0 && stale && <p className="muted small">Earlier changes below no longer apply.</p>}
        {delib.log.length > 0 && (
          <ul className={stale ? 'log muted small stale' : 'log muted small'}>
            {delib.log.map((c, i) => (
              <li key={i}>
                {appName(c.teamId)}: Rank {c.from} → {c.to}. {c.reason}
              </li>
            ))}
          </ul>
        )}

        {!locked && ranks.length === fullPodium && fullPodium > 0 && (
          <button
            className="primary"
            disabled={!loaded || !allIn || unresolved}
            title={!allIn ? 'Every judge must submit every team first' : unresolved ? 'A tie still needs its winner' : undefined}
            data-testid="lock-result"
            onClick={() => window.confirm('Lock the result? It cannot be changed afterwards.') && void persist(lock(ranks, delib))}
          >
            Lock result
          </button>
        )}
        {!locked && !allIn && <p className="muted small">Lock becomes available once every judge has submitted all {TEAMS.length} teams.</p>}
        {!locked && unresolved && <p className="muted small">{overall ? 'A tie at the cut line needs the operator\'s choice first.' : 'A category has a tie at the top: its judge chooses the winner first.'}</p>}
      </section>

      <div className="grid">
        {standings.map((s) => (
          <section className="card" key={s.category}>
            <h2>{text(ev, 'groupLabel')} {groupOf(ev, s.category)}: {catName(s.category)}</h2>
            {(() => {
              const tie = openTies.find((t) => t.category === s.category)
              const owner = judges.find((j) => j.category === s.category)?.name ?? 'The category judge'
              if (overall) return null
              if (!tie) return s.tiedAtTop ? <p className="banner">Equal at the top. {owner} chooses the winner once every judge has scored this category.</p> : null
              return (
                <div className="banner no-print">
                  {tie.pick ? `Tie: ${appName(tie.pick)} chosen as winner.` : `Tie: ${owner} chooses the winner.`}
                  {!locked && (
                    <div className="row tie-choices">
                      {tie.tied.map((x) => (
                        <button key={x.teamId} className="secondary" disabled={tie.pick === x.teamId}
                          onClick={() => window.confirm(`Record ${appName(x.teamId)} as the ${catName(s.category)} winner?`) && void pickTie(s.category, x.teamId)}>
                          {appName(x.teamId)}{help(x) && ` (${help(x)})`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
            <ol className="standing">
              {s.ranked.map((r) => (
                <li key={r.team.id}>
                  <div className="standing-row">
                    <span>{r.team.appName}</span>
                    <span className="num">{r.final} <span className="muted small">({exactFinal(r)})</span></span>
                  </div>
                  {subtotalLabels(ev).length > 0 && <div className="muted small">{subtotalLabels(ev).map((l) => `${l} ${avg(r.team.id, (x) => subtotal(ev, x, l))}`).join(' · ')}</div>}
                  {notesByTeam.get(r.team.id)?.map((n, i) => <div key={i} className="small judge-note">“{n}”</div>)}
                </li>
              ))}
              {s.missing.map((t) => (
                <li key={t.id} className="muted"><span>{t.appName}</span><span>no score</span></li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      {ev.awards.manual.length > 0 && (
        <section className="card no-print">
          <h2>{text(ev, 'manualAwardsTitle')}</h2>
          {ev.awards.manual.map((a) => {
            const v = delib.manual?.[a.id] ?? { teamId: '', text: '' }
            const set = (next: ManualAwardValue) => {
              setDelib({ ...delib, manual: { ...delib.manual, [a.id]: next } })
              io.setManual(a.id, next).catch((e) => window.alert(`Not saved: ${e instanceof Error ? e.message : e}`))
            }
            return (
              <div className="row manual-award" key={a.id}>
                <label><span>{a.name}</span>
                  <select data-testid={`manual-${a.id}`} disabled={!loaded} value={v.teamId} onChange={(e) => set({ ...v, teamId: e.target.value })}>
                    <option value="">{text(ev, 'manualAwardPlaceholder')}</option>
                    {TEAMS.map((x) => <option key={x.id} value={x.id}>{x.appName} ({x.teamName})</option>)}
                  </select>
                </label>
                <input type="text" aria-label={`${a.name} note`} disabled={!loaded} placeholder="Note (optional)" defaultValue={v.text}
                  onBlur={(e) => e.target.value !== v.text && set({ ...v, text: e.target.value })} />
              </div>
            )
          })}
        </section>
      )}

      <McSheet ev={ev} ranks={ranks} locked={locked} manual={delib.manual ?? {}} />
    </div>
  )
}

function McSheet({ ev, ranks, locked, manual }: { ev: EventConfig; ranks: FinalRank[]; locked: boolean; manual: Record<string, ManualAwardValue> }) {
  const manualDone = ev.awards.manual.filter((a) => manual[a.id]?.teamId || manual[a.id]?.text)
  return (
    <section className="card mc-sheet">
      <h2>{text(ev, 'mcSheetTitle')} (announcement order) {!locked && <span className="pill draft">not locked</span>}</h2>
      <ol className="mc">
        {manualDone.map((a) => {
          const team = teamOf(ev, manual[a.id].teamId)
          return (
            <li key={a.id}>
              <strong>{a.name}</strong>: {team ? `${team.appName} by ${team.teamName}, ${team.university}` : ''}{manual[a.id].text ? `${team ? ' · ' : ''}${manual[a.id].text}` : ''}
            </li>
          )
        })}
        {announcementOrder(ev, ranks).map((r) => (
          <li key={r.rank}>
            <strong>{r.award}</strong>: {r.winner.team.appName} by {r.winner.team.teamName},{' '}
            {r.winner.team.university} ({categoryOf(ev, r.winner.team.category)?.name ?? r.winner.team.category})
          </li>
        ))}
      </ol>
    </section>
  )
}
