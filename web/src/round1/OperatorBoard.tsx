import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { CRITERIA } from '../domain/scoring'
import { Header } from '../ui/Header'
import { download } from '../ui/download'
import type { Round1Api } from './api'
import { hasConflict } from './domain/assignment'
import { DEFAULT_K, DEFAULT_TOP_N, RESET_LOCKED_PHRASE, RESET_PHRASE } from './domain/defaults'
import { adminProgress, finalOf } from './logic'
import { RubricForm } from './RubricForm'
import { ApiError, type AdminState, type AssignResult, type AuditEntry, type Entry, type ImportResult, type Results, type SheetRecord } from './types'

type Tab = 'overview' | 'results' | 'assign' | 'scores' | 'import' | 'audit'
const tabs = (n: number): [Tab, string][] => [['overview', 'Progress'], ['results', `Top ${n}`], ['assign', 'Assign'], ['scores', 'Scores'], ['import', 'Import'], ['audit', 'Audit']]
const POLL_MS = 8000

/** A clear message for the refusals the operator can act on (409 has_scores / has_sheet / conflict). */
function describe(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'has_scores') return `Not imported: ${e.message.replace(/ Send force: true to continue\.?$/, '')} Tick "Force" and import again to replace them (the old sheets are discarded).`
    if (e.code === 'has_sheet') return `Not changed: ${e.message}`
    if (e.code === 'conflict') return `Not changed: ${e.message}`
    if (e.code === 'locked') return 'Round 1 is locked. Unlock it first.'
    return e.message
  }
  return e instanceof Error ? e.message : String(e)
}

const Bar = ({ done, total }: { done: number; total: number }) => (
  <span className="r1-bar"><span style={{ width: `${total ? (100 * done) / total : 0}%` }} /></span>
)

export function OperatorBoard({ api, onLogout }: { api: Round1Api; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('overview')
  const [state, setState] = useState<AdminState | null>(null)
  const [results, setResults] = useState<Results | null>(null)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api.adminState(), api.results()])
      setState(s); setResults(r); setError('')
    } catch (e) { setError(describe(e)) }
  }, [api])
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const t = setInterval(() => void refresh(), POLL_MS)
    return () => { clearTimeout(first); clearInterval(t) }
  }, [refresh])

  /** Run an operator action, show its error, and reload the board. */
  const act = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try { const r = await fn(); setError(''); await refresh(); return r } catch (e) { setError(describe(e)) }
  }, [refresh])

  return (
    <div className="screen wide r1">
      <Header hero={<div className="hero"><span className="eyebrow">AWS CendekiAwan · Round 1</span><h1>Operator board</h1></div>}>
        <div className="bar-title" />
        {state && (
          <button className={state.locked ? 'secondary danger' : 'secondary'}
            onClick={() => { if (window.confirm(state.locked ? 'Unlock Round 1?' : 'Lock Round 1? Judges can no longer change sheets.')) void act(() => api.setLocked(!state.locked)) }}>
            {state.locked ? '🔒 Locked · unlock' : 'Lock round'}
          </button>
        )}
        <button className="secondary" onClick={() => void act(async () => download('round1-results.csv', await api.exportCsv()))}>CSV</button>
        <button className="link" onClick={onLogout}>Log out</button>
      </Header>
      {error && <p className="banner" role="alert">{error}</p>}
      <nav className="r1-tabs" role="tablist">
        {tabs(results?.cutLine.n ?? DEFAULT_TOP_N).map(([id, name]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'chip on' : 'chip'} onClick={() => setTab(id)}>{name}</button>)}
      </nav>
      {!state || !results ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'overview' && <Overview state={state} act={act} api={api} />}
          {tab === 'results' && <ResultsTab state={state} results={results} />}
          {tab === 'assign' && <AssignTab state={state} act={act} api={api} />}
          {tab === 'scores' && <ScoresTab state={state} act={act} api={api} />}
          {tab === 'import' && <ImportTab act={act} api={api} locked={state.locked} />}
          {tab === 'audit' && <AuditTab api={api} />}
        </>
      )}
    </div>
  )
}

type Act = <T>(fn: () => Promise<T>) => Promise<T | undefined>
interface TabProps { state: AdminState; act: Act; api: Round1Api }

function Overview({ state, act, api }: TabProps) {
  const p = useMemo(() => adminProgress(state), [state])
  const total = p.entries.reduce((a, e) => a + e.assigned.length, 0)
  const done = p.entries.reduce((a, e) => a + e.submitted, 0)
  return (
    <>
      <section className="card"><h2>Overall</h2><p>{done} of {total} sheets submitted <Bar done={done} total={total} /></p></section>
      <section className="card">
        <h2>Judges</h2>
        <table className="r1-table"><tbody>
          {p.judges.map(({ judge, absent, assigned, submitted }) => (
            <tr key={judge.id}>
              <td><strong>{judge.name}</strong><br /><span className="muted small">{judge.affiliation}</span></td>
              <td><Bar done={submitted} total={assigned} /> <span className="small">{submitted}/{assigned}</span></td>
              <td><label className="toggle"><input type="checkbox" checked={absent}
                onChange={(e) => { if (window.confirm(e.target.checked ? `Mark ${judge.name} absent and move their unsubmitted entries to other judges?` : `Mark ${judge.name} present?`)) void act(() => api.setAbsent(judge.id, e.target.checked)) }} /> Absent</label></td>
            </tr>
          ))}
        </tbody></table>
      </section>
      <section className="card">
        <h2>Entries</h2>
        <table className="r1-table"><tbody>
          {p.entries.map(({ entry, assigned, submitted }) => (
            <tr key={entry.id}>
              <td><strong>{entry.appName}</strong><br /><span className="muted small">{entry.university}</span></td>
              <td><Bar done={submitted} total={assigned.length} /> <span className="small">{submitted}/{assigned.length}</span></td>
            </tr>
          ))}
        </tbody></table>
      </section>
    </>
  )
}

function ResultsTab({ state, results }: { state: AdminState; results: Results }) {
  const name = (id: string) => state.entries.find((e) => e.id === id)?.appName ?? id
  const { n, tiedAcrossCut } = results.cutLine
  return (
    <>
      {tiedAcrossCut.length > 0 && (
        <p className="banner" role="alert">Exact tie across the Top {n} cut line: {tiedAcrossCut.map(name).join(', ')}. Decide it yourself; there is no automatic tie-break.</p>
      )}
      <section className="card">
        <h2>Ranking (complete entries)</h2>
        {results.ranked.length === 0 && <p className="muted">No entry has all its judges' scores yet.</p>}
        <table className="r1-table"><thead><tr><th>#</th><th>Entry</th><th className="num">Final</th><th className="num">Judges</th></tr></thead>
          <tbody>
            {results.ranked.map((r, i) => (
              <Fragment key={r.entryId}>
                {i === n && <tr key="cut" className="r1-cut"><td colSpan={4}>Top {n} cut line</td></tr>}
                <tr key={r.entryId} className={tiedAcrossCut.includes(r.entryId) ? 'r1-tied' : i < n ? 'r1-top' : ''}>
                  <td>{r.rank}</td><td>{name(r.entryId)}</td><td className="num">{r.final}</td><td className="num">{r.judgesDone}/{r.judgesTotal}</td>
                </tr>
              </Fragment>
            ))}
          </tbody></table>
      </section>
      <section className="card">
        <h2>Incomplete</h2>
        {results.incomplete.length === 0 ? <p className="muted">None.</p> : (
          <table className="r1-table"><tbody>{results.incomplete.map((r) => (
            <tr key={r.entryId}><td>{name(r.entryId)}</td><td className="num">{r.judgesDone}/{r.judgesTotal} judges</td></tr>
          ))}</tbody></table>
        )}
      </section>
    </>
  )
}

function AssignTab({ state, act, api }: TabProps) {
  const [k, setK] = useState(DEFAULT_K)
  const [preview, setPreview] = useState<AssignResult | null>(null)
  const [warn, setWarn] = useState('')
  const toggle = (e: Entry, judgeId: string) => {
    const cur = state.assignments[e.id] ?? []
    void act(() => api.setAssignment(e.id, cur.includes(judgeId) ? cur.filter((x) => x !== judgeId) : [...cur, judgeId])).then((r) => setWarn(r?.warnings.join(' ') ?? ''))
  }
  const load = (judgeId: string) => Object.values(state.assignments).filter((a) => a.includes(judgeId)).length
  return (
    <>
      <section className="card">
        <h2>Auto-assign</h2>
        <div className="row">
          <label>Judges per entry <input type="number" min={1} max={state.judges.length} value={k} onChange={(e) => setK(Number(e.target.value) || 1)} style={{ width: 64 }} /></label>
          <button className="secondary" onClick={() => void act(async () => setPreview(await api.assign({ k, dryRun: true })))}>Preview</button>
          <button className="secondary danger" onClick={() => { if (window.confirm('Replace all assignments?')) void act(async () => setPreview(await api.assign({ k }))) }}>Assign</button>
        </div>
        {preview && (preview.problems.length === 0 ? <p className="muted small">No problems.</p> : <ul>{preview.problems.map((p) => <li key={p.message} className="banner">{p.message}</li>)}</ul>)}
        <p className="muted small">Load per judge: {state.judges.map((j) => `${j.name.split(' ')[0]} ${load(j.id)}`).join(' · ')}</p>
      </section>
      <section className="card">
        <h2>Assignments</h2>
        {warn && <p className="banner" role="status">{warn}</p>}
        <table className="r1-table"><tbody>
          {state.entries.map((e) => (
            <tr key={e.id}>
              <td><strong>{e.appName}</strong><br /><span className="muted small">{e.university}</span></td>
              <td className="r1-assign">
                {state.judges.map((j) => {
                  const on = (state.assignments[e.id] ?? []).includes(j.id)
                  const conflict = hasConflict(e, j)
                  return <button key={j.id} className={on ? 'chip on' : 'chip'} aria-pressed={on} disabled={conflict && !on}
                    title={conflict ? 'Conflict of interest' : undefined} onClick={() => toggle(e, j.id)}>{j.name.split(' ').slice(-1)[0]}</button>
                })}
              </td>
            </tr>
          ))}
        </tbody></table>
      </section>
    </>
  )
}

function ScoresTab({ state, act, api }: TabProps) {
  const [edit, setEdit] = useState<SheetRecord | null>(null)
  const [draft, setDraft] = useState<SheetRecord | null>(null)
  const [reason, setReason] = useState('')
  const judge = (id: string) => state.judges.find((j) => j.id === id)?.name ?? id
  const entry = (id: string) => state.entries.find((e) => e.id === id)?.appName ?? id
  if (edit && draft) {
    return (
      <section className="card">
        <h2>Correct {judge(edit.judgeId)} on {entry(edit.entryId)}</h2>
        <RubricForm sheet={draft.sheet} note={draft.note} disabled={false}
          onPick={(k, l) => setDraft({ ...draft, sheet: { ...draft.sheet, [k]: l } })} onNote={(note) => setDraft({ ...draft, note })} />
        <label className="reason">Reason (required, goes in the audit log)
          <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row">
          <button className="secondary" onClick={() => setEdit(null)}>Cancel</button>
          <button className="primary compact" disabled={!reason.trim() || (draft.status === 'submitted' && finalOf(draft.sheet) === null)}
            onClick={() => void act(() => api.correctScore(edit.judgeId, edit.entryId, { sheet: draft.sheet, note: draft.note, status: draft.status, reason: reason.trim() })).then(() => { setEdit(null); setReason('') })}>
            Save correction
          </button>
        </div>
      </section>
    )
  }
  return (
    <section className="card">
      <h2>All sheets</h2>
      {state.sheets.length === 0 && <p className="muted">No sheets yet.</p>}
      <table className="r1-table"><tbody>
        {state.sheets.map((s) => (
          <tr key={`${s.judgeId}|${s.entryId}`}>
            <td>{judge(s.judgeId)}</td><td>{entry(s.entryId)}</td>
            <td className="num">{finalOf(s.sheet) ?? `${CRITERIA.filter((k) => s.sheet[k]).length}/8`}</td>
            <td><span className={`pill ${s.status}`}>{s.status}</span></td>
            <td><button className="secondary" onClick={() => { setEdit(s); setDraft(s) }}>Correct</button></td>
          </tr>
        ))}
      </tbody></table>
    </section>
  )
}

function ImportTab({ act, api, locked }: { act: Act; api: Round1Api; locked: boolean }) {
  const [text, setText] = useState('')
  const [out, setOut] = useState<ImportResult | null>(null)
  const [msg, setMsg] = useState('')
  const [force, setForce] = useState(false)
  const run = async () => {
    let data
    try { data = JSON.parse(text) } catch { setMsg('That is not valid JSON.'); return }
    if (!data || !Array.isArray(data.entries) || !Array.isArray(data.judges)) { setMsg('Expected { "entries": [...], "judges": [...] }.'); return }
    if (!window.confirm('Replace all entries and judges? Existing scores are cleared.')) return
    setMsg('')
    setOut((await act(() => api.importData({ ...data, force }))) ?? null)
  }
  return (
    <>
      <section className="card">
        <h2>Import entries and judges</h2>
        <p className="muted small">Paste or upload JSON: {'{ "entries": [{id, teamName, appName, university, category, appUrl, deckUrl, videoUrl}], "judges": [{id, name, title, affiliation}] }'}. Links must be https.</p>
        <input type="file" accept="application/json,.json" onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
        <textarea className="r1-json" rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="Import JSON" />
        {msg && <p className="banner" role="alert">{msg}</p>}
        <label className="r1-force"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force: replace even if judges have already submitted sheets</label>
        <button className="secondary danger" disabled={!text.trim()} onClick={() => void run()}>Import</button>
      </section>
      {out && (
        <section className="card">
          <h2>New judge PINs (shown once)</h2>
          <table className="r1-table"><tbody>{out.judges.map((j) => <tr key={j.id}><td>{j.name}</td><td className="num"><code>{j.pin}</code></td></tr>)}</tbody></table>
        </section>
      )}
      <section className="card">
        <h2>Reset</h2>
        <button className="secondary danger" onClick={() => { const phrase = locked ? RESET_LOCKED_PHRASE : RESET_PHRASE; if (window.prompt(`Type ${phrase} to erase all Round 1 scores`) === phrase) void act(() => api.reset(phrase)) }}>Reset all data…</button>
      </section>
    </>
  )
}

function AuditTab({ api }: { api: Round1Api }) {
  const [log, setLog] = useState<AuditEntry[] | null>(null)
  useEffect(() => { void api.audit().then(setLog).catch(() => setLog([])) }, [api])
  return (
    <section className="card">
      <h2>Audit log</h2>
      {!log ? <p className="muted">Loading…</p> : log.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="audit">{[...log].reverse().map((a, i) => <li key={i}><time>{a.at.slice(0, 19).replace('T', ' ')}</time> <strong>{a.actor}</strong> {a.action} <span className="muted small">{JSON.stringify(a.detail)}</span></li>)}</ul>
      )}
    </section>
  )
}
