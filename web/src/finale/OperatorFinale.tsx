// Operator board: progress, leaderboard (both judge groups side by side, ties, provisional label), criteria averages,
// Progress Evidence of the technical judges, judges (absent), export and lock. Polls every few seconds.
import { useCallback, useEffect, useState } from 'react'
import type { AdminState, FinaleApi, Results } from './api'
import { GROUPS, type FinaleConfig, type JudgeGroup } from './domain/types'
import type { TeamResult } from './domain/score'
import { FinaleApiError } from './domain/types'

const POLL_MS = 6000
type Tab = 'progress' | 'leaderboard' | 'criteria' | 'evidence' | 'judges' | 'export'
const TABS: [Tab, string][] = [['progress', 'Progress'], ['leaderboard', 'Leaderboard'], ['criteria', 'Criteria'], ['evidence', 'Evidence'], ['judges', 'Judges'], ['export', 'Export & lock']]
const GROUP_NAME: Record<JudgeGroup, string> = { general: 'General judges', technical: 'Technical judges' }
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
        {results.unresolvedTies ? ` · ${results.unresolvedTies} tie${results.unresolvedTies === 1 ? '' : 's'} to decide` : ''}</p>}
      <div className="r1-tabs" role="tablist">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'chip on' : 'chip'} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {!state || !results ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'progress' && <ProgressTab state={state} results={results} />}
          {tab === 'leaderboard' && <Leaderboard cfg={cfg} api={api} state={state} results={results} reload={load} />}
          {tab === 'criteria' && <CriteriaTab cfg={cfg} results={results} />}
          {tab === 'evidence' && <EvidenceTab state={state} cfg={cfg} />}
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
            <tr key={j.id} className={state.absent.includes(j.id) ? 'muted' : ''}><th scope="row">{j.name}{j.group === 'technical' ? ' (tech)' : ''}{state.absent.includes(j.id) ? ' · absent' : ''}</th>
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
        <th>#</th><th>Team</th><th className="num">Total (1-4)</th>{GROUPS.map((g) => <th key={g} className="num">{GROUP_NAME[g]}</th>)}<th className="num">Judges</th><th>Notes</th></tr></thead>
        <tbody>{results.rows.map((r) => (
          <tr key={r.teamId} className={r.tied ? 'r1-tied' : ''}>
            <td>{r.rank ?? '–'}</td><td><b>{r.teamName}</b><br /><small>{r.appName}</small></td>
            <td className="num"><b>{f2(r.total)}</b>{results.centering === 'judge' && <><br /><small>raw {f2(r.rawTotal)} (#{r.rawRank ?? '–'})</small></>}</td>
            {GROUPS.map((g) => <td key={g} className="num">{f2(r.groupTotal[g])}<br /><small>{r.groupDone[g]}/{r.groupExpected[g]}</small></td>)}
            <td className="num">{r.judgesDone}/{r.judgesExpected}</td>
            <td><Notes r={r} cfg={cfg} />
              {r.tieNote === 'unresolved' && (
                <span className="fin-move"><button className="chip" aria-label={`Move ${r.teamName} up`} onClick={() => void move(r.teamId, -1)}>↑</button><button className="chip" aria-label={`Move ${r.teamName} down`} onClick={() => void move(r.teamId, 1)}>↓</button></span>
              )}</td>
          </tr>))}</tbody></table></div>
      <p className="muted small">Ties are flagged. Tie-break: {cfg.tieBreak.map((t) => (t === 'manual' ? 'your own order' : cfg.criteria.find((c) => c.key === t)?.name ?? t)).join(', then ')}.
        Progress: {cfg.progress.mode === 'weighted' ? `technical evidence ratings count for ${Math.round(cfg.progress.evidenceShare * 100)}%` : 'evidence only (shown, not blended into the score)'}. Judges combined: {cfg.combine.mode === 'panel' ? 'panel share' : 'pooled average'}.{state.judges.some((j) => j.ai) && <> AI judge: {results.aiAdvisory ? 'advisory (not in any total)' : 'counts equally with the human technical judges'}.</>} Severity centering: {results.centering === 'judge' ? 'on (raw total and raw rank shown under each total)' : 'off'}.</p>
    </section>
  )
}

const Notes = ({ r, cfg }: { r: TeamResult; cfg: FinaleConfig }) => (
  <>
    {r.tied && <span className="fin-chip warn">Tied{r.tieNote && r.tieNote !== 'unresolved' ? `, by ${cfg.criteria.find((c) => c.key === r.tieNote.split(', ').pop())?.name ?? r.tieNote}` : r.tieNote === 'unresolved' ? ': decide' : ''}</span>}
    {r.demoCapNote && <span className="fin-chip bad" title={r.demoCapNote}>Backup video ×{r.backupVideoJudges}</span>}
    {r.disagreements.length > 0 && <span className="fin-chip warn" title={r.disagreements.join('; ')}>Calibrate: {r.disagreements.join('; ')}</span>}
    {r.coachedClosely && <span className="fin-chip warn">Coached closely</span>}
  </>
)

function CriteriaTab({ cfg, results }: { cfg: FinaleConfig; results: Results }) {
  const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
  return (
    <>
      <section className="card"><h2>Average per criterion</h2>
        <div className="fin-scroll"><table className="r1-table"><thead><tr><th>Criterion</th><th>Scored by</th><th className="num">General</th><th className="num">Technical</th><th className="num">Combined</th></tr></thead>
          <tbody>{cfg.criteria.map((c) => (
            <tr key={c.key}><th scope="row">{c.name}</th><td>{GROUPS.filter((g) => cfg.groups[g].includes(c.key)).map((g) => g[0].toUpperCase()).join(' + ')}</td>
              {GROUPS.map((g) => <td key={g} className="num">{f2(mean(results.rows.map((r) => r.groupAvg[g][c.key])))}</td>)}<td className="num"><b>{f2(results.criterionAvg[c.key])}</b></td></tr>
          ))}</tbody></table></div>
        <p className="muted small">G = general judges, T = technical judges. Weights are internal and not shown.</p>
      </section>
      <section className="card"><h2>By team (combined)</h2>
        <div className="fin-scroll"><table className="r1-table"><thead><tr><th>Team</th>{cfg.criteria.map((c) => <th key={c.key} className="num" title={c.name}>{c.name.split(' ').slice(0, 2).join(' ')}</th>)}</tr></thead>
          <tbody>{results.rows.map((r) => <tr key={r.teamId}><th scope="row">{r.teamName}</th>{cfg.criteria.map((c) => <td key={c.key} className="num">{f2(r.avg[c.key])}</td>)}</tr>)}</tbody></table></div>
      </section>
    </>
  )
}

function EvidenceTab({ state, cfg }: { state: AdminState; cfg: FinaleConfig }) {
  return (
    <section className="card"><h2>Progress evidence (technical judges)</h2>
      {state.finalists.map((f) => {
        const recs = state.evidence.filter((e) => e.teamId === f.id)
        return (
          <div key={f.id} className="fin-ev"><b>{f.order}. {f.teamName}</b>
            {recs.length === 0 ? <span className="muted small"> no record yet</span> : (
              <table className="r1-table"><thead><tr><th>Judge</th><th className="num">Rating</th><th>Spec</th><th>Must</th><th>Guardrails</th><th>Comment</th></tr></thead>
                <tbody>{recs.map((e) => (
                  <tr key={e.judgeId}><th scope="row">{state.judges.find((j) => j.id === e.judgeId)?.name ?? e.judgeId}{state.judges.find((j) => j.id === e.judgeId)?.ai && <span className="fin-chip bad">AI</span>}{e.coachedClosely && <span className="fin-chip warn">Coached closely</span>}</th>
                    <td className="num">{e.rating ?? '–'}</td>
                    <td>{e.baseline.specDone ?? '–'}/{e.baseline.specTotal ?? '–'} → {e.final.specDone ?? '–'}/{e.final.specTotal ?? '–'}</td>
                    <td>{e.baseline.mustDone ?? '–'}/{e.baseline.mustTotal ?? '–'} → {e.final.mustDone ?? '–'}/{e.final.mustTotal ?? '–'}</td>
                    <td>{e.baseline.guardrails === null ? '–' : e.baseline.guardrails ? 'on' : 'off'} → {e.final.guardrails === null ? '–' : e.final.guardrails ? 'on' : 'off'}</td>
                    <td>{e.comment}</td></tr>))}</tbody></table>)}
            {state.sheets.filter((s) => s.teamId === f.id && state.judges.find((j) => j.id === s.judgeId)?.ai && s.reasons).map((s) => (
              <details key={s.judgeId} open><summary><b>{state.judges.find((j) => j.id === s.judgeId)?.name}</b> <span className="fin-chip bad">AI</span> scores and reasons ({s.status})</summary>
                <ul>{Object.entries(s.reasons ?? {}).map(([k, why]) => <li key={k}><b>{cfg.criteria.find((c) => c.key === k)?.name ?? k}: {s.sheet[k] ?? '–'}</b>. {why}</li>)}</ul></details>
            ))}
          </div>
        )
      })}
    </section>
  )
}

function JudgesTab({ api, state, reload }: { api: FinaleApi; state: AdminState; reload: () => Promise<void> }) {
  return (
    <section className="card"><h2>Judges</h2>
      <ul className="fin-list">{state.judges.map((j) => {
        const away = state.absent.includes(j.id)
        return (
          <li key={j.id} className="fin-judge"><span><b>{j.name}</b> {j.ai && <span className="fin-chip bad">AI</span>} <small>{GROUP_NAME[j.group]}</small></span>
            <button className={away ? 'chip on' : 'chip'} aria-pressed={away} onClick={async () => { await api.setAbsent(j.id, !away); await reload() }}>{away ? 'Absent: tap to mark present' : 'Present: tap to mark absent'}</button></li>
        )
      })}</ul>
      <p className="muted small">An absent judge is not expected and cannot submit.</p>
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
      if (locked && results.provisional && !window.confirm(`${results.expected - results.submitted} sheets are still missing. Lock anyway?`)) return
      await api.setLocked(locked, locked && results.provisional)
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
