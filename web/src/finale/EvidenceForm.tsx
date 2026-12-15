// Progress Evidence: the technical judge's record for one team (baseline vs final), and the neutral facts general judges see.
import type { EvidenceFacts, EvidenceSide, JudgeFinaleConfig, Level } from './domain/types'
import { LEVELS, PROMPT_COUNT, USE_COUNT } from './domain/types'
import { emptyEvidence, type EvidenceData, type LocalEvidence } from './sync'

const num = (v: string): number | null => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Math.max(0, Math.min(1000, Math.trunc(Number(v)))))
const show = (n: number | null) => (n === null ? '–' : String(n))
const ratio = (a: number | null, b: number | null) => (a === null && b === null ? '–' : `${show(a)} / ${show(b)}`)
const avg = (xs: (Level | null)[]) => { const v = xs.filter((x): x is Level => x !== null); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : '–' }
const yn = (b: boolean | null) => (b === null ? '–' : b ? 'On' : 'Off')

/** What a general judge sees: facts only. No rating, no comment, no coached flag. */
export function EvidenceFactsCard({ facts }: { facts: EvidenceFacts }) {
  const rows: [string, (s: EvidenceSide) => string][] = [
    ['Spec items done / total', (s) => ratio(s.specDone, s.specTotal)],
    ['Must items done / total', (s) => ratio(s.mustDone, s.mustTotal)],
    ['Test prompts, average quality (1-4)', (s) => avg(s.promptRatings)],
    ['Guardrails', (s) => yn(s.guardrails)],
    ['Typical uses', (s) => s.uses.filter(Boolean).join('; ') || '–'],
  ]
  return (
    <details className="card fin-facts">
      <summary><b>Progress facts</b> <span className="muted small">(facts from the trainers, no rating)</span></summary>
      <table className="r1-table"><thead><tr><th /><th>Round 1</th><th>Finale</th></tr></thead>
        <tbody>{rows.map(([label, f]) => <tr key={label}><th scope="row">{label}</th><td>{f(facts.baseline)}</td><td>{f(facts.final)}</td></tr>)}</tbody></table>
    </details>
  )
}

function Side({ title, v, disabled, onChange }: { title: string; v: EvidenceSide; disabled: boolean; onChange: (s: EvidenceSide) => void }) {
  const set = (p: Partial<EvidenceSide>) => onChange({ ...v, ...p })
  const numField = (label: string, key: 'specDone' | 'specTotal' | 'mustDone' | 'mustTotal') => (
    <label className="fin-field">{label}
      <input inputMode="numeric" type="number" min={0} max={1000} value={v[key] ?? ''} disabled={disabled} onChange={(e) => set({ [key]: num(e.target.value) })} /></label>
  )
  return (
    <section className="card fin-side">
      <h2>{title}</h2>
      <div className="fin-grid">
        {numField('Spec items done', 'specDone')}{numField('Spec items total', 'specTotal')}
        {numField('Must items done', 'mustDone')}{numField('Must items total', 'mustTotal')}
      </div>
      <fieldset className="fin-prompts"><legend>Test prompt quality ({PROMPT_COUNT} prompts, 1-4)</legend>
        {Array.from({ length: PROMPT_COUNT }, (_, i) => (
          <label key={i} className="fin-field">P{i + 1}
            <select value={v.promptRatings[i] ?? ''} disabled={disabled} aria-label={`${title} prompt ${i + 1} quality`}
              onChange={(e) => set({ promptRatings: v.promptRatings.map((x, j) => (j === i ? (e.target.value ? (Number(e.target.value) as Level) : null) : x)) })}>
              <option value="">–</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>
        ))}
      </fieldset>
      <label className="fin-field">Guardrails
        <select value={v.guardrails === null ? '' : v.guardrails ? 'on' : 'off'} disabled={disabled} onChange={(e) => set({ guardrails: e.target.value === '' ? null : e.target.value === 'on' })}>
          <option value="">Not set</option><option value="off">Off</option><option value="on">On</option></select></label>
      {Array.from({ length: USE_COUNT }, (_, i) => (
        <label key={i} className="fin-field wide">Typical use {i + 1}
          <input type="text" maxLength={200} value={v.uses[i] ?? ''} disabled={disabled} onChange={(e) => set({ uses: v.uses.map((x, j) => (j === i ? e.target.value : x)) })} /></label>
      ))}
    </section>
  )
}

/** A technical judge's own record for a team. Saved on the device and synced like a score. */
export function EvidenceForm({ cfg, value, disabled, refused, onChange }: {
  cfg: JudgeFinaleConfig; value?: LocalEvidence; disabled: boolean; refused: boolean; onChange: (c: Partial<EvidenceData>) => void
}) {
  const v = value ?? { ...emptyEvidence(), version: 0, synced: true }
  return (
    <>
      <p className="muted small">Your own record for this team. Only the operator sees it.</p>
      {refused && <p className="banner" role="alert">Not saved on the server. It stays on this device.</p>}
      <Side title="Round 1 (baseline)" v={v.baseline} disabled={disabled} onChange={(baseline) => onChange({ baseline })} />
      <Side title="Finale (final)" v={v.final} disabled={disabled} onChange={(final) => onChange({ final })} />
      <section className="card">
        <h2>Progress since Round 1</h2>
        <div className="fin-levels" role="radiogroup" aria-label="Progress rating">
          {LEVELS.map((l) => (
            <button key={l} role="radio" aria-checked={v.rating === l} className={v.rating === l ? 'fin-level on' : 'fin-level'} disabled={disabled} onClick={() => onChange({ rating: v.rating === l ? null : l })}>
              <b>{l}</b><small>{cfg.levelNames[l - 1]}</small></button>
          ))}
        </div>
        <label className="note"><span>Short comment</span>
          <textarea rows={3} maxLength={cfg.commentMaxLen} value={v.comment} disabled={disabled} onChange={(e) => onChange({ comment: e.target.value })} /></label>
        <label className="fin-check"><input type="checkbox" checked={v.coachedClosely} disabled={disabled} onChange={(e) => onChange({ coachedClosely: e.target.checked })} /> Coached closely</label>
        <p className="muted small">{v.synced ? '✓ Saved' : 'Saved on this device, syncing…'}</p>
      </section>
    </>
  )
}
