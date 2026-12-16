// The public voting page (/?vote=1): no login. Lists the finalist teams with their materials and a Vote button.
// Mobile first and light: no images, the materials viewers open only when tapped.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useEvent } from '../event/context'
import { Materials } from '../ui/Materials'
import './vote.css'
import { VoteApi, VoteError, type PublicVote } from './voteApi'

const NONE = 'none'
const AFF_KEY = 'cv_aff'

export function VotePage() {
  const ev = useEvent()
  const api = useMemo(() => new VoteApi(), [])
  const [data, setData] = useState<PublicVote | null>(null)
  const [offline, setOffline] = useState(false)
  const [aff, setAff] = useState(() => { try { return localStorage.getItem(AFF_KEY) ?? '' } catch { return '' } })
  const [joinCode, setJoinCode] = useState('')
  const [voteCode, setVoteCode] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ready = useRef(false)

  const refresh = useCallback(async () => {
    try {
      if (!ready.current) { await api.ensureToken(); ready.current = true }
      setData(await api.public())
      setOffline(false)
    } catch { setOffline(true) }
  }, [api])

  useEffect(() => {
    void refresh()
    const t = setInterval(() => void refresh(), 10000)
    return () => clearInterval(t)
  }, [refresh])

  const pickAff = (v: string) => {
    setAff(v); setConfirm(null); setError('')
    try { localStorage.setItem(AFF_KEY, v) } catch { /* not kept */ }
  }

  const vote = async (teamId: string) => {
    if (busy) return
    setBusy(true); setError('')
    try {
      await api.cast({ teamId, affiliation: aff, ...(joinCode ? { joinCode } : {}), ...(voteCode ? { voteCode } : {}) })
      setConfirm(null)
    } catch (e) {
      setConfirm(null)
      setError(e instanceof VoteError ? e.message : 'No connection. Your vote was not counted. Try again.')
    } finally {
      setBusy(false)
      void refresh()
    }
  }

  const teams = data?.teams ?? []
  const mine = data?.mine?.teamId
  const open = data?.status === 'open'
  const needTeamCode = !!data?.teamCodesOn && aff !== '' && aff !== NONE
  const teamOf = (id: string) => teams.find((t) => t.id === id)
  // A link like /?vote=1#team-f3 (the leaderboard's "Public team page") scrolls to that team once the list has loaded.
  const loaded = teams.length > 0
  useEffect(() => {
    if (loaded && window.location.hash.startsWith('#team-')) document.getElementById(window.location.hash.slice(1))?.scrollIntoView()
  }, [loaded])

  return (
    <div className="screen vote-page">
      <header className="vote-head">
        {ev.brand.logo && <img src={ev.brand.logo} alt={ev.brand.logoAlt} className="vote-logo" />}
        <h1>{ev.event.name}</h1>
        <p className="vote-sub">People's Choice: vote for your favourite finalist</p>
      </header>

      {offline && !data && <p className="banner" role="status">Cannot reach the server. Check your connection; this page retries by itself.</p>}
      {data && data.status === 'draft' && <p className="banner" role="status">Voting has not opened yet. Keep this page open.</p>}
      {data && data.status === 'closed' && <p className="banner" role="status">Voting is closed. Thank you for taking part!</p>}
      {mine && (
        <p className="vote-done" role="status">
          You voted for <strong>{teamOf(mine)?.appName ?? 'a team'}</strong>. A vote cannot be changed.
        </p>
      )}

      {data && !mine && data.status !== 'closed' && (
        <section className="card vote-who">
          <label htmlFor="aff"><strong>Before you vote:</strong> are you on a finalist team?</label>
          <select id="aff" value={aff} onChange={(e) => pickAff(e.target.value)}>
            <option value="">Choose one…</option>
            <option value={NONE}>I am not on a finalist team</option>
            {teams.map((t) => <option key={t.id} value={t.id}>I am on a finalist team: {t.teamName} ({t.appName})</option>)}
          </select>
          <p className="muted small">You cannot vote for your own team.</p>
          {needTeamCode && (
            <label className="vote-field">Your team's code
              <input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} autoCapitalize="characters" autoComplete="off" />
            </label>
          )}
          {data.voteCodesOn && (
            <label className="vote-field">Vote code (from the organisers)
              <input value={voteCode} onChange={(e) => setVoteCode(e.target.value)} autoCapitalize="characters" autoComplete="off" />
            </label>
          )}
        </section>
      )}
      {error && <p className="banner" role="alert">{error}</p>}

      <ul className="vote-teams">
        {teams.map((t) => {
          const own = aff === t.id
          const isMine = mine === t.id
          const canVote = open && !mine && aff !== '' && !own
          return (
            <li key={t.id} id={`team-${t.id}`} className={isMine ? 'card vote-team mine' : 'card vote-team'}>
              <h2>{t.appName}</h2>
              <p className="muted">{t.teamName} · {t.university}</p>
              <Materials compact team={t} />
              {isMine ? <p className="vote-badge">✓ Your vote</p> : confirm === t.id ? (
                <div className="vote-confirm">
                  <button className="primary" disabled={busy} onClick={() => void vote(t.id)}>{busy ? 'Sending…' : `Yes, vote for ${t.appName}`}</button>
                  <button className="link" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
                </div>
              ) : (
                <button className="primary" disabled={!canVote} onClick={() => { setError(''); setConfirm(t.id) }}>
                  {own ? 'Your own team' : 'Vote'}
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {data && open && !mine && aff === '' && <p className="muted small">Choose your team status above to enable voting.</p>}
      {data?.status === 'closed' && data.results && (
        <section className="card"><h2>Result</h2>
          <ol>{data.results.map((r) => <li key={r.teamId}>{r.teamName}: {r.votes}</li>)}</ol>
        </section>
      )}
    </div>
  )
}
