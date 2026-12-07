import { LEVEL_NAMES, SEGMENTS } from '../domain/rubric'
import type { CriterionKey, Level, PartialSheet } from '../domain/scoring'

const LEVELS: Level[] = [1, 2, 3, 4]

/** The 8 criteria x levels 1-4 with level descriptions, plus the optional one-sentence note. */
export function RubricForm({ sheet, note, disabled, onPick, onNote }: {
  sheet: PartialSheet
  note: string
  disabled: boolean
  onPick: (key: CriterionKey, level: Level) => void
  onNote: (note: string) => void
}) {
  return (
    <>
      <p className="muted small rubric-hint">
        Score from the team's deck, demo video and app. Give the highest level whose whole description is met; if only part of a level is met, give the level below. Give 1 or 4 only when you can point to what earns it.
      </p>
      {SEGMENTS.map((seg) => (
        <section className="card" key={seg.title}>
          <h2>{seg.title}</h2>
          {seg.criteria.map((c) => (
            <div className="crit" key={c.key}>
              <div className="crit-head">
                <span><b>{c.code}</b> {c.name} <span className="muted small">{c.weight}</span></span>
                <span className="crit-question">{c.question}</span>
              </div>
              <div className="levels" role="radiogroup" aria-label={c.name}>
                {LEVELS.map((l) => (
                  <button key={l} role="radio" aria-checked={sheet[c.key] === l} className={sheet[c.key] === l ? 'level on' : 'level'}
                    disabled={disabled} onClick={() => onPick(c.key, l)}>
                    <span className="level-num">{l} <span className="level-name">{LEVEL_NAMES[l]}</span></span>
                    <span className="level-desc">{c.levels[l]}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      <label className="note">
        <span>Note (optional): their main point in one sentence</span>
        <input type="text" value={note} disabled={disabled} maxLength={200} onChange={(e) => onNote(e.target.value)} />
      </label>
    </>
  )
}
