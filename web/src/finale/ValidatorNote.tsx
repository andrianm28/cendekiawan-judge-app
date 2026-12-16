// Validator notes: a validator's label and two lines of evidence for one team (no number), and the card general judges see.
import { LABELS, LABEL_NAME, LINE_MAX, type ValidatorFacts } from './domain/types'
import { emptyNote, type LocalNote, type NoteData } from './sync'

/** What a general judge sees on the team page: the validator label and the two lines. No number. */
export function ValidatorFactsCard({ facts }: { facts?: ValidatorFacts }) {
  return (
    <section className="card fin-facts" aria-label="Validator note">
      <h2>Validator note</h2>
      {facts ? (
        <>
          <p><span className={`fin-chip ${facts.label === 'verified' ? 'submitted' : 'warn'}`}>{LABEL_NAME[facts.label]}</span></p>
          <ul>{facts.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </>
      ) : <p className="muted small">No validator note yet.</p>}
    </section>
  )
}

/** A validator's own note for a team. Saved on the device and synced like a score. */
export function NoteForm({ value, disabled, refused, onChange }: { value?: LocalNote; disabled: boolean; refused: boolean; onChange: (c: Partial<NoteData>) => void }) {
  const v = value ?? { ...emptyNote(), version: 0, synced: true }
  return (
    <section className="card">
      <h2>Validator note</h2>
      <p className="muted small">Check the team's improvement claim against the Day-1 note, the commit at lock, the Kiro spec and the five test prompts. Pick one label and write two lines of evidence. No score.</p>
      {refused && <p className="banner" role="alert">Not saved on the server. It stays on this device.</p>}
      <div className="fin-levels" role="radiogroup" aria-label="Validator label">
        {LABELS.map((l) => (
          <button key={l} role="radio" aria-checked={v.label === l} className={v.label === l ? 'fin-level on' : 'fin-level'} disabled={disabled} onClick={() => onChange({ label: v.label === l ? null : l })}>
            <b>{LABEL_NAME[l]}</b><small>{l === 'verified' ? 'No cap' : l === 'partly' ? 'B1 and B2 max 3' : 'B1 and B2 max 2'}</small></button>
        ))}
      </div>
      {[0, 1].map((i) => (
        <label key={i} className="fin-field wide">Evidence line {i + 1}
          <input type="text" maxLength={LINE_MAX} value={v.lines[i]} disabled={disabled} onChange={(e) => onChange({ lines: (i === 0 ? [e.target.value, v.lines[1]] : [v.lines[0], e.target.value]) as [string, string] })} /></label>
      ))}
      <p className="muted small">{v.synced ? '✓ Saved' : 'Saved on this device, syncing…'}</p>
    </section>
  )
}
