// Operator "Settings" for the Grand Final / Grand Finale: typed forms for the whole event configuration (event, brand,
// categories, teams with CSV/JSON and Round 1 Top 10 import, judges with PINs, pitch timer, rubric with a live weight
// preview, awards, deliberation, texts, limits, timing, CSV names), Load preset, JSON export/import with inline errors.
// Same pattern as the Round 1 Settings tab (web/src/round1/SettingsTab.tsx).
import { useEffect, useMemo, useState } from 'react'
import { structuralChange, validateConfig } from '../event/config'
import { useEventCtx } from '../event/context'
import { applyFinalists, importFinalists, type ImportResult } from '../event/finalists'
import { PRESETS } from '../event/presets'
import { points, weightPct } from '../event/rubric'
import { DEFAULT_TEXTS } from '../event/texts'
import type { ConfigError, ConfigJudge, EventConfig } from '../event/types'
import { ApiError, type Api } from '../sync/api'
import { download } from './download'
import { Header } from './Header'

type Seg = string | number
const pathOf = (segs: Seg[]) => segs.reduce<string>((a, s) => (typeof s === 'number' ? `${a}[${s}]` : a ? `${a}.${s}` : s), '')

function setIn<T>(obj: T, segs: Seg[], value: unknown): T {
  const next = structuredClone(obj) as Record<Seg, unknown>
  let cur = next
  segs.slice(0, -1).forEach((s) => { cur = cur[s] as Record<Seg, unknown> })
  cur[segs[segs.length - 1]] = value
  return next as T
}

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d
  if (j < 0 || j >= list.length) return list
  const out = [...list]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

const nextId = (prefix: string, taken: string[]) => {
  let n = taken.length + 1
  while (taken.includes(`${prefix}${n}`)) n++
  return `${prefix}${n}`
}

type Pins = { id: string; name: string; pin: string }[]

export function SettingsTab({ api, onBack }: { api: Api; onBack: () => void }) {
  const { reload } = useEventCtx()
  const [saved, setSaved] = useState<{ version: number; config: EventConfig } | null>(null)
  const [draft, setDraft] = useState<EventConfig | null>(null)
  const [serverErrors, setServerErrors] = useState<ConfigError[]>([])
  const [force, setForce] = useState(false)
  const [needsForce, setNeedsForce] = useState(false)
  const [msg, setMsg] = useState('')
  const [pins, setPins] = useState<Pins>([])
  const [preset, setPreset] = useState(PRESETS[0].id)
  const [jsonText, setJsonText] = useState('')
  const [jsonErrors, setJsonErrors] = useState<ConfigError[]>([])
  const [csvText, setCsvText] = useState('')
  const [csvTop, setCsvTop] = useState(10)
  const [csvCreate, setCsvCreate] = useState(true)
  const [csvPreview, setCsvPreview] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const c = await api.adminConfig()
    setSaved({ version: c.version, config: c.config })
    setDraft(structuredClone(c.config))
  }
  useEffect(() => { void load().catch((e) => setMsg(e instanceof Error ? e.message : String(e))) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const errors = useMemo(() => (draft ? validateConfig(draft).errors : []), [draft])
  if (!draft || !saved) return <div className="screen wide"><Header><button className="link" onClick={onBack}>‹ Board</button></Header><p className="muted">{msg || 'Loading…'}</p></div>

  const all = [...errors, ...serverErrors]
  const errAt = (segs: Seg[]) => all.find((e) => e.path === pathOf(segs))?.message
  const set = (segs: Seg[], v: unknown) => { setDraft((d) => setIn(d!, segs, v)); setServerErrors([]); setMsg('') }
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved.config)
  const structural = structuralChange(saved.config, draft)

  const input = (label: string, segs: Seg[], value: string | number, opts: { type?: 'text' | 'number'; wide?: boolean; testid?: string } = {}) => (
    <label className={opts.wide ? 'set-field wide' : 'set-field'} key={pathOf(segs)}>
      <span>{label}</span>
      <input type={opts.type ?? 'text'} value={value} aria-invalid={!!errAt(segs)} data-testid={opts.testid}
        onChange={(e) => set(segs, opts.type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value)} />
      {errAt(segs) && <small className="field-error" role="alert">{errAt(segs)}</small>}
    </label>
  )
  const area = (label: string, segs: Seg[], value: string) => (
    <label className="set-field wide" key={pathOf(segs)}>
      <span>{label}</span>
      <textarea rows={2} value={value} aria-invalid={!!errAt(segs)} onChange={(e) => set(segs, e.target.value)} />
      {errAt(segs) && <small className="field-error" role="alert">{errAt(segs)}</small>}
    </label>
  )
  const check = (label: string, segs: Seg[], value: boolean) => (
    <label className="toggle" key={pathOf(segs)}><input type="checkbox" checked={value} onChange={(e) => set(segs, e.target.checked)} /> {label}</label>
  )
  const select = (label: string, segs: Seg[], value: string, options: { value: string; label: string }[], testid?: string) => (
    <label className="set-field" key={pathOf(segs)}>
      <span>{label}</span>
      <select value={value} data-testid={testid} onChange={(e) => set(segs, e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {errAt(segs) && <small className="field-error" role="alert">{errAt(segs)}</small>}
    </label>
  )

  const afterSave = (r: { version: number; config: EventConfig; issuedPins: Pins }, text: string) => {
    setSaved({ version: r.version, config: r.config })
    setDraft(structuredClone(r.config))
    setForce(false)
    setNeedsForce(false)
    if (r.issuedPins.length) setPins(r.issuedPins)
    setMsg(text)
    reload()
  }
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'bad_config') setServerErrors((e.current as ConfigError[]) ?? [])
    if (e instanceof ApiError && e.code === 'has_scores') {
      setNeedsForce(true)
      setMsg(`Not saved: ${e.message.replace(/ Send force: true to continue\.?$/, '')} Tick "Force" and save again (audited).`)
    } else setMsg(`Not saved: ${e instanceof Error ? e.message : String(e)}`)
  }
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn() } catch (e) { fail(e) } finally { setBusy(false) }
  }
  const save = () => run(async () => afterSave(await api.putConfig(draft, force), `Saved as version ${saved.version + 1}.`))
  const loadPreset = () => {
    const p = PRESETS.find((x) => x.id === preset)!
    if (!window.confirm(`Load the preset "${p.label}"? It replaces the event, teams, rubric, awards and judges on the server.`)) return
    void run(async () => afterSave(await api.loadPreset(preset, force), `Preset "${p.label}" loaded (version ${saved.version + 1}).`))
  }

  const rotatePin = (j: ConfigJudge) => {
    const lo = 10 ** (draft.limits.pinLength - 1)
    const pin = String(lo + Math.floor(Math.random() * 9 * lo))
    if (!window.confirm(`Give ${j.name} a new PIN? Their tablet logs out within a few seconds.`)) return
    void run(async () => {
      await api.updateJudge(j.id, { pin })
      setPins([{ id: j.id, name: j.name, pin }])
      setMsg(`New PIN for ${j.name} is shown above, once.`)
    })
  }

  const previewCsv = () => setCsvPreview(importFinalists(csvText, draft, { top: csvTop, createCategories: csvCreate }))
  const applyCsv = () => {
    if (!csvPreview) return
    setDraft(applyFinalists(draft, csvPreview, { dropUnusedCategories: csvCreate && csvPreview.newCategories.length > 0 && csvPreview.teams.every((t) => !!t.category) }))
    setCsvPreview(null)
    setMsg(`${csvPreview.teams.length} teams imported into the form. Review them and press Save.`)
  }

  const runJsonImport = () => {
    let raw: unknown
    try { raw = JSON.parse(jsonText) } catch { setJsonErrors([{ path: '', message: 'That is not valid JSON.' }]); return }
    const r = validateConfig(raw)
    setJsonErrors(r.errors)
    if (r.config) { setDraft(r.config); setServerErrors([]); setMsg('Imported into the form. Review it and press Save.') }
  }

  const crit = draft.rubric.criteria
  const catOptions = [{ value: '', label: 'None' }, ...draft.categories.map((c) => ({ value: c.id, label: c.name }))]

  return (
    <div className="screen wide settings" data-testid="settings">
      <Header>
        <button className="link" onClick={onBack}>‹ Board</button>
        <div className="bar-title"><strong>Settings</strong><span className="sub">Version {saved.version} · {draft.teams.length} teams · {draft.judges.length} judges</span></div>
      </Header>

      <section className="card set-sticky">
        <div className="row">
          <button className="primary compact" data-testid="save-config" disabled={!dirty || errors.length > 0 || busy} onClick={() => void save()}>Save settings</button>
          <button className="secondary" disabled={!dirty} onClick={() => { setDraft(structuredClone(saved.config)); setServerErrors([]); setMsg('') }}>Discard changes</button>
          {(needsForce || structural.length > 0) && (
            <label className="toggle"><input type="checkbox" data-testid="force" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force (changes {structural.join(', ') || 'the structure'} although scores exist; audited)</label>
          )}
        </div>
        {msg && <p className="banner" role="status" data-testid="settings-msg">{msg}</p>}
        {pins.length > 0 && (
          <div className="banner pins" role="alert" data-testid="issued-pins">
            <strong>PINs, shown once. Copy them now and hand them out in person:</strong>
            <ul>{pins.map((p) => <li key={p.id}><code>{p.id}</code> {p.name}: <b data-testid={`pin-${p.id}`}>{p.pin}</b></li>)}</ul>
            <button className="secondary" onClick={() => setPins([])}>I have copied them</button>
          </div>
        )}
        {all.length > 0 && <ul className="field-errors" role="alert">{all.map((e, i) => <li key={i}><code>{e.path || 'config'}</code> {e.message}</li>)}</ul>}
        <p className="muted small">Wording, names, links, dates, texts, limits and timing can always change. The rubric's keys and points, the team ids and categories, the categories and the award structure cannot change after scores exist unless forced, and a judge who has scored cannot be removed unless forced.</p>
        <div className="row">
          <label className="set-field"><span>Load preset</span>
            <select data-testid="preset-select" value={preset} onChange={(e) => setPreset(e.target.value)}>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <button className="secondary danger" data-testid="load-preset" disabled={busy} onClick={loadPreset}>Load preset</button>
        </div>
      </section>

      <section className="card">
        <h2>Event</h2>
        <div className="set-grid">
          {input('Event name', ['event', 'name'], draft.event.name, { wide: true, testid: 'event-name' })}
          {input('Title (big heading)', ['event', 'title'], draft.event.title)}
          {input('Subtitle', ['event', 'subtitle'], draft.event.subtitle)}
          {input('Date range (free text)', ['event', 'dateRange'], draft.event.dateRange)}
          {input('Venue', ['event', 'venue'], draft.event.venue, { wide: true })}
          {input('Time zone label', ['event', 'timezone'], draft.event.timezone)}
        </div>
        <h3>Days and sessions</h3>
        {draft.event.days.map((d, i) => (
          <div className="set-row" key={i}>
            {input('Id', ['event', 'days', i, 'id'], d.id)}
            {input('Label', ['event', 'days', i, 'label'], d.label)}
            {input('Date (YYYY-MM-DD)', ['event', 'days', i, 'date'], d.date)}
            {input('Note (sessions, times)', ['event', 'days', i, 'note'], d.note, { wide: true })}
            <button className="secondary" onClick={() => set(['event', 'days'], draft.event.days.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['event', 'days'], [...draft.event.days, { id: nextId('day', draft.event.days.map((x) => x.id)), label: `Day ${draft.event.days.length + 1}`, date: '', note: '' }])}>Add day</button>
      </section>

      <section className="card">
        <h2>Brand images</h2>
        <div className="set-grid">
          {input('Header logo (white)', ['brand', 'logo'], draft.brand.logo)}
          {input('Logo alt text', ['brand', 'logoAlt'], draft.brand.logoAlt)}
          {input('Print logo (dark)', ['brand', 'printLogo'], draft.brand.printLogo)}
          {input('Judge brief PDF', ['brand', 'judgeBriefPdf'], draft.brand.judgeBriefPdf)}
          {input('Judge brief video', ['brand', 'judgeBriefVideo'], draft.brand.judgeBriefVideo)}
        </div>
        {draft.brand.partnerLogos.map((l, i) => (
          <div className="set-row" key={i}>
            {input(`Partner logo ${i + 1}`, ['brand', 'partnerLogos', i, 'src'], l.src)}
            {input('Alt text', ['brand', 'partnerLogos', i, 'alt'], l.alt)}
            <button className="secondary" onClick={() => set(['brand', 'partnerLogos'], draft.brand.partnerLogos.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['brand', 'partnerLogos'], [...draft.brand.partnerLogos, { src: '', alt: '' }])}>Add partner logo</button>
      </section>

      <section className="card">
        <h2>Categories (showcase blocks, in presenting order)</h2>
        {draft.categories.map((c, i) => (
          <div className="set-row" key={i}>
            {input('Id', ['categories', i, 'id'], c.id)}
            {input('Name', ['categories', i, 'name'], c.name)}
            {input('Key visual image', ['categories', i, 'image'], c.image)}
            <button className="secondary" aria-label="Move up" disabled={i === 0} onClick={() => set(['categories'], move(draft.categories, i, -1))}>↑</button>
            <button className="secondary" aria-label="Move down" disabled={i === draft.categories.length - 1} onClick={() => set(['categories'], move(draft.categories, i, 1))}>↓</button>
            <button className="secondary" disabled={draft.categories.length < 2 || draft.teams.some((t) => t.category === c.id)} title="Only a category no team uses can be removed"
              onClick={() => set(['categories'], draft.categories.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['categories'], [...draft.categories, { id: nextId('cat', draft.categories.map((x) => x.id)), name: 'New category', image: '' }])}>Add category</button>
      </section>

      <section className="card">
        <h2>Teams ({draft.teams.length})</h2>
        <div className="table-scroll">
          <table className="set-table">
            <thead><tr><th>Id</th><th>Order</th><th>Category</th><th>University / organisation</th><th>Long name</th><th>Team</th><th>App</th><th>App link</th><th>Deck</th><th>Video</th><th /></tr></thead>
            <tbody>
              {draft.teams.map((t, i) => (
                <tr key={i} data-testid={`team-row-${i}`}>
                  {(['id', 'order', 'category', 'university', 'universityFull', 'teamName', 'appName', 'appUrl', 'deckUrl', 'videoUrl'] as const).map((k) => (
                    <td key={k}>
                      {k === 'category'
                        ? <select aria-label={`Team ${i + 1} category`} value={t.category} onChange={(e) => set(['teams', i, 'category'], e.target.value)}>{draft.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                        : <input aria-label={`Team ${i + 1} ${k}`} aria-invalid={!!errAt(['teams', i, k])} type={k === 'order' ? 'number' : 'text'} value={t[k]}
                          onChange={(e) => set(['teams', i, k], k === 'order' ? Number(e.target.value) : e.target.value)} />}
                      {errAt(['teams', i, k]) && <small className="field-error">{errAt(['teams', i, k])}</small>}
                    </td>
                  ))}
                  <td><button className="secondary" onClick={() => set(['teams'], draft.teams.filter((_, j) => j !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button className="secondary" onClick={() => set(['teams'], [...draft.teams, {
          id: nextId('t', draft.teams.map((x) => x.id)), order: draft.teams.length + 1, category: draft.categories[0].id, university: 'University', universityFull: '',
          teamName: `Team ${draft.teams.length + 1}`, appName: `App ${draft.teams.length + 1}`, appUrl: '', deckUrl: '', videoUrl: '',
        }])}>Add team</button>

        <h3>Import finalists (CSV or JSON)</h3>
        <p className="muted small">Paste or upload the CSV from Round 1 (the stage CSV export: Rank, Entry, Team, App, University, Category, Final, …) or any CSV/JSON with team and app columns. Rows are sorted by Rank and cut to the Top N. The teams in the form are replaced; nothing is saved until you press Save.</p>
        <input type="file" accept=".csv,.json,text/csv,application/json" aria-label="Finalists file" onChange={(e) => void e.target.files?.[0]?.text().then((x) => { setCsvText(x); setCsvPreview(null) })} />
        <textarea className="set-json" rows={5} data-testid="import-finalists-text" aria-label="Finalists CSV or JSON" value={csvText} onChange={(e) => { setCsvText(e.target.value); setCsvPreview(null) }} />
        <div className="row">
          <label className="set-field"><span>Top N (0 = all)</span><input type="number" value={csvTop} data-testid="import-top" onChange={(e) => setCsvTop(Number(e.target.value))} /></label>
          <label className="toggle"><input type="checkbox" checked={csvCreate} onChange={(e) => setCsvCreate(e.target.checked)} /> Create categories the file names that are not configured</label>
          <button className="secondary" data-testid="import-finalists-preview" disabled={!csvText.trim()} onClick={previewCsv}>Import finalists from Round 1 Top 10 export</button>
        </div>
        {csvPreview && (
          <div className="set-preview" data-testid="import-preview">
            <p className="small">Columns: {Object.entries(csvPreview.mapped).map(([f, h]) => `${h} → ${f}`).join(' · ') || 'none matched'}</p>
            {csvPreview.newCategories.length > 0 && <p className="small">New categories: {csvPreview.newCategories.map((c) => c.name).join(', ')}</p>}
            {csvPreview.problems.length > 0 && <ul className="field-errors">{csvPreview.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            <ol className="small">{csvPreview.teams.map((t) => <li key={t.id}>{t.appName} · {t.teamName} · {t.university} · {t.category}</li>)}</ol>
            <button className="primary compact" data-testid="import-finalists-apply" disabled={csvPreview.teams.length === 0} onClick={applyCsv}>Use these {csvPreview.teams.length} teams</button>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Judges ({draft.judges.length})</h2>
        <p className="muted small">Any number of judges; every judge scores every team. A judge may own a category: they break a tie at its top. New judges get a PIN when you save (shown once). Removing a judge who has scored needs Force.</p>
        {draft.judges.map((j, i) => (
          <div className="set-row" key={i} data-testid={`judge-row-${i}`}>
            {input('Id', ['judges', i, 'id'], j.id)}
            {input('Name', ['judges', i, 'name'], j.name, { testid: `judge-name-${i}` })}
            {input('Role and organisation', ['judges', i, 'title'], j.title)}
            {select('Owns category', ['judges', i, 'category'], j.category, catOptions)}
            {check('Absent', ['judges', i, 'absent'], j.absent)}
            <button className="secondary" disabled={!saved.config.judges.some((x) => x.id === j.id)} title="Save a new judge first; the PIN is issued on save" onClick={() => rotatePin(j)}>New PIN</button>
            <button className="secondary" onClick={() => set(['judges'], draft.judges.filter((_, k) => k !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" data-testid="add-judge" onClick={() => set(['judges'], [...draft.judges, { id: nextId('j', draft.judges.map((x) => x.id)), name: `Judge ${draft.judges.length + 1}`, title: '', category: '', absent: false }])}>Add judge</button>
      </section>

      <section className="card">
        <h2>Pitch and timer</h2>
        <div className="set-grid">
          {input('Pitch length (seconds)', ['pitch', 'seconds'], draft.pitch.seconds, { type: 'number', testid: 'pitch-seconds' })}
          {input('Amber at seconds left', ['pitch', 'warnSeconds'], draft.pitch.warnSeconds, { type: 'number' })}
        </div>
        {check('The operator may pause the timer (e.g. between the deck and the video)', ['pitch', 'pausable'], draft.pitch.pausable)}
      </section>

      <section className="card">
        <h2>Rubric</h2>
        <div className="set-grid">
          {draft.rubric.levelNames.map((n, i) => input(`Level ${i + 1} name`, ['rubric', 'levelNames', i], n))}
          {input('Note length (0 = no note)', ['rubric', 'noteMaxLen'], draft.rubric.noteMaxLen, { type: 'number' })}
          <label className="set-field"><span>Tie-help criteria keys (comma separated)</span>
            <input type="text" defaultValue={draft.rubric.tieHelpKeys.join(', ')} onBlur={(e) => set(['rubric', 'tieHelpKeys'], e.target.value.split(',').map((s) => s.trim()).filter(Boolean))} />
            {all.filter((x) => x.path.startsWith('rubric.tieHelpKeys')).map((x) => <small key={x.path} className="field-error">{x.message}</small>)}
          </label>
        </div>
        {check("Show each criterion's weight (%) to judges", ['rubric', 'showWeights'], draft.rubric.showWeights)}
        <p className="set-preview" aria-live="polite">
          {crit.length} criteria, {points(draft)} points in total. Final = 100 × Σ(points × level) ÷ (4 × {points(draft)}). Weights:{' '}
          {crit.map((x) => `${x.name} ${points(draft) ? weightPct(draft, x) : 0}%`).join(' · ')}
        </p>
        {crit.map((x, i) => (
          <fieldset className="set-crit" key={i}>
            <legend>{i + 1}. {x.name}</legend>
            <div className="set-grid">
              {input('Key', ['rubric', 'criteria', i, 'key'], x.key)}
              {input('Name', ['rubric', 'criteria', i, 'name'], x.name)}
              {input('Segment (heading)', ['rubric', 'criteria', i, 'segment'], x.segment)}
              {input('Segment time', ['rubric', 'criteria', i, 'segmentTime'], x.segmentTime)}
              {input('Points', ['rubric', 'criteria', i, 'points'], x.points, { type: 'number' })}
              {input('Operator subtotal label', ['rubric', 'criteria', i, 'subtotal'], x.subtotal)}
              {area('Question', ['rubric', 'criteria', i, 'question'], x.question)}
              {(['1', '2', '3', '4'] as const).map((l) => area(`Level ${l} (${draft.rubric.levelNames[Number(l) - 1]})`, ['rubric', 'criteria', i, 'levels', l], x.levels[l]))}
            </div>
            <div className="row">
              <button className="secondary" aria-label="Move criterion up" disabled={i === 0} onClick={() => set(['rubric', 'criteria'], move(crit, i, -1))}>↑</button>
              <button className="secondary" aria-label="Move criterion down" disabled={i === crit.length - 1} onClick={() => set(['rubric', 'criteria'], move(crit, i, 1))}>↓</button>
              <button className="secondary" disabled={crit.length < 2} onClick={() => set(['rubric', 'criteria'], crit.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </fieldset>
        ))}
        <button className="secondary" onClick={() => set(['rubric', 'criteria'], [...crit, {
          key: nextId('c', crit.map((c) => c.key)), name: `Criterion ${crit.length + 1}`, segment: crit[crit.length - 1]?.segment ?? 'Segment', segmentTime: '',
          question: 'Question?', subtotal: '', points: 10, levels: { '1': 'Level 1', '2': 'Level 2', '3': 'Level 3', '4': 'Level 4' },
        }])}>Add criterion</button>
      </section>

      <section className="card">
        <h2>Awards</h2>
        <div className="set-grid">
          {select('How ranks are decided', ['awards', 'mode'], draft.awards.mode, [
            { value: 'category-winners', label: 'Category winners, ordered by score' },
            { value: 'overall-top-n', label: 'Overall Top N, whatever the category' },
          ], 'awards-mode')}
          {select('MC announcement order', ['awards', 'announce'], draft.awards.announce, [
            { value: 'last-first', label: 'Lowest rank first' },
            { value: 'first-first', label: 'Rank 1 first' },
          ])}
        </div>
        <h3>Ranked awards (rank 1 first){draft.awards.mode === 'overall-top-n' ? `: the Top ${draft.awards.ranks.length}` : ''}</h3>
        {draft.awards.ranks.map((a, i) => (
          <div className="set-row" key={i}>
            <span className="run-pos">{i + 1}</span>
            {input('Id', ['awards', 'ranks', i, 'id'], a.id)}
            {input('Name', ['awards', 'ranks', i, 'name'], a.name, { testid: `award-name-${i}` })}
            <button className="secondary" aria-label="Move up" disabled={i === 0} onClick={() => set(['awards', 'ranks'], move(draft.awards.ranks, i, -1))}>↑</button>
            <button className="secondary" aria-label="Move down" disabled={i === draft.awards.ranks.length - 1} onClick={() => set(['awards', 'ranks'], move(draft.awards.ranks, i, 1))}>↓</button>
            <button className="secondary" disabled={draft.awards.ranks.length < 2} onClick={() => set(['awards', 'ranks'], draft.awards.ranks.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['awards', 'ranks'], [...draft.awards.ranks, { id: nextId('rank', draft.awards.ranks.map((x) => x.id)), name: `Rank ${draft.awards.ranks.length + 1}` }])}>Add ranked award</button>
        <h3>Awards decided by hand (e.g. People's Choice)</h3>
        {draft.awards.manual.map((a, i) => (
          <div className="set-row" key={i}>
            {input('Id', ['awards', 'manual', i, 'id'], a.id)}
            {input('Name', ['awards', 'manual', i, 'name'], a.name)}
            <button className="secondary" onClick={() => set(['awards', 'manual'], draft.awards.manual.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['awards', 'manual'], [...draft.awards.manual, { id: nextId('manual', draft.awards.manual.map((x) => x.id)), name: 'Special award' }])}>Add award decided by hand</button>
      </section>

      <section className="card">
        <h2>Deliberation and ties</h2>
        <div className="set-grid">
          {input('Window (shown text)', ['deliberation', 'windowText'], draft.deliberation.windowText)}
          {input('Starts (HH:MM)', ['deliberation', 'startTime'], draft.deliberation.startTime)}
          {input('Ends (HH:MM)', ['deliberation', 'endTime'], draft.deliberation.endTime)}
        </div>
        {check('Tie-break rules: an exactly equal top (or cut line) is decided by the category judge or the operator', ['deliberation', 'tieBreaks'], draft.deliberation.tieBreaks)}
      </section>

      <section className="card">
        <h2>Limits, timing, CSV</h2>
        <div className="set-grid">
          {(Object.keys(draft.limits) as (keyof EventConfig['limits'])[]).map((k) => input(`limits.${k}`, ['limits', k], draft.limits[k], { type: 'number' }))}
          {(Object.keys(draft.timing) as (keyof EventConfig['timing'])[]).map((k) => input(`timing.${k} (ms)`, ['timing', k], draft.timing[k], { type: 'number' }))}
          {(Object.keys(draft.csv) as (keyof EventConfig['csv'])[]).map((k) => input(`csv.${k}`, ['csv', k], draft.csv[k]))}
        </div>
      </section>

      <section className="card">
        <h2>Texts</h2>
        <p className="muted small">Every label judges, the stage screen and the login read. {'{placeholders}'} are filled in by the app. The reset phrases are what the operator must type.</p>
        <div className="set-grid">
          {Object.keys(DEFAULT_TEXTS).map((k) => area(k, ['texts', k], draft.texts[k] ?? ''))}
        </div>
      </section>

      <section className="card">
        <h2>Export and import JSON</h2>
        <div className="row">
          <button className="secondary" onClick={() => download('event-config.json', JSON.stringify(draft, null, 2))}>Export JSON</button>
        </div>
        <input type="file" accept="application/json,.json" aria-label="Configuration file" onChange={(e) => void e.target.files?.[0]?.text().then(setJsonText)} />
        <textarea className="set-json" rows={6} value={jsonText} onChange={(e) => setJsonText(e.target.value)} aria-label="Configuration JSON" />
        <button className="secondary" disabled={!jsonText.trim()} onClick={runJsonImport}>Import into form</button>
        {jsonErrors.length > 0 && <ul className="field-errors" role="alert">{jsonErrors.map((e, i) => <li key={i}><code>{e.path || 'config'}</code> {e.message}</li>)}</ul>}
      </section>
    </div>
  )
}
