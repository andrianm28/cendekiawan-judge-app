import type { PublicVote } from './voteApi'
import { NONE, type Voting } from './useVoting'

/** "Are you on a finalist team?" and the optional codes. Shown until the device has voted or voting closed. */
export function VoteWho({ data, v }: { data: PublicVote; v: Voting }) {
  const needTeamCode = data.teamCodesOn && v.aff !== '' && v.aff !== NONE
  return (
    <section className="card vote-who">
      <label htmlFor="aff"><strong>Before you vote:</strong> are you on a finalist team?</label>
      <select id="aff" value={v.aff} onChange={(e) => v.pickAff(e.target.value)}>
        <option value="">Choose one…</option>
        <option value={NONE}>I am not on a finalist team</option>
        {data.teams.map((t) => <option key={t.id} value={t.id}>I am on a finalist team: {t.teamName} ({t.appName})</option>)}
      </select>
      <p className="muted small">You cannot vote for your own team.</p>
      {needTeamCode && (
        <label className="vote-field">Your team's code
          <input value={v.joinCode} onChange={(e) => v.setJoinCode(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        </label>
      )}
      {data.voteCodesOn && (
        <label className="vote-field">Vote code (from the organisers)
          <input value={v.voteCode} onChange={(e) => v.setVoteCode(e.target.value)} autoCapitalize="characters" autoComplete="off" />
        </label>
      )}
    </section>
  )
}
