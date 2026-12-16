import { useCallback, useEffect, useMemo, useState } from 'react'
import { useConfigVersion, useEvent } from '../event/context'
import { averagedFinal, finalScore, isComplete, points, type Sheet as ScoreSheet } from '../event/rubric'
import type { ScoreRecord } from '../storage/scoreStore'
import type { Api, ServerState } from '../sync/api'
import { publicTeamPage } from '../vote/teamPage'
import { Header } from './Header'
import { Leaderboard } from './Leaderboard'

type View = 'detail' | 'leaderboard'

/**
 * The committee's read-only screen: the leaderboard and, per team, every judge's level on every
 * criterion with the averages. It only calls GET /state; the server refuses everything else for this role.
 */
export function CommitteeBoard({ api, onLogout }: { api: Api; onLogout: () => void }) {
  const ev = useEvent()
  const [state, setState] = useState<ServerState | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now())
  const [view, setView] = useState<View>('detail')

  const refresh = useCallback(async () => {
    try {
      setState(await api.state())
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
  const judges = state?.judges ?? []

  if (view === 'leaderboard') {
    return <Leaderboard records={records} judges={judges.length} tieBreaks={state?.tieBreaks ?? {}} updatedAt={state ? now : null} error={error} onBack={() => setView('detail')} teamPage={publicTeamPage} />
  }
  const criteria = ev.rubric.criteria
  return (
    <div className="screen wide committee">
      <Header>
        <div className="bar-title"><strong>Committee view</strong><span className="sub">Read only{state && ` · updated ${new Date(now).toLocaleTimeString()}`}</span></div>
        <button className="link" data-testid="committee-leaderboard" onClick={() => setView('leaderboard')}>Leaderboard</button>
        <button className="link" onClick={onLogout}>Log out</button>
      </Header>
      {error && <p className="banner">{error}</p>}
      {ev.teams.map((team) => {
        const sheets = judges.map((j) => ({ judge: j, rec: records.find((r) => r.judgeId === j.id && r.teamId === team.id) }))
        const done = sheets.filter((x) => x.rec?.status === 'submitted' && isComplete(ev, x.rec.sheet)).map((x) => x.rec!.sheet as ScoreSheet)
        const avg = (key: string) => {
          const v = done.map((s) => s[key]).filter((n): n is NonNullable<typeof n> => n !== undefined)
          return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : ''
        }
        return (
          <section className="card" key={team.id} data-testid={`committee-team-${team.id}`}>
            <div className="row">
              <h2>{team.appName} <span className="muted small">{team.teamName} · {team.university}</span></h2>
              <a className="link" href={publicTeamPage(team.id)} target="_blank" rel="noopener noreferrer">Public team page ↗</a>
            </div>
            <div className="table-scroll">
              <table className="matrix">
                <thead>
                  <tr>
                    <th>Criterion</th>
                    {judges.map((j) => <th key={j.id} className="num" title={j.name}>{j.name}</th>)}
                    <th className="num">Avg level</th>
                  </tr>
                </thead>
                <tbody>
                  {criteria.map((c) => (
                    <tr key={c.key}>
                      <td>{c.name} <span className="muted small">({c.points} pts)</span></td>
                      {sheets.map(({ judge, rec }) => <td key={judge.id} className="num">{rec?.sheet[c.key] ?? '–'}</td>)}
                      <td className="num">{avg(c.key)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th>Total (of {points(ev)})</th>
                    {sheets.map(({ judge, rec }) => (
                      <th key={judge.id} className="num">
                        {rec && isComplete(ev, rec.sheet) ? finalScore(ev, rec.sheet) : '–'}
                        {rec?.status === 'draft' && <span className="pill draft">draft</span>}
                      </th>
                    ))}
                    <th className="num">{done.length ? averagedFinal(ev, done) : ''}</th>
                  </tr>
                </tbody>
              </table>
            </div>
            {sheets.some((x) => x.rec?.note) && (
              <ul className="small muted">{sheets.filter((x) => x.rec?.note).map((x) => <li key={x.judge.id}>{x.judge.name}: {x.rec!.note}</li>)}</ul>
            )}
          </section>
        )
      })}
    </div>
  )
}
