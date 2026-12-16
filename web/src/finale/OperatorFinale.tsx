// Operator board: progress, leaderboard (ties, validator labels and caps, provisional label), criteria averages,
// validator notes, judges (absent), export and lock. Polls every few seconds.
import { useCallback, useEffect, useState } from 'react'
import type { AdminState, FinaleApi, Results } from './api'
import { LABEL_NAME, noteReady, type FinaleConfig, type JudgeGroup } from './domain/types'
import type { TeamResult } from './domain/score'
import { FinaleApiError } from './domain/types'

const POLL_MS = 6000
type Tab = 'progress' | 'leaderboard' | 'criteria' | 'notes' | 'judges' | 'export'
const TABS: [Tab, string][] = [['progress', 'Progress'], ['leaderboard', 'Leaderboard'], ['criteria', 'Criteria'], ['notes', 'Validator notes'], ['judges', 'Judges'], ['export', 'Export & lock']]
const GROUP_NAME: Record<JudgeGroup, string> = { general: 'General judges', validator: 'Validators (no score)' }
const f2 = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(2))

export function OperatorApp({ api, cfg, onLogout }: { api: FinaleApi; cfg: FinaleConfig; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('leaderboard')
  const [state, setState] = useState<AdminState | null>(null)
  const [results, setResults] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api.adminState(), api.results()])
      setState(s); setResults(r); setError('')
    } catch (e) {
      if (e instanceof FinaleApiError && e.status === 401) onLogout()
      else setError(e instanceof Error ? e.message : 'No answer from the server')
    }
  }, [api, onLogout])
  useEffect(() => {
    const first = setTimeout(() => void load(), 0)
    const t = setInterval(() => void load(), POLL_MS)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [load])

  return (
    <div className="screen r1 fin fin-op">
      <header className="header fin-bar"><div className="fin-who"><b>Operator</b><span>{cfg.title}</span></div>
        <button className="secondary" onClick={onLogout}>Log out</button></header>
      {error && <p className="banner" role="alert">{error}</p>}
      {results && <p className={results.provisional ? 'banner warn' : 'fin-done'} role="status">
        {results.provisional ? `PROVISIONAL: ${results.submitted} of ${results.expected} sheets submitted` : `FINAL: all ${results.expected} sheets submitted`}{results.locked ? ' · LOCKED' : ''}
        {results.unresolvedTies ? ` · ${results.unresolvedTies} tie${results.unresolvedTies === 1 ? '' : 's'} to decide` : ''}
        {results.notesMissing.length ? ` · ${results.notesMissing.length} validator notes missing` : ''}
        {results.labelsDiffer.length ? ` · ${results.labelsDiffer.length} validator labels differ` : ''}</p>}
      <div className="r1-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'chip on' : 'chip'} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {!state || !results ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'progress' && <ProgressTab state={state} results={results} />}
          {tab === 'leaderboard' && <Leaderboard cfg={cfg} api={api} state={state} results={results} reload={load} />}
          {tab === 'criteria' && <CriteriaTab cfg={cfg} results={results} />}
          {tab === 'notes' && <NotesTab state={state} results={results} />}
          {tab === 'judges' && <JudgesTab api={api} state={state} reload={load} />}
          {tab === 'export' && <ExportTab api={api} results={results} reload={load} />}
        </>
      )}
    </div>
  )
}

function ProgressTab({ state, results }: { state: AdminState; results: Results }) {
  const sub = new Map(state.sheets.filter((s) => s.status === 'submitted').map((s) => [`${s.judgeId}#${s.teamId}`, true]))
  const drafts = new Map(state.sheets.filter((s) => s.status === 'draft').map((s) => [`${s.judgeId}#${s.teamId}`, true]))
  return (
    <section className="card"><h2>Who has submitted</h2>
      <div className="fin-scroll"><table className="r1-table fin-matrix"><thead><tr><th>Judge</th>{state.finalists.map((f) => <th key={f.id} title={f.teamName}>{f.order}</th>)}<th className="num">Done</th></tr></thead>
        <tbody>{state.judges.map((j) => {
          const done = state.finalists.filter((f) => sub.has(`${j.id}#${f.id}`)).length
          return (
            <tr key={j.id} className={state.absent.includes(j.id) ? 'muted' : ''}><th scope="row">{j.name}{j.group === 'validator' ? ' (validator)' : ''}{state.absent.includes(j.id) ? ' · absent' : ''}</th>
              {state.finalists.map((f) => <td key={f.id}>{sub.has(`${j.id}#${f.id}`) ? '✓' : drafts.has(`${j.id}#${f.id}`) ? '…' : ''}</td>)}<td className="num">{done}/{state.finalists.length}</td></tr>
          )
        })}</tbody></table></div>
      <p className="muted small">✓ submitted, … draft. {results.submitted} of {results.expected} expected sheets are in.</p>
    </section>
  )
}

function Leaderboard({ cfg, api, state, results, reload }: { cfg: FinaleConfig; api: FinaleApi; state: AdminState; results: Results; reload: () => Promise<void> }) {
  const unresolved = results.rows.filter((r) => r.tieNote === 'unresolved')
  const move = async (id: string, d: -1 | 1) => {
    const base = state.manualOrder.length ? state.manualOrder : unresolved.map((r) => r.teamId)
    const order = [...new Set([...base, ...unresolved.map((r) => r.teamId)])]
    const i = order.indexOf(id), j = i + d
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    await api.putManualOrder(order)
    await reload()
  }
  return (
    <section className="card"><h2>Leaderboard {results.provisional && <span className="fin-chip bad">Provisional</span>}</h2>
      <div className="fin-scroll"><table className="r1-table fin-board"><thead><tr>
        <th>#</th><th>Team</th><th className="num">Total (1-4)</th><th>Validator</th><th className="num">Judges</th><th>Notes</th></tr></thead>
        <tbody>{results.rows.map((r) => (
          <tr key={r.teamId} className={r.tied ? 'r1-tied' : ''}>
            <td>{r.rank ?? '–'}</td><td><b>{r.teamName}</b><br /><small>{r.appName}</small></td>
            <td className="num"><b>{f2(r.total)}</b>{r.capNote && <><br /><small>without cap {f2(r.uncappedTotal)}</small></>}</td>
            <td>{r.validatorLabel ? LABEL_NAME[r.validatorLabel] : <span className="fin-chip bad">Missing</span>}{r.capNote && <><br /><small>{r.capNote}</small></>}</td>
            <td className="num">{r.judgesDone}/{r.judgesExpected}</td>
            <td><Notes r={r} cfg={cfg} results={results} />
              {r.tieNote === 'unresolved' && (
                <span className="fin-move"><button className="chip" aria-label={`Move ${r.teamName} up`} onClick={() => void move(r.teamId, -1)}>↑</button><button className="chip" aria-label={`Move ${r.teamName} down`} onClick={() => void move(r.teamId, 1)}>↓</button></span>
              )}</td>
          </tr>))}</tbody></table></div>
      <p className="muted small">Ties are flagged. Tie-break: {cfg.tieBreak.map((t) => (t === 'manual' ? 'your own order' : cfg.criteria.find((c) => c.key === t)?.name ?? t)).join(', then ')}.
Validator caps are applied to each score: Partly verified max {cfg.validation.caps.partly}, Not verified max {cfg.validation.caps.not_verified} on {cfg.validation.capCriteria.map((k) => cfg.criteria.find((c) => c.key === k)?.name.split(' ')[0] ?? k).join(' and ')}. Only the 4 general judges score.</p>
    </section>
  )
}

const Notes = ({ r, cfg, results }: { r: TeamResult; cfg: FinaleConfig; results: Results }) => (
  <>
    {r.judgeFlag && <span className="fin-chip bad" title={`Not scored by ${r.excludedJudges.join(', ')} (conflict). Averages are centered.`}>{r.judgeFlag}</span>}
    {results.labelsDiffer.includes(r.teamId) && <span className="fin-chip bad" title="Validator labels differ. The stricter one is used. Resolve before the lock.">Labels differ</span>}
    {r.tied && <span className="fin-chip warn">Tied{r.tieNote && r.tieNote !== 'unresolved' ? `, by ${cfg.criteria.find((c) => c.key === r.tieNote.split(', ').pop())?.name ?? r.tieNote}` : r.tieNote === 'unresolved' ? ': decide' : ''}</span>}
    {r.demoCapNote && <span className="fin-chip bad" title={r.demoCapNote}>Backup video ×{r.backupVideoJudges}</span>}
  </>
)

function CriteriaTab({ cfg, results }: { cfg: FinaleConfig; results: Results }) {
  return (
    <>
      <section className="card"><h2>Average per criterion</h2>
        <div className="fin-scroll"><table className="r1-table"><thead><tr><th>Criterion</th><th className="num">Average (after caps)</th></tr></thead>
          <tbody>{cfg.criteria.map((c) => <tr key={c.key}><th scope="row">{c.name}</th><td className="num"><b>{f2(results.criterionAvg[c.key])}</b></td></tr>)}</tbody></table></div>
        <p className="muted small">Weights are internal and not shown.</p>
      </section>
      <section className="card"><h2>By team</h2>
        <div className="fin-scroll"><table className="r1-table"><thead><tr><th>Team</th>{cfg.criteria.map((c) => <th key={c.key} className="num" title={c.name}>{c.name.split(' ')[0]}</th>)}</tr></thead>
          <tbody>{results.rows.map((r) => <tr key={r.teamId}><th scope="row">{r.teamName}</th>{cfg.criteria.map((c) => <td key={c.key} className="num">{f2(r.avg[c.key])}</td>)}</tr>)}</tbody></table></div>
      </section>
    </>
  )
}

function NotesTab({ state, results }: { state: AdminState; results: Results }) {
  return (
    <section className="card"><h2>Validator notes</h2>
      {state.finalists.map((f) => {
        const recs = state.notes.filter((e) => e.teamId === f.id)
        return (
          <div key={f.id} className="fin-ev"><b>{f.order}. {f.teamName}</b>
            {results.notesMissing.includes(f.id) && <span className="fin-chip bad">No complete note</span>}
            {recs.length === 0 ? <span className="muted small"> no record yet</span> : (
              <table className="r1-table"><thead><tr><th>Validator</th><th>Label</th><th>Evidence</th><th>Ready</th></tr></thead>
                <tbody>{recs.map((e) => (
                  <tr key={e.judgeId}><th scope="row">{state.judges.find((j) => j.id === e.judgeId)?.name ?? e.judgeId}</th>
                    <td>{e.label ? LABEL_NAME[e.label] : '–'}</td><td>{e.lines.filter(Boolean).join(' | ')}</td><td>{noteReady(e) ? '✓' : '…'}</td></tr>))}</tbody></table>)}
          </div>
        )
      })}
      <p className="muted small">General judges see the latest complete note per team. Notes must be in before the lock.</p>
    </section>
  )
}

function JudgesTab({ api, state, reload }: { api: FinaleApi; state: AdminState; reload: () => Promise<void> }) {
  const [judge, setJudge] = useState('')
  const [team, setTeam] = useState('')
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState('')
  return (
    <section className="card"><h2>Judges</h2>
      <ul className="fin-list">{state.judges.map((j) => {
        const away = state.absent.includes(j.id)
        return (
          <li key={j.id} className="fin-judge"><span><b>{j.name}</b> <small>{GROUP_NAME[j.group]}</small></span>
            <button className={away ? 'chip on' : 'chip'} aria-pressed={away} onClick={async () => { await api.setAbsent(j.id, !away); await reload() }}>{away ? 'Absent: tap to mark present' : 'Present: tap to mark absent'}</button></li>
        )
      })}</ul>
      <p className="muted small">An absent judge is not expected and cannot submit. Validators are never expected to score.</p>
      <h2>Conflict of interest</h2>
      <ul className="fin-list">{state.excluded.map((e) => (
        <li key={`${e.judgeId}#${e.teamId}`} className="fin-judge"><span>{state.judges.find((j) => j.id === e.judgeId)?.name ?? e.judgeId} does not score {state.finalists.find((f) => f.id === e.teamId)?.teamName ?? e.teamId}</span>
          <button className="chip" onClick={async () => { await api.setExcluded(e.judgeId, e.teamId, false, ''); await reload() }}>Remove</button></li>))}</ul>
      <div className="r1-chips">
        <select aria-label="Judge" value={judge} onChange={(e) => setJudge(e.target.value)}><option value="">Judge…</option>{state.judges.filter((j) => j.group === 'general').map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}</select>
        <select aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}><option value="">Team…</option>{state.finalists.map((f) => <option key={f.id} value={f.id}>{f.order}. {f.teamName}</option>)}</select>
        <input aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="chip" disabled={!judge || !team || !reason.trim()} onClick={async () => {
          try { await api.setExcluded(judge, team, true, reason); setReason(''); setMsg(''); await reload() } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed') }
        }}>Exclude</button>
      </div>
      {msg && <p role="alert">{msg}</p>}
      <p className="muted small">An excluded judge is not expected for that team, and the lock does not wait for the sheet. The team shows "3 judges" on the board. Judges see no change.</p>
    </section>
  )
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function ExportTab({ api, results, reload }: { api: FinaleApi; results: Results; reload: () => Promise<void> }) {
  const [msg, setMsg] = useState('')
  const lock = async (locked: boolean) => {
    try {
      const open = results.provisional || results.notesMissing.length > 0 || results.labelsDiffer.length > 0
      if (locked && open && !window.confirm(`${results.expected - results.submitted} sheets and ${results.notesMissing.length} validator notes are still missing, or validator labels differ. Lock anyway?`)) return
      await api.setLocked(locked, locked && open)
      setMsg(locked ? 'Locked.' : 'Unlocked.')
      await reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Failed') }
  }
  return (
    <section className="card"><h2>Export</h2>
      <div className="r1-chips">
        <button className="chip" onClick={async () => download('finale-leaderboard.csv', await api.exportCsv('leaderboard'))}>Leaderboard CSV</button>
        <button className="chip" onClick={async () => download('finale-sheets.csv', await api.exportCsv('sheets'))}>Judge scores and notes CSV</button>
      </div>
      <p className="muted small">Opens in Excel. {results.provisional ? 'The leaderboard file is marked PROVISIONAL.' : ''}</p>
      <h2>Lock</h2>
      <button className="primary" onClick={() => void lock(!results.locked)}>{results.locked ? 'Unlock the Finale' : 'Lock the Finale'}</button>
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}
