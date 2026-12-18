// Public voting leaderboard (/?voteboard=1): no login. Shows the per-team counts only when the server sends them,
// which it does once voting is closed AND the operator published the results. Before that there is no number to show.
import { useEffect, useState } from 'react'
import { useEvent } from '../event/context'
import './vote.css'
import { VoteApi, type PublicVote } from './voteApi'

export interface BoardRow { teamId: string; appName: string; teamName: string; votes: number; rank: number; tied: boolean; pct: number }

/** Ranked rows, most votes first. Equal votes share a rank (1, =2, =2, 4) and are marked tied. */
export function boardRows(data: Pick<PublicVote, 'teams' | 'results'>): BoardRow[] {
  const results = data.results ?? []
  const total = results.reduce((n, r) => n + r.votes, 0)
  const sorted = results.map((r) => ({ r, team: data.teams.find((t) => t.id === r.teamId) }))
    .sort((a, b) => b.r.votes - a.r.votes || a.r.teamName.localeCompare(b.r.teamName))
  return sorted.map(({ r, team }) => {
    const same = sorted.filter((o) => o.r.votes === r.votes).length
    return {
      teamId: r.teamId, appName: team?.appName ?? r.teamName, teamName: r.teamName, votes: r.votes,
      rank: sorted.findIndex((o) => o.r.votes === r.votes) + 1, tied: same > 1, pct: total ? Math.round((r.votes / total) * 100) : 0,
    }
  })
}

export function VoteBoardView({ data, offline }: { data: PublicVote | null; offline: boolean }) {
  const ev = useEvent()
  const shown = data?.status === 'closed' && !!data.results
  const rows = shown && data ? boardRows(data) : []
  const total = rows.reduce((n, r) => n + r.votes, 0)
  const max = Math.max(1, ...rows.map((r) => r.votes))
  return (
    <div className="vote-board">
      <header className="vote-board-head">
        {ev.brand.logo && <img src={ev.brand.logo} alt={ev.brand.logoAlt} className="vote-board-logo" />}
        <h1>People's Choice</h1>
        {shown && <p className="vote-board-total">{total} {total === 1 ? 'vote' : 'votes'}</p>}
      </header>
      {!shown && <p className="vote-board-wait" role="status">{data ? 'Results will be shown when voting closes' : offline ? 'Connecting…' : '…'}</p>}
      {shown && (
        <ol className="vote-board-list">
          {rows.map((r) => (
            <li key={r.teamId} className="vote-board-row" data-tied={r.tied}>
              <span className="vote-board-rank">{r.tied ? '=' : ''}{r.rank}</span>
              <span className="vote-board-name"><strong>{r.appName}</strong><small>{r.teamName}</small></span>
              <span className="vote-board-votes">{r.votes}<small>{r.pct}%</small></span>
              <span className="vote-board-bar"><i style={{ width: `${(r.votes / max) * 100}%` }} /></span>
            </li>
          ))}
        </ol>
      )}
      {offline && data && <p className="vote-screen-off">Connection lost. Retrying…</p>}
    </div>
  )
}

export function VoteBoard() {
  const [data, setData] = useState<PublicVote | null>(null)
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const api = new VoteApi()
    const load = () => api.public().then((d) => { setData(d); setOffline(false) }).catch(() => setOffline(true))
    void load()
    const t = setInterval(() => void load(), 10000)
    return () => clearInterval(t)
  }, [])
  return <VoteBoardView data={data} offline={offline} />
}
