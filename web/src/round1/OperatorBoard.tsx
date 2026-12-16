import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { Header } from '../ui/Header'
import { download } from '../ui/download'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { hasConflict } from './domain/assignment'
import { fmt } from './domain/text'
import { adminProgress, finalOf } from './logic'
import { RubricForm } from './RubricForm'
import type { AppFeedback } from './types'
import { SettingsTab } from './SettingsTab'
import { LiveLeaderboard } from './LiveLeaderboard'
import { StatusTab } from './StatusTab'
import {
  ApiError, type AdminState, type AssignResult, type AuditEntry, type Entry, type ImportResult, type Results, type SheetRecord,
  type StageStatus, type StoredConfig,
} from './types'

type Tab = 'overview' | 'status' | 'results' | 'assign' | 'scores' | 'import' | 'feedback' | 'audit' | 'settings'
const TAB_IDS: Tab[] = ['overview', 'status', 'results', 'assign', 'scores', 'import', 'feedback', 'audit', 'settings']

/** A clear message for the refusals the operator can act on. */
function describe(e: unknown, lockedText: string): string {
  if (e instanceof ApiError) {
    if (e.code === 'has_scores') return `Not saved: ${e.message.replace(/ Send force: true to continue\.?$/, '')} Tick "Force" and try again (this is audited).`
    if (e.code === 'has_sheet' || e.code === 'conflict') return `Not changed: ${e.message}`
    if (e.code === 'locked') return lockedText
    return e.message
  }
  return e instanceof Error ? e.message : String(e)
}

const Bar = ({ done, total }: { done: number; total: number }) => (
  <span className="r1-bar"><span style={{ width: `${total ? (100 * done) / total : 0}%` }} /></span>
)

type Act = <T>(fn: () => Promise<T>) => Promise<T | undefined>

export function OperatorBoard({ api, onLogout, onConfig }: { api: Round1Api; onLogout: () => void; onConfig: (c: StoredConfig) => void }) {
  const { c, t } = useCfg()
  const [tab, setTab] = useState<Tab>('overview')
  const [stageId, setStageId] = useState<string>(c.stages[0].id)
  const [stages, setStages] = useState<StageStatus[]>([])
  const [state, setState] = useState<AdminState | null>(null)
  const [results, setResults] = useState<Results | null>(null)
  const [error, setError] = useState('')
  const stage = stages.find((s) => s.id === stageId)
  const stageName = stage?.name ?? c.stages.find((s) => s.id === stageId)?.name ?? ''
  const lockedText = t('lockedOperator', { stage: stageName })

  const refresh = useCallback(async () => {
    try {
      const list = await api.stages()
      setStages(list)
      if (!list.find((s) => s.id === stageId)?.open) { setState(null); setResults(null); setError(''); return }
      const [s, r] = await Promise.all([api.adminState(stageId), api.results(stageId)])
      setState(s); setResults(r); setError('')
    } catch (e) { setError(describe(e, lockedText)) }
  }, [api, stageId, lockedText])
  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0)
    const timer = setInterval(() => void refresh(), c.timing.pollMs)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [refresh, c.timing.pollMs])

  /** Run an operator action, show its error, and reload the board. */
  const act = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try { const r = await fn(); setError(''); await refresh(); return r } catch (e) { setError(describe(e, lockedText)) }
  }, [refresh, lockedText])

  const tabName = (id: Tab) => ({
    overview: t('tabProgress'), status: t('tabStatus'), results: t('tabResults', { n: stage?.cutN ?? c.stages.find((s) => s.id === stageId)?.cutN ?? '' }),
    assign: t('tabAssign'), scores: t('tabScores'), import: t('tabImport'), feedback: t('tabFeedback'), audit: t('tabAudit'), settings: t('tabSettings'),
  })[id]
  const stageBound = tab !== 'status' && tab !== 'settings' && tab !== 'import' && tab !== 'audit' && tab !== 'feedback'

  return (
    <div className="screen wide r1">
      <Header hero={<div className="hero"><span className="eyebrow">{c.eventName} · {stageName}</span><h1>{t('operatorTitle')}</h1></div>}>
        <div className="bar-title" />
        {state && (
          <button className={state.locked ? 'secondary danger' : 'secondary'}
            onClick={() => { if (window.confirm(state.locked ? t('confirmUnlock', { stage: stageName }) : t('confirmLock', { stage: stageName }))) void act(() => api.setLocked(stageId, !state.locked)) }}>
            {state.locked ? t('unlockButton') : t('lockButton', { stage: stageName })}
          </button>
        )}
        <button className="secondary" disabled={!state} onClick={() => void act(async () => download(c.csv.filename, await api.exportCsv(stageId)))}>{t('csvButton')}</button>
        <button className="link" onClick={onLogout}>{t('logout')}</button>
      </Header>
      {error && <p className="banner" role="alert">{error}</p>}
      {stages.length > 1 && (
        <div className="r1-chips" role="group" aria-label={t('stageLabel')}>
          {stages.map((s) => (
            <button key={s.id} className={s.id === stageId ? 'chip on' : 'chip'} aria-pressed={s.id === stageId} onClick={() => { setStageId(s.id); setState(null); setResults(null) }}>
              {s.name}{!s.open ? ' (not open)' : s.locked ? ' 🔒' : ''}
            </button>
          ))}
        </div>
      )}
      <nav className="r1-tabs" role="tablist">
        {TAB_IDS.map((id) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'chip on' : 'chip'} onClick={() => setTab(id)}>{tabName(id)}</button>)}
      </nav>
      {tab === 'settings' && <SettingsTab api={api} act={act} onConfig={onConfig} judges={state?.judges ?? []} />}
      {tab === 'status' && stage?.open && <StatusTab api={api} stageId={stageId} />}
      {tab === 'import' && <ImportTab act={act} api={api} locked={stages.some((s) => s.locked)} />}
      {tab === 'feedback' && <AppFeedbackTab api={api} act={act} />}
      {tab === 'audit' && <AuditTab api={api} stages={stages} />}
      {stageBound && stage && !stage.open && <NotOpen api={api} stages={stages} stage={stage} act={act} />}
      {stageBound && (stage?.open ?? true) && (!state || !results ? <p className="muted">Loading…</p> : (
        <>
          {tab === 'overview' && <Overview state={state} act={act} api={api} />}
          {tab === 'results' && <ResultsTab state={state} results={results} stages={stages} stageId={stageId} act={act} api={api} />}
          {tab === 'assign' && <AssignTab state={state} act={act} api={api} stageId={stageId} k={stage?.kPerEntry ?? 1} />}
          {tab === 'scores' && <ScoresTab state={state} act={act} api={api} stageId={stageId} />}
        </>
      ))}
    </div>
  )
}

/** A later stage before it is open: say what is missing and offer to open it. */
function NotOpen({ api, stages, stage, act }: { api: Round1Api; stages: StageStatus[]; stage: StageStatus; act: Act }) {
  const prev = stages[stages.findIndex((s) => s.id === stage.id) - 1]
  const [force, setForce] = useState(false)
  return (
    <section className="card">
      <h2>{stage.name} is not open</h2>
      <p className="muted small">It opens from the shortlist of {prev?.name}: lock {prev?.name} first, and settle any tie across its cut line. The shortlist is frozen when you open it.</p>
      <label className="r1-force"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force: open even if some entries in {prev?.name} are incomplete (they are left out)</label>
      <button className="secondary danger" disabled={!prev?.locked} onClick={() => { if (window.confirm(`Open ${stage.name} from the ${prev?.name} shortlist?`)) void act(() => api.openStage(stage.id, force)) }}>Open {stage.name}</button>
      {!prev?.locked && <p className="muted small">{prev?.name} is not locked yet.</p>}
    </section>
  )
}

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

function ResultsTab({ state, results, stages, stageId, act, api }: TabProps & { results: Results; stages: StageStatus[]; stageId: string }) {
  const name = (id: string) => state.entries.find((e) => e.id === id)?.appName ?? id
  const { n, tiedAcrossCut, slots } = results.cutLine
  const [pick, setPick] = useState<string[]>([])
  const [topOnly, setTopOnly] = useState(false)
  const idx = stages.findIndex((s) => s.id === stageId)
  const next = stages[idx + 1]
  const stage = stages[idx]
  const inList = new Set(results.shortlist ?? [])
  return (
    <>
      {tiedAcrossCut.length > 0 && (
        <section className="card" aria-label="Tie across the cut line">
          <p className="banner" role="alert">Exact tie across the Top {n} cut line: {tiedAcrossCut.map(name).join(', ')}. There is no automatic tie-break: pick the {slots} that go on.</p>
          {results.cutLine.resolved && <p className="muted small">Picked: {results.cutLine.resolved.map(name).join(', ')}</p>}
          <div className="r1-assign">
            {tiedAcrossCut.map((id) => (
              <button key={id} className={pick.includes(id) ? 'chip on' : 'chip'} aria-pressed={pick.includes(id)}
                onClick={() => setPick(pick.includes(id) ? pick.filter((x) => x !== id) : [...pick, id])}>{name(id)}</button>
            ))}
          </div>
          <button className="secondary" disabled={pick.length !== slots || (next?.open ?? false)}
            onClick={() => { if (window.confirm(`Put ${pick.map(name).join(', ')} on the shortlist? This is audited.`)) void act(() => api.resolveTie(stageId, pick)).then(() => setPick([])) }}>
            Confirm pick ({pick.length}/{slots})
          </button>
        </section>
      )}
      {next && !next.open && stage?.locked && results.shortlist && (
        <p className="banner" role="status">{results.shortlist.length} entries are shortlisted for {next.name}. Open it from the {next.name} stage tab.</p>
      )}
      <label className="r1-top-only"><input type="checkbox" checked={topOnly} onChange={(e) => setTopOnly(e.target.checked)} /> Top {n} only (view filter, operator only)</label>
      {stage?.open && <LiveLeaderboard api={api} stageId={stageId} topOnly={topOnly} />}
      <section className="card">
        <h2>Ranking (complete entries)</h2>
        {results.ranked.length === 0 && <p className="muted">No entry has all its judges' scores yet.</p>}
        <table className="r1-table"><thead><tr><th>#</th><th>Entry</th><th className="num">Final</th><th className="num">Judges</th></tr></thead>
          <tbody>
            {results.ranked.map((r, i) => !(topOnly && (r.rank ?? 0) > n) && (
              <Fragment key={r.entryId}>
                {i === n && !topOnly && <tr key="cut" className="r1-cut"><td colSpan={4}>Top {n} cut line</td></tr>}
                <tr key={r.entryId} className={tiedAcrossCut.includes(r.entryId) ? 'r1-tied' : inList.has(r.entryId) ? 'r1-top' : ''}>
                  <td>{r.rank}</td><td>{name(r.entryId)}</td><td className="num">{r.final}</td><td className="num">{r.judgesDone}/{r.judgesTotal}</td>
                </tr>
              </Fragment>
            ))}
          </tbody></table>
      </section>
      <TeamFeedbackList state={state} results={results} />
      <ScreeningNotes state={state} topOnly={topOnly} />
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

function AssignTab({ state, act, api, stageId, k: stageK }: TabProps & { stageId: string; k: number }) {
  const { c } = useCfg()
  const [k, setK] = useState(stageK)
  const [preview, setPreview] = useState<AssignResult | null>(null)
  const [warn, setWarn] = useState('')
  const toggle = (e: Entry, judgeId: string) => {
    const cur = state.assignments[e.id] ?? []
    void act(() => api.setAssignment(stageId, e.id, cur.includes(judgeId) ? cur.filter((x) => x !== judgeId) : [...cur, judgeId])).then((r) => setWarn(r?.warnings.join(' ') ?? ''))
  }
  const load = (judgeId: string) => Object.values(state.assignments).filter((a) => a.includes(judgeId)).length
  return (
    <>
      <section className="card">
        <h2>Auto-assign</h2>
        <div className="row">
          <label>Judges per entry <input type="number" min={1} max={state.judges.length} value={k} onChange={(e) => setK(Number(e.target.value) || 1)} style={{ width: 64 }} /></label>
          <button className="secondary" onClick={() => void act(async () => setPreview(await api.assign(stageId, { k, dryRun: true })))}>Preview</button>
          <button className="secondary danger" onClick={() => { if (window.confirm('Replace all assignments?')) void act(async () => setPreview(await api.assign(stageId, { k }))) }}>Assign</button>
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
                  const conflict = hasConflict(e, j, c.conflictRule)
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

function ScoresTab({ state, act, api, stageId }: TabProps & { stageId: string }) {
  const { c } = useCfg()
  const [edit, setEdit] = useState<SheetRecord | null>(null)
  const [draft, setDraft] = useState<SheetRecord | null>(null)
  const [reason, setReason] = useState('')
  const judge = (id: string) => state.judges.find((j) => j.id === id)?.name ?? id
  const entry = (id: string) => state.entries.find((e) => e.id === id)?.appName ?? id
  const keys = c.rubric.criteria.map((x) => x.key)
  if (edit && draft) {
    return (
      <section className="card">
        <h2>Correct {judge(edit.judgeId)} on {entry(edit.entryId)}</h2>
        <RubricForm sheet={draft.sheet} note={draft.note} feedback={draft.feedback ?? ''} disabled={false} onFeedback={(feedback) => setDraft({ ...draft, feedback })}
          onPick={(k, l) => setDraft({ ...draft, sheet: { ...draft.sheet, [k]: l } })} onNote={(note) => setDraft({ ...draft, note })} />
        <label className="reason">Reason (required, goes in the audit log)
          <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="row">
          <button className="secondary" onClick={() => setEdit(null)}>Cancel</button>
          <button className="primary compact" disabled={!reason.trim() || (draft.status === 'submitted' && finalOf(c.rubric, draft.sheet) === null)}
            onClick={() => void act(() => api.correctScore(stageId, edit.judgeId, edit.entryId, { sheet: draft.sheet, note: draft.note, feedback: draft.feedback ?? '', status: draft.status, reason: reason.trim() })).then(() => { setEdit(null); setReason('') })}>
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
            <td className="num">{finalOf(c.rubric, s.sheet) ?? `${keys.filter((k) => s.sheet[k]).length}/${keys.length}`}</td>
            <td><span className={`pill ${s.status}`}>{s.status}</span></td>
            <td><button className="secondary" onClick={() => { setEdit(s); setDraft(s) }}>Correct</button></td>
          </tr>
        ))}
      </tbody></table>
    </section>
  )
}

function ImportTab({ act, api, locked }: { act: Act; api: Round1Api; locked: boolean }) {
  const { c } = useCfg()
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
  const phrase = locked ? c.texts.resetLockedPhrase : c.texts.resetPhrase
  return (
    <>
      <section className="card">
        <h2>Import entries and judges</h2>
        <p className="muted small">Paste or upload JSON: {'{ "entries": [{id, teamName, appName, university, category, appUrl, deckUrl, videoUrl}], "judges": [{id, name, title, affiliation}] }'}. Categories: {c.categories.map((x) => x.id).join(', ')}. Links must be https.</p>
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
        <button className="secondary danger" onClick={() => { if (window.prompt(fmt('Type {phrase} to erase all scores and stage progress', { phrase })) === phrase) void act(() => api.reset(phrase)) }}>Reset all data…</button>
      </section>
    </>
  )
}

function AuditTab({ api, stages }: { api: Round1Api; stages: StageStatus[] }) {
  const [log, setLog] = useState<AuditEntry[] | null>(null)
  const [stage, setStage] = useState('')
  useEffect(() => { void api.audit().then(setLog).catch(() => setLog([])) }, [api])
  const shown = (log ?? []).filter((a) => !stage || a.detail.stage === stage)
  return (
    <section className="card">
      <h2>Audit log</h2>
      {stages.length > 1 && (
        <label>Stage <select value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">All</option>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
      )}
      {!log ? <p className="muted">Loading…</p> : shown.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <ul className="audit">{[...shown].reverse().map((a, i) => <li key={i}><time>{a.at.slice(0, 19).replace('T', ' ')}</time> <strong>{a.actor}</strong> {a.action} <span className="muted small">{JSON.stringify(a.detail)}</span></li>)}</ul>
      )}
    </section>
  )
}

/** Per-team feedback from every judge, in ranking order. Read-only; it never enters a score. */
function TeamFeedbackList({ state, results }: { state: AdminState; results: Results }) {
  const { c, t } = useCfg()
  const judge = (id: string) => state.judges.find((j) => j.id === id)?.name ?? id
  const order = [...results.ranked, ...results.incomplete].map((r) => r.entryId)
  const rows = order.map((id) => ({
    entry: state.entries.find((e) => e.id === id),
    items: state.sheets.filter((s) => s.entryId === id && (s.feedback ?? '').trim()),
  })).filter((r) => r.entry && r.items.length > 0)
  if (!c.teamFeedback.enabled && rows.length === 0) return null
  return (
    <section className="card" aria-label={t('teamFeedbackResults')}>
      <h2>{t('teamFeedbackResults')}</h2>
      {rows.length === 0 ? <p className="muted">{t('teamFeedbackNone')}</p> : rows.map(({ entry, items }) => (
        <div key={entry!.id} className="fb-team">
          <strong>{entry!.appName}</strong> <span className="muted small">{entry!.teamName}</span>
          <ul className="fb-list">
            {items.map((s) => (
              <li key={s.judgeId}><span className="muted small">{judge(s.judgeId)}{s.status === 'draft' ? ' (draft)' : ''}</span><p>{s.feedback}</p></li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** Screening rank from a note ("final rank N"), else undefined. */
export const noteRank = (note: string): number | undefined => {
  const m = /final rank (\d+)/i.exec(note)
  return m ? Number(m[1]) : undefined
}

/** Operator-only screening list: every entry that has a note, by screening rank, scored or not. Judges never receive it; it changes no score, order or cut. */
export function ScreeningNotes({ state, topOnly = false }: { state: AdminState; topOnly?: boolean }) {
  const notes = state.notes ?? {}
  const { c } = useCfg()
  const cat = (id: string) => c.categories.find((x) => x.id === id)?.name ?? id
  const rows = state.entries.map((e, i) => ({ e, i, rank: noteRank(notes[e.id] ?? '') })).filter((r) => notes[r.e.id])
    .sort((x, y) => (x.rank ?? 1e9) - (y.rank ?? 1e9) || x.i - y.i)
  if (rows.length === 0) return null
  const cutN = c.stages[0]?.cutN ?? 10
  const shown = topOnly ? rows.filter((r) => r.rank !== undefined && r.rank <= cutN) : rows
  return (
    <section className="card" aria-label="Top 20 screening list">
      <h2>Top {shown.length} (screening order)</h2>
      <p className="muted small">Operator only, temporary. Judges cannot see this and it does not change any score, order or the Top {c.stages[0]?.cutN ?? 10} cut.</p>
      <div className="table-scroll"><table className="r1-table"><thead><tr><th>#</th><th>Team</th><th>Campus</th><th>Category</th></tr></thead>
        <tbody>{shown.map(({ e, rank }) => (
          <tr key={e.id}><td>{rank ?? '-'}</td><td><strong>{e.appName}</strong> <span className="muted small">{e.teamName}</span><p className="muted small" style={{ margin: '.25rem 0 0' }}>{notes[e.id]}</p></td><td>{e.university}</td><td>{cat(e.category)}</td></tr>
        ))}</tbody></table></div>
    </section>
  )
}

/** App feedback from all judges: filter by category, download as CSV. */
function AppFeedbackTab({ api, act }: { api: Round1Api; act: Act }) {
  const { c, t } = useCfg()
  const [rows, setRows] = useState<AppFeedback[] | null>(null)
  const [cat, setCat] = useState('')
  useEffect(() => { void api.listFeedback().then(setRows).catch(() => setRows([])) }, [api])
  const catName = (id: string) => c.appFeedback.categories.find((x) => x.id === id)?.name ?? id
  const shown = (rows ?? []).filter((r) => !cat || r.category === cat)
  return (
    <section className="card">
      <h2>{t('appFeedbackOperatorTitle')}</h2>
      <div className="row">
        <label>{t('appFeedbackCategory')} <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">{t('appFeedbackAll')}</option>
          {c.appFeedback.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select></label>
        <button className="secondary" onClick={() => void act(async () => download('round1-app-feedback.csv', await api.feedbackCsv()))}>{t('appFeedbackDownload')}</button>
      </div>
      {!rows ? <p className="muted">Loading…</p> : shown.length === 0 ? <p className="muted">{t('teamFeedbackNone')}</p> : (
        <ul className="fb-list">
          {shown.map((r) => (
            <li key={r.id}>
              <span className="muted small">{r.at.slice(0, 16).replace('T', ' ')} UTC · {r.judgeName} · {catName(r.category)} · {r.screen || '-'}</span>
              <p>{r.text}</p>
              <span className="muted small fb-device">{r.device}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
