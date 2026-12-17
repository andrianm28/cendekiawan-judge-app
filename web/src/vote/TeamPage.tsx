// The public page of one team (/?team=<id>): no login, read-only. Team name, university, app name, Deck / Video / App
// buttons (new tab, hidden when the link is empty or not https) and the Vote button. No scores, ranks or judge data.
import { useEvent } from '../event/context'
import { httpsOnly } from '../ui/Materials'
import './vote.css'
import { voteListUrl } from './teamPage'
import { useVoting } from './useVoting'
import { VoteWho } from './VoteWho'
import type { PublicTeam, PublicVote } from './voteApi'

/** What the Vote button says and whether it can be tapped, for the poll status and this device's own answer. */
export function voteButton(status: PublicVote['status'], mine: string | undefined, teamId: string, aff: string): { label: string; enabled: boolean } {
  if (mine === teamId) return { label: '✓ Your vote', enabled: false }
  if (status === 'draft') return { label: 'Voting opens soon', enabled: false }
  if (status === 'closed') return { label: 'Voting is closed', enabled: false }
  if (mine) return { label: 'Vote for this team', enabled: false }
  if (aff === teamId) return { label: 'Your own team', enabled: false }
  return { label: 'Vote for this team', enabled: aff !== '' }
}

export function TeamPageView({ team }: { team: PublicTeam }) {
  const links = [['Deck', team.deckUrl], ['Video', team.videoUrl], ['App', team.appUrl]] as const
  return (
    <>
      <h2>{team.appName}</h2>
      <p className="muted">{team.teamName} · {team.university}</p>
      <div className="mat-chips">
        {links.map(([label, url]) => httpsOnly(url) && <a key={label} className="mat-chip" href={httpsOnly(url)} target="_blank" rel="noopener noreferrer">{label} ↗</a>)}
      </div>
    </>
  )
}

export function TeamPage({ teamId }: { teamId: string }) {
  const ev = useEvent()
  const v = useVoting()
  const { data, offline, aff, confirm, setConfirm, busy, error, setError, vote } = v
  const team = data?.teams.find((t) => t.id === teamId)
  const mine = data?.mine?.teamId
  const other = mine && mine !== teamId ? data?.teams.find((t) => t.id === mine) : undefined
  const btn = data ? voteButton(data.status, mine, teamId, aff) : null

  return (
    <div className="screen vote-page team-page">
      <header className="vote-head">
        {ev.brand.logo && <img src={ev.brand.logo} alt={ev.brand.logoAlt} className="vote-logo" />}
        <h1>{ev.event.name}</h1>
      </header>
      {offline && !data && <p className="banner" role="status">Cannot reach the server. Check your connection; this page retries by itself.</p>}
      {data && !team && <p className="banner" role="status">We could not find this team.</p>}
      {data && team && btn && (
        <>
          <section className="card vote-team">
            <TeamPageView team={team} />
            {data.status === 'draft' && <p className="muted small" role="status">Voting has not opened yet. Keep this page open.</p>}
            {data.status === 'closed' && <p className="muted small" role="status">Voting is closed. Thank you for taking part!</p>}
            {mine === teamId && <p className="vote-done" role="status">You voted for this team. A vote cannot be changed.</p>}
            {other && <p className="vote-done" role="status">You already voted for <strong>{other.appName}</strong>. A vote cannot be changed.</p>}
            {confirm === teamId ? (
              <div className="vote-confirm">
                <button className="primary" disabled={busy} onClick={() => void vote(teamId)}>{busy ? 'Sending…' : `Yes, vote for ${team.appName}`}</button>
                <button className="link" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            ) : (
              <button className="primary" disabled={!btn.enabled} onClick={() => { setError(''); setConfirm(teamId) }}>{btn.label}</button>
            )}
            {data.status === 'open' && !mine && aff === '' && <p className="muted small">Choose your team status below to enable voting.</p>}
          </section>
          {error && <p className="banner" role="alert">{error}</p>}
          {!mine && data.status !== 'closed' && <VoteWho data={data} v={v} />}
        </>
      )}
      <p className="muted small"><a href={voteListUrl()}>See all finalists</a></p>
    </div>
  )
}
