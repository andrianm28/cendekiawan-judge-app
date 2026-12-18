// Operator panel for the audience vote: open/close, live total, rules, codes, final result, CSV, winner, reset.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useEvent } from '../event/context'
import { download } from '../ui/download'
import { Header } from '../ui/Header'
import './vote.css'
import { VoteApi, voteUrl, type AdminVote, type VoteSettings } from './voteApi'

export function VotePanel({ token, onBack }: { token: string; onBack: () => void }) {
  const ev = useEvent()
  const api = useMemo(() => new VoteApi(token), [token])
  const [d, setD] = useState<AdminVote | null>(null)
  const [error, setError] = useState('')
  const [count, setCount] = useState(20)
  const name = (id: string) => ev.teams.find((t) => t.id === id)?.appName ?? id

  const run = useCallback(async (fn: () => Promise<AdminVote>) => {
    try { setD(await fn()); setError('') } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => {
    void run(api.admin)
    const t = setInterval(() => void run(api.admin), 5000)
    return () => clearInterval(t)
  }, [api, run])

  if (!d) return <div className="screen wide"><Header><button className="link" onClick={onBack}>‹ Back</button></Header><p className="muted">{error || 'Loading…'}</p></div>
  const draft = d.status === 'draft'
  const set = (s: Partial<VoteSettings>) => void run(() => api.settings(s))
  const unused = d.codes.filter((c) => !c.usedAt).length
  return (
    <div className="screen wide vote-panel">
      <Header>
        <div className="bar-title"><strong>Audience vote</strong><span className="sub">People's Choice</span></div>
        <button className="link" onClick={() => window.open('/?voteboard=1', 'vote-board', 'popup,width=1280,height=720')}>Leaderboard ↗</button>
        <button className="link" onClick={() => window.open('/?screen=vote', 'vote-screen', 'popup,width=1280,height=720')}>Projector screen ↗</button>
        <button className="link" onClick={onBack}>‹ Back</button>
      </Header>
      {error && <p className="banner" role="alert">{error}</p>}
      <section className="card">
        <h2>Status: {d.status === 'draft' ? 'not open' : d.status} · {d.total} {d.total === 1 ? 'vote' : 'votes'}</h2>
        <p className="muted small">Public link and QR: <code>{voteUrl()}</code>. Per-team numbers stay hidden until you close the vote.</p>
        <div className="row">
          <button className="primary" disabled={!draft} onClick={() => void run(api.open)}>Open voting</button>
          <button className="primary" disabled={d.status !== 'open'} onClick={() => { if (window.confirm('Close voting now? Nobody can vote after this.')) void run(api.close) }}>Close voting</button>
          <button className="link" onClick={() => { const v = window.prompt('This deletes ALL votes and vote codes (a copy is archived). Type RESET VOTES to confirm.'); if (v) void run(() => api.reset(v)) }}>Reset…</button>
        </div>
      </section>

      <section className="card">
        <h2>Rules</h2>
        <p className="muted small">One vote per person (voter token + network limit). The code rules lock once voting has opened.</p>
        <label className="row"><input type="checkbox" checked={d.settings.teamCodesOn} disabled={!draft} onChange={(e) => set({ teamCodesOn: e.target.checked })} /> Team join codes (a voter declaring a finalist team must type that team's code)</label>
        <label className="row"><input type="checkbox" checked={d.settings.voteCodesOn} disabled={!draft} onChange={(e) => set({ voteCodesOn: e.target.checked })} /> One-time vote codes (every vote needs a code you hand out)</label>
        <label className="row"><input type="checkbox" checked={d.settings.publishResults} onChange={(e) => set({ publishResults: e.target.checked })} /> Show the per-team result on the public page after closing</label>
        <label className="row">Attempts per network address: <input type="number" min={1} defaultValue={d.settings.ipCap} style={{ width: 90 }} onBlur={(e) => { const n = Number(e.target.value); if (n !== d.settings.ipCap) set({ ipCap: n }) }} /> per <input type="number" min={1} defaultValue={d.settings.ipWindowMin} style={{ width: 70 }} onBlur={(e) => { const n = Number(e.target.value); if (n !== d.settings.ipWindowMin) set({ ipWindowMin: n }) }} /> min</label>
        <p className="muted small">Without codes the voter token is the only guard: a person with two devices can vote twice, and a finalist-team member can claim to be an outsider. Codes narrow this; they do not remove it.</p>
      </section>

      {d.settings.teamCodesOn && (
        <section className="card">
          <h2>Team join codes</h2>
          <table><tbody>{ev.teams.map((t) => <tr key={t.id}><td>{t.appName}</td><td><code>{d.teamCodes[t.id] ?? '—'}</code></td></tr>)}</tbody></table>
          <button className="link" disabled={!draft} onClick={() => void run(api.teamCodes)}>Make new codes</button>
        </section>
      )}

      {d.settings.voteCodesOn && (
        <section className="card">
          <h2>Vote codes ({unused} unused of {d.codes.length})</h2>
          <div className="row">
            <input type="number" min={1} max={500} value={count} style={{ width: 90 }} onChange={(e) => setCount(Number(e.target.value))} />
            <button className="primary" disabled={d.status === 'closed'} onClick={() => void run(() => api.codes(count))}>Make codes</button>
            <button className="link" onClick={() => void navigator.clipboard?.writeText(d.codes.filter((c) => !c.usedAt).map((c) => c.code).join('\n'))}>Copy unused codes</button>
          </div>
          <p className="small"><code>{d.codes.filter((c) => !c.usedAt).map((c) => c.code).join('  ')}</code></p>
        </section>
      )}

      {d.status === 'closed' && d.results && (
        <section className="card">
          <h2>Result</h2>
          {d.tie && <p className="banner" role="status">Tie for first place. Pick the winner below.</p>}
          <table>
            <thead><tr><th>Team</th><th>Votes</th><th /></tr></thead>
            <tbody>
              {d.results.map((r) => (
                <tr key={r.teamId}>
                  <td>{name(r.teamId)} <span className="muted small">{r.university}</span></td>
                  <td>{r.votes}</td>
                  <td>{d.leaders.includes(r.teamId) && (
                    d.winner?.teamId === r.teamId ? <strong>✓ People's Choice</strong>
                      : <button className="link" onClick={() => { if (window.confirm(`Confirm ${name(r.teamId)} as People's Choice? It goes to the MC sheet.`)) void run(() => api.winner(r.teamId)) }}>Confirm as winner</button>
                  )}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row"><button className="link" onClick={() => void api.exportCsv().then((t) => download('peoples-choice-votes.csv', t)).catch((e) => setError(String(e.message ?? e)))}>Export CSV</button></div>
        </section>
      )}
      {d.history.length > 0 && <p className="muted small">{d.history.slice(-5).map((h) => `${h.at.slice(11, 19)} ${h.action}`).join(' · ')}</p>}
    </div>
  )
}
