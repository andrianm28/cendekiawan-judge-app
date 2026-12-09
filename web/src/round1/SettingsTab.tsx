// Operator "Settings" tab: typed forms for the whole Round 1 configuration, a rubric editor with a live
// weight preview, JSON export/import with inline validation errors, and reset to defaults.
import { fmtDeadlineZones, toMyt } from './logic'
import { effectiveDeadline, judgeZone } from './domain/config'
import { useMemo, useState } from 'react'
import { download } from '../ui/download'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { validateConfig, type ConfigError } from './domain/config'
import { CSV_HEADER_KEYS, DEFAULT_TEXTS, defaultConfig, type Round1Config, type TextKey } from './domain/defaults'
import { GUIDE_LANGS } from './domain/guide'
import { criterionGuide, GUIDE_SOURCES, type CriterionGuide, type GuideSource } from './domain/criterionGuide'
import { totalPoints, weightPercent } from './domain/rubric'
import { ApiError, type StoredConfig } from './types'

type Seg = string | number
type Act = <T>(fn: () => Promise<T>) => Promise<T | undefined>

const pathOf = (segs: Seg[]) => segs.reduce<string>((a, s) => (typeof s === 'number' ? `${a}[${s}]` : a ? `${a}.${s}` : s), '')

function setIn<T>(obj: T, segs: Seg[], value: unknown): T {
  const next = structuredClone(obj) as Record<Seg, unknown>
  let cur = next
  segs.slice(0, -1).forEach((s) => { cur = cur[s] as Record<Seg, unknown> })
  cur[segs[segs.length - 1]] = value
  return next as T
}

/** ISO date-time <-> the datetime-local input, in UTC so nobody's time zone changes the stored value. */
const toLocal = (iso: string) => (iso ? new Date(iso).toISOString().slice(0, 16) : '')
const fromLocal = (v: string) => (v ? `${v}:00Z` : '')

const fixSources = (c: Round1Config): Round1Config => ({ ...c, stages: c.stages.map((s, i) => ({ ...s, source: i === 0 ? 'all' : 'shortlist-of-previous' })) })

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const j = i + d
  if (j < 0 || j >= list.length) return list
  const out = [...list]
  ;[out[i], out[j]] = [out[j], out[i]]
  return out
}

export function SettingsTab({ api, act, onConfig, judges = [] }: { api: Round1Api; act: Act; onConfig: (c: StoredConfig) => void; judges?: { id: string; name: string }[] }) {
  const { c: saved } = useCfg()
  const [draft, setDraft] = useState<Round1Config>(() => structuredClone(saved))
  const [serverErrors, setServerErrors] = useState<ConfigError[]>([])
  const [force, setForce] = useState(false)
  const [msg, setMsg] = useState('')
  const [importText, setImportText] = useState('')
  const [importErrors, setImportErrors] = useState<ConfigError[]>([])

  const errors = useMemo(() => validateConfig(draft).errors, [draft])
  const all = [...errors, ...serverErrors]
  const errAt = (segs: Seg[]) => all.find((e) => e.path === pathOf(segs))?.message
  const set = (segs: Seg[], v: unknown) => { setDraft((d) => setIn(d, segs, v)); setServerErrors([]); setMsg('') }
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)

  const input = (label: string, segs: Seg[], value: string | number, opts: { type?: 'text' | 'number'; wide?: boolean } = {}) => (
    <label className={opts.wide ? 'set-field wide' : 'set-field'}>
      <span>{label}</span>
      <input type={opts.type ?? 'text'} value={value} aria-invalid={!!errAt(segs)}
        onChange={(e) => set(segs, opts.type === 'number' ? (e.target.value === '' ? 0 : Number(e.target.value)) : e.target.value)} />
      {errAt(segs) && <small className="field-error" role="alert">{errAt(segs)}</small>}
    </label>
  )
  const area = (label: string, segs: Seg[], value: string, onText?: (v: string) => void) => (
    <label className="set-field wide">
      <span>{label}</span>
      <textarea rows={2} value={value} aria-invalid={!!errAt(segs)} onChange={(e) => (onText ? onText(e.target.value) : set(segs, e.target.value))} />
      {errAt(segs) && <small className="field-error" role="alert">{errAt(segs)}</small>}
    </label>
  )
  const date = (label: string, key: 'deadlineAt' | 'announceAt' | 'judgeDeadlineAt') => (
    <label className="set-field">
      <span>{label} (UTC)</span>
      <input type="datetime-local" value={toLocal(draft[key])} onChange={(e) => set([key], fromLocal(e.target.value))} />
      {toMyt(draft[key]) && <small>{toMyt(draft[key])}</small>}
      {errAt([key]) && <small className="field-error" role="alert">{errAt([key])}</small>}
    </label>
  )

  const save = async () => {
    setMsg('')
    try {
      const r = await api.saveConfig(draft, force)
      onConfig(r)
      setDraft(structuredClone(r.config))
      setForce(false)
      setMsg(`Saved as version ${r.version}.`)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'bad_config') setServerErrors((e.current as ConfigError[]) ?? [])
      else if (e instanceof ApiError && e.code === 'has_scores') setMsg(`Not saved: ${e.message.replace(/ Send force: true to continue\.?$/, '')} Tick "Force" and save again (audited).`)
      else setMsg(e instanceof Error ? e.message : String(e))
    }
  }

  const crit = draft.rubric.criteria
  const setGuide = (i: number, patch: Partial<CriterionGuide>) => set(['rubric', 'criteria', i, 'guide'], { ...criterionGuide(crit[i]), ...patch })
  const P = totalPoints(draft.rubric)
  const addCrit = () => {
    let n = crit.length + 1
    while (crit.some((x) => x.key === `c${n}`)) n++
    set(['rubric', 'criteria'], [...crit, { key: `c${n}`, name: `Criterion ${n}`, segment: crit[crit.length - 1]?.segment ?? 'Segment', question: 'Question?', points: 10, levels: { '1': 'Level 1', '2': 'Level 2', '3': 'Level 3', '4': 'Level 4' } }])
  }

  const runImport = () => {
    let raw: unknown
    try { raw = JSON.parse(importText) } catch { setImportErrors([{ path: '', message: 'That is not valid JSON.' }]); return }
    const r = validateConfig(raw)
    setImportErrors(r.errors)
    if (r.config) { setDraft(r.config); setServerErrors([]); setMsg('Imported into the form. Review it and press Save.') }
  }

  return (
    <>
      <section className="card r1-sticky">
        <div className="row">
          <button className="primary compact" disabled={!dirty || errors.length > 0} onClick={() => void act(save)}>Save settings</button>
          <button className="secondary" disabled={!dirty} onClick={() => { setDraft(structuredClone(saved)); setServerErrors([]); setMsg('') }}>Discard changes</button>
          <label className="r1-force"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Force (change rubric points or stages although sheets are submitted)</label>
        </div>
        {msg && <p className="banner" role="status">{msg}</p>}
        {all.length > 0 && (
          <ul className="field-errors" role="alert">{all.map((e, i) => <li key={i}><code>{e.path || 'config'}</code> {e.message}</li>)}</ul>
        )}
        <p className="muted small">Rubric points, k and stages cannot change after sheets are submitted unless forced. Wording, labels, dates and limits can always change.</p>
      </section>

      <section className="card">
        <h2>Judge time zone and deadline</h2>
        <p className="muted small">Optional, per judge. Zone: an IANA name such as America/Los_Angeles (empty = the event zone). Deadline (UTC): empty = the judge scoring deadline above. Scoring results and the cut do not change.</p>
        <div className="set-grid">
          {input('Event time zone (IANA)', ['eventTimezone'], draft.eventTimezone)}
          {judges.map((j) => {
            const cur = draft.judgeSettings[j.id] ?? { timezone: '', deadlineAt: '' }
            const put = (patch: Partial<typeof cur>) => set(['judgeSettings', j.id], { ...cur, ...patch })
            const eff = effectiveDeadline(draft, j.id)
            const z = eff && !Number.isNaN(Date.parse(eff)) && !errAt(['judgeSettings', j.id, 'timezone']) && !errAt(['eventTimezone']) ? fmtDeadlineZones(eff, draft.eventTimezone, judgeZone(draft, j.id)) : null
            return (
              <div key={j.id} className="set-field wide" data-judge-time={j.id}>
                <span>{j.name} ({j.id})</span>
                <input aria-label={`Time zone of ${j.name}`} placeholder={draft.eventTimezone} value={cur.timezone} aria-invalid={!!errAt(['judgeSettings', j.id, 'timezone'])} onChange={(e) => put({ timezone: e.target.value })} />
                {errAt(['judgeSettings', j.id, 'timezone']) && <small className="field-error" role="alert">{errAt(['judgeSettings', j.id, 'timezone'])}</small>}
                <input aria-label={`Own deadline of ${j.name} (UTC)`} type="datetime-local" value={toLocal(cur.deadlineAt)} onChange={(e) => put({ deadlineAt: fromLocal(e.target.value) })} />
                {z && <small>Effective: {z.event} · {z.local}</small>}
              </div>
            )
          })}
          {judges.length === 0 && <small>The judge list loads with the Overview.</small>}
        </div>
      </section>

      <section className="card">
        <h2>Event</h2>
        <div className="set-grid">
          {input('Event name', ['eventName'], draft.eventName, { wide: true })}
          {input('Round title', ['roundTitle'], draft.roundTitle)}
          {input('Subtitle', ['subtitle'], draft.subtitle, { wide: true })}
          {date('Submission deadline', 'deadlineAt')}
          {date('Judge scoring deadline', 'judgeDeadlineAt')}
          {date('Results announced', 'announceAt')}
          <label className="toggle wide"><input type="checkbox" checked={draft.lockAtDeadline} onChange={(e) => set(['lockAtDeadline'], e.target.checked)} /> Lock at deadline: refuse scores after the judge deadline (off: you lock by hand and may extend it)</label>
        </div>
      </section>

      <section className="card">
        <h2>Categories</h2>
        {draft.categories.map((cat, i) => (
          <div className="set-row" key={i}>
            {input('Id', ['categories', i, 'id'], cat.id)}
            {input('Name', ['categories', i, 'name'], cat.name)}
            <button className="secondary" disabled={draft.categories.length < 2} onClick={() => set(['categories'], draft.categories.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['categories'], [...draft.categories, { id: `cat${draft.categories.length + 1}`, name: 'New category' }])}>Add category</button>
      </section>

      <section className="card">
        <h2>Conflict of interest</h2>
        <label className="toggle"><input type="checkbox" checked={draft.conflictRule.enabled} onChange={(e) => set(['conflictRule', 'enabled'], e.target.checked)} /> Never assign a judge to an entry where the fields below match</label>
        <div className="set-grid">
          <label className="set-field"><span>Entry field</span>
            <select value={draft.conflictRule.entryField} onChange={(e) => set(['conflictRule', 'entryField'], e.target.value)}>
              {['university', 'teamName', 'appName', 'category'].map((f) => <option key={f}>{f}</option>)}
            </select></label>
          <label className="set-field"><span>Judge field</span>
            <select value={draft.conflictRule.judgeField} onChange={(e) => set(['conflictRule', 'judgeField'], e.target.value)}>
              {['affiliation', 'title', 'name'].map((f) => <option key={f}>{f}</option>)}
            </select></label>
        </div>
      </section>

      <section className="card">
        <h2>Stages</h2>
        <p className="muted small">The first stage scores every imported entry. Each later stage scores the shortlist (the cut) of the stage before it.</p>
        {draft.stages.map((s, i) => (
          <div className="set-row" key={i}>
            {input('Id', ['stages', i, 'id'], s.id)}
            {input('Name', ['stages', i, 'name'], s.name)}
            {input('Cut (Top N)', ['stages', i, 'cutN'], s.cutN, { type: 'number' })}
            {input('Judges per entry (k)', ['stages', i, 'kPerEntry'], s.kPerEntry, { type: 'number' })}
            <span className="muted small">{i === 0 ? 'all entries' : 'shortlist of previous'}</span>
            <button className="secondary" aria-label="Move up" disabled={i === 0} onClick={() => setDraft(fixSources({ ...draft, stages: move(draft.stages, i, -1) }))}>↑</button>
            <button className="secondary" aria-label="Move down" disabled={i === draft.stages.length - 1} onClick={() => setDraft(fixSources({ ...draft, stages: move(draft.stages, i, 1) }))}>↓</button>
            <button className="secondary" disabled={draft.stages.length < 2} onClick={() => setDraft(fixSources({ ...draft, stages: draft.stages.filter((_, j) => j !== i) }))}>Remove</button>
          </div>
        ))}
        <button className="secondary" disabled={draft.stages.length >= 5}
          onClick={() => setDraft(fixSources({ ...draft, stages: [...draft.stages, { id: `stage${draft.stages.length + 1}`, name: `Stage ${draft.stages.length + 1}`, cutN: Math.max(1, Math.min(10, draft.stages[draft.stages.length - 1].cutN)), kPerEntry: draft.stages[draft.stages.length - 1].kPerEntry, source: 'shortlist-of-previous' }] }))}>Add stage</button>
      </section>

      <section className="card">
        <h2>Rubric</h2>
        <div className="set-grid">
          {draft.rubric.levelNames.map((n, i) => input(`Level ${i + 1} name`, ['rubric', 'levelNames', i], n))}
          {input('Note length (0 = no note)', ['rubric', 'noteMaxLen'], draft.rubric.noteMaxLen, { type: 'number' })}
        </div>
        <label className="toggle"><input type="checkbox" checked={draft.rubric.showWeights} onChange={(e) => set(['rubric', 'showWeights'], e.target.checked)} /> Show each criterion's weight (%) to judges</label>
        <p className="r1-preview" aria-live="polite">
          {crit.length} criteria, {P} points in total. Final score = 100 × Σ(points × level) ÷ (4 × {P}), a whole number out of 100. Weights:{' '}
          {crit.map((x) => `${x.name} ${weightPercent(draft.rubric, x)}%`).join(' · ')}
        </p>
        {crit.map((x, i) => (
          <fieldset className="set-crit" key={i}>
            <legend>{i + 1}. {x.name}</legend>
            <div className="set-grid">
              {input('Key', ['rubric', 'criteria', i, 'key'], x.key)}
              {input('Name', ['rubric', 'criteria', i, 'name'], x.name)}
              {input('Segment (heading)', ['rubric', 'criteria', i, 'segment'], x.segment)}
              {input('Points', ['rubric', 'criteria', i, 'points'], x.points, { type: 'number' })}
              {area('Question', ['rubric', 'criteria', i, 'question'], x.question)}
              {(['1', '2', '3', '4'] as const).map((l) => area(`Level ${l} (${draft.rubric.levelNames[Number(l) - 1]})`, ['rubric', 'criteria', i, 'levels', l], x.levels[l]))}
              <p className="muted small wide">Scoring guide popup (never shows weights). Levels 1 to 4 above are shown in it too.</p>
              {area('Guide: what it asks', ['rubric', 'criteria', i, 'guide', 'asks'], criterionGuide(x).asks, (v) => setGuide(i, { asks: v }))}
              {area('Guide: how to assess (one step per line; start a line with "- " for a bullet)', ['rubric', 'criteria', i, 'guide', 'how'], criterionGuide(x).how, (v) => setGuide(i, { how: v }))}
              {area('Guide: evidence needed for a 4', ['rubric', 'criteria', i, 'guide', 'evidence4'], criterionGuide(x).evidence4, (v) => setGuide(i, { evidence4: v }))}
              {area('Guide: how to decide (tip)', ['rubric', 'criteria', i, 'guide', 'tip'], criterionGuide(x).tip, (v) => setGuide(i, { tip: v }))}
              <fieldset className="set-field wide"><legend>Guide: sources to open (buttons in the popup)</legend>
                {GUIDE_SOURCES.map((src) => (
                  <label key={src} className="toggle"><input type="checkbox" checked={criterionGuide(x).sources.includes(src)}
                    onChange={(e) => setGuide(i, { sources: GUIDE_SOURCES.filter((o) => (o === src ? e.target.checked : criterionGuide(x).sources.includes(o))) as GuideSource[] })} /> {src === 'deck' ? 'Deck (PDF)' : src === 'video' ? 'Demo video' : 'App'}</label>
                ))}
              </fieldset>
            </div>
            <div className="row">
              <button className="secondary" aria-label="Move criterion up" disabled={i === 0} onClick={() => set(['rubric', 'criteria'], move(crit, i, -1))}>↑</button>
              <button className="secondary" aria-label="Move criterion down" disabled={i === crit.length - 1} onClick={() => set(['rubric', 'criteria'], move(crit, i, 1))}>↓</button>
              <button className="secondary" disabled={crit.length < 2} onClick={() => set(['rubric', 'criteria'], crit.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </fieldset>
        ))}
        <button className="secondary" onClick={addCrit}>Add criterion</button>
      </section>

      <section className="card">
        <h2>Operator sign-in</h2>
        <p className="muted small">Google sign-in for the operator area. The button shows only when a client id is set (here, or in the server setting GOOGLE_CLIENT_ID). Only verified accounts of the allowed domain get in. Judges always use their PIN.</p>
        <div className="set-grid">
          {input('Google client id', ['sso', 'clientId'], draft.sso.clientId)}
          {input('Allowed email domain', ['sso', 'allowedDomain'], draft.sso.allowedDomain)}
          <label className="toggle wide"><input type="checkbox" checked={draft.sso.operatorPinEnabled} onChange={(e) => set(['sso', 'operatorPinEnabled'], e.target.checked)} /> Operator PIN login (fallback; judge PINs are not affected)</label>
        </div>
      </section>

      <section className="card">
        <h2>Limits and timing</h2>
        <div className="set-grid">
          {input('Max entries', ['limits', 'maxEntries'], draft.limits.maxEntries, { type: 'number' })}
          {input('Max judges', ['limits', 'maxJudges'], draft.limits.maxJudges, { type: 'number' })}
          {input('Max text length (names)', ['limits', 'maxText'], draft.limits.maxText, { type: 'number' })}
          {input('Max link length', ['limits', 'maxUrl'], draft.limits.maxUrl, { type: 'number' })}
          {input('Judge PIN length', ['limits', 'pinLength'], draft.limits.pinLength, { type: 'number' })}
          {input('Session days', ['limits', 'sessionDays'], draft.limits.sessionDays, { type: 'number' })}
          {input('Wrong PINs before lockout (per device/IP)', ['limits', 'loginMaxFailures'], draft.limits.loginMaxFailures, { type: 'number' })}
          {input('Wrong PINs before lockout (everyone)', ['limits', 'loginGlobalMaxFailures'], draft.limits.loginGlobalMaxFailures ?? 500, { type: 'number' })}
          {input('Lockout window (minutes)', ['limits', 'loginWindowMinutes'], draft.limits.loginWindowMinutes, { type: 'number' })}
          {input('Judge sync every (ms)', ['timing', 'syncMs'], draft.timing.syncMs, { type: 'number' })}
          {input('Operator refresh every (ms)', ['timing', 'pollMs'], draft.timing.pollMs, { type: 'number' })}
          {input('Request timeout (ms)', ['timing', 'requestTimeoutMs'], draft.timing.requestTimeoutMs, { type: 'number' })}
          {input('Session check every (ms)', ['timing', 'tokenCheckMs'], draft.timing.tokenCheckMs, { type: 'number' })}
        </div>
      </section>

      <section className="card">
        <h2>Feedback from judges</h2>
        <p className="muted small">Team feedback: an optional text box under the criteria on each sheet. It is saved with the sheet and never changes a score. App feedback: the "Send feedback" button, for bugs and suggestions about this app.</p>
        <div className="set-grid">
          <label className="toggle wide"><input type="checkbox" checked={draft.teamFeedback.enabled} onChange={(e) => set(['teamFeedback', 'enabled'], e.target.checked)} /> Team feedback box on the scoring sheet</label>
          <label className="toggle wide"><input type="checkbox" checked={draft.teamFeedback.required} onChange={(e) => set(['teamFeedback', 'required'], e.target.checked)} /> Team feedback is required to submit a sheet</label>
          {input('Team feedback label', ['teamFeedback', 'label'], draft.teamFeedback.label)}
          {input('Team feedback max length', ['teamFeedback', 'maxLen'], draft.teamFeedback.maxLen, { type: 'number' })}
          {area('Team feedback placeholder', ['teamFeedback', 'placeholder'], draft.teamFeedback.placeholder)}
          <label className="toggle wide"><input type="checkbox" checked={draft.quickFacts.enabled} onChange={(e) => set(['quickFacts', 'enabled'], e.target.checked)} /> "Quick facts" card on the team page (neutral facts from the import)</label>
          {input('Quick facts title', ['quickFacts', 'title'], draft.quickFacts.title)}
          {input('Quick facts: most facts per team', ['quickFacts', 'maxItems'], draft.quickFacts.maxItems, { type: 'number' })}
          {input('Quick facts: max length of a label or value', ['quickFacts', 'maxLen'], draft.quickFacts.maxLen, { type: 'number' })}
          <label className="toggle wide"><input type="checkbox" checked={draft.appFeedback.enabled} onChange={(e) => set(['appFeedback', 'enabled'], e.target.checked)} /> "Send feedback" button for judges</label>
          {input('Button label', ['appFeedback', 'buttonLabel'], draft.appFeedback.buttonLabel)}
          {input('Form title', ['appFeedback', 'title'], draft.appFeedback.title)}
          {input('Max length', ['appFeedback', 'maxLen'], draft.appFeedback.maxLen, { type: 'number' })}
          {area('Placeholder', ['appFeedback', 'placeholder'], draft.appFeedback.placeholder)}
          {area('Thank-you text', ['appFeedback', 'thanks'], draft.appFeedback.thanks)}
        </div>
        {draft.appFeedback.categories.map((x, i) => (
          <div className="set-row" key={i}>
            {input('Category id', ['appFeedback', 'categories', i, 'id'], x.id)}
            {input('Category name', ['appFeedback', 'categories', i, 'name'], x.name)}
            <button className="secondary" disabled={draft.appFeedback.categories.length < 2} onClick={() => set(['appFeedback', 'categories'], draft.appFeedback.categories.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button className="secondary" disabled={draft.appFeedback.categories.length >= 12}
          onClick={() => set(['appFeedback', 'categories'], [...draft.appFeedback.categories, { id: `cat${draft.appFeedback.categories.length + 1}`, name: 'New category' }])}>Add category</button>
      </section>

      <section className="card">
        <h2>CSV</h2>
        <div className="set-grid">
          {input('File name', ['csv', 'filename'], draft.csv.filename)}
          {CSV_HEADER_KEYS.map((k) => input(`Header: ${k}`, ['csv', 'headers', k], draft.csv.headers[k]))}
        </div>
        <p className="muted small">{'{name}'} in the judge header is the judge's name; {'{key}'} and {'{name}'} in the criterion header are the criterion's.</p>
      </section>

      <section className="card">
        <h2>Judge home and viewer</h2>
        <div className="set-grid">
          <label className="toggle wide"><input type="checkbox" checked={draft.viewer.enabled} onChange={(e) => set(['viewer', 'enabled'], e.target.checked)} /> Show the deck and video inside the app (off: judges get only the open-in-new-tab links)</label>
          <label>Team order on the judge list
            <select value={draft.home.judgeOrder} onChange={(e) => set(['home', 'judgeOrder'], e.target.value)}>
              <option value="shuffle">Different stable order for each judge</option>
              <option value="alpha">A to Z by team name</option>
            </select></label>
          <label className="toggle wide"><input type="checkbox" checked={draft.home.showStatus} onChange={(e) => set(['home', 'showStatus'], e.target.checked)} /> Show the scoring status on the judge home</label>
          <label className="toggle wide"><input type="checkbox" checked={draft.home.showGuide} onChange={(e) => set(['home', 'showGuide'], e.target.checked)} /> Show the usage guide on the judge home</label>
          {input('Guide video link (https; mp4, YouTube, Drive or Vimeo; empty hides the card)', ['home', 'guideVideoUrl'], draft.home.guideVideoUrl, { wide: true })}
          {input('Guide video button text (empty: default)', ['home', 'guideVideoTitle'], draft.home.guideVideoTitle, { wide: true })}
        </div>
        {GUIDE_LANGS.map((lang) => (
          <fieldset key={lang} className="set-guide">
            <legend>Guide{lang === 'en' ? '' : ` (${lang})`}</legend>
            {draft.guide[lang].map((sec, i) => (
              <div key={i} className="set-grid">
                {input('Title', ['guide', lang, i, 'title'], sec.title, { wide: true })}
                <label className="set-field wide">
                  <span>Text (one paragraph per line; start a line with "- " for a bullet)</span>
                  <textarea rows={5} value={sec.body} aria-invalid={!!errAt(['guide', lang, i, 'body'])} onChange={(e) => set(['guide', lang, i, 'body'], e.target.value)} />
                  {errAt(['guide', lang, i, 'body']) && <small className="field-error" role="alert">{errAt(['guide', lang, i, 'body'])}</small>}
                </label>
                <div className="row">
                  <button className="secondary" disabled={i === 0} onClick={() => set(['guide', lang], move(draft.guide[lang], i, -1))}>Up</button>
                  <button className="secondary" disabled={i === draft.guide[lang].length - 1} onClick={() => set(['guide', lang], move(draft.guide[lang], i, 1))}>Down</button>
                  <button className="secondary danger" onClick={() => set(['guide', lang], draft.guide[lang].filter((_, j) => j !== i))}>Remove</button>
                </div>
              </div>
            ))}
            <button className="secondary" onClick={() => set(['guide', lang], [...draft.guide[lang], { title: 'New section', body: 'Text' }])}>Add section</button>
          </fieldset>
        ))}
      </section>

      <section className="card">
        <h2>Guided tour</h2>
        <label className="toggle wide"><input type="checkbox" checked={draft.tour.enabled} onChange={(e) => set(['tour', 'enabled'], e.target.checked)} /> Offer the guided tour (the ? button and the home card)</label>
        <p className="muted small">Highlight: the part of the screen to point at (pin, guide, status, countdown, queue, viewer, app, criteria, submit, sync, help), or empty. Body: one paragraph per line; start a line with "- " for a bullet.</p>
        {draft.tour.steps.map((st, i) => (
          <div key={i} className="set-grid">
            {input(`Step ${i + 1} title`, ['tour', 'steps', i, 'title'], st.title)}
            {input('Highlight', ['tour', 'steps', i, 'target'], st.target)}
            {area('Body', ['tour', 'steps', i, 'body'], st.body)}
            <div className="row">
              <button className="secondary" disabled={i === 0} onClick={() => set(['tour', 'steps'], move(draft.tour.steps, i, -1))}>Up</button>
              <button className="secondary" disabled={i === draft.tour.steps.length - 1} onClick={() => set(['tour', 'steps'], move(draft.tour.steps, i, 1))}>Down</button>
              <button className="secondary danger" disabled={draft.tour.steps.length < 2} onClick={() => set(['tour', 'steps'], draft.tour.steps.filter((_, j) => j !== i))}>Remove</button>
            </div>
          </div>
        ))}
        <button className="secondary" onClick={() => set(['tour', 'steps'], [...draft.tour.steps, { title: 'New step', body: 'Text', target: '' }])}>Add step</button>
      </section>

      <section className="card">
        <h2>Texts</h2>
        <p className="muted small">Everything judges and the login screen read. {'{placeholders}'} are filled in by the app.</p>
        <div className="set-grid">
          {(Object.keys(DEFAULT_TEXTS) as TextKey[]).map((k) => area(k, ['texts', k], draft.texts[k]))}
        </div>
      </section>

      <section className="card">
        <h2>Export, import, reset</h2>
        <div className="row">
          <button className="secondary" onClick={() => download('round1-config.json', JSON.stringify(draft, null, 2))}>Export JSON</button>
          <button className="secondary danger" onClick={() => { if (window.confirm('Load the default configuration into the form? Nothing is saved until you press Save.')) { setDraft(defaultConfig()); setServerErrors([]); setMsg('Defaults loaded. Press Save to apply them.') } }}>Reset to defaults</button>
        </div>
        <input type="file" accept="application/json,.json" onChange={(e) => void e.target.files?.[0]?.text().then(setImportText)} />
        <textarea className="r1-json" rows={6} value={importText} onChange={(e) => setImportText(e.target.value)} aria-label="Configuration JSON" />
        <button className="secondary" disabled={!importText.trim()} onClick={runImport}>Import into form</button>
        {importErrors.length > 0 && <ul className="field-errors" role="alert">{importErrors.map((e, i) => <li key={i}><code>{e.path || 'config'}</code> {e.message}</li>)}</ul>}
      </section>
    </>
  )
}
