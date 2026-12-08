import { useCfg } from './config'
import type { Level, R1PartialSheet } from './domain/types'

const LEVELS: Level[] = [1, 2, 3, 4]

/** The configured criteria x levels 1-4 with level descriptions, plus the optional one-sentence note. */
export function RubricForm({ sheet, note, feedback = '', disabled, onPick, onNote, onFeedback, onInfo }: {
  sheet: R1PartialSheet
  note: string
  /** The optional per-team feedback text; the box shows only when onFeedback is given and the setting is on. */
  feedback?: string
  disabled: boolean
  onPick: (key: string, level: Level) => void
  onNote: (note: string) => void
  onFeedback?: (text: string) => void
  /** Open the scoring guide popup of a criterion. */
  onInfo?: (key: string) => void
}) {
  const { c, t } = useCfg()
  const { criteria, levelNames, noteMaxLen } = c.rubric // weights are never shown to judges
  // Consecutive criteria with the same segment share a heading.
  const groups: { title: string; items: { c: (typeof criteria)[number]; n: number }[] }[] = []
  criteria.forEach((cr, i) => {
    const last = groups[groups.length - 1]
    if (last && last.title === cr.segment) last.items.push({ c: cr, n: i + 1 })
    else groups.push({ title: cr.segment, items: [{ c: cr, n: i + 1 }] })
  })
  return (
    <>
      <p className="muted small rubric-hint">{t('rubricHint')}</p>
      {groups.map((g, gi) => (
        <section className="card" key={`${gi}-${g.title}`} data-tour={gi === 0 ? 'criteria' : undefined}>
          <h2>{g.title}</h2>
          {g.items.map(({ c: cr, n }) => (
            <div className="crit" key={cr.key} id={`crit-${cr.key}`}>
              <div className="crit-head">
                <span><b>{n}</b> {cr.name}
                  {onInfo && <button className="info-btn" aria-label={t('criterionGuideOpen', { name: cr.name })} aria-haspopup="dialog" onClick={() => onInfo(cr.key)}>i</button>}</span>
                <span className="crit-question">{cr.question}</span>
              </div>
              <div className="levels" role="radiogroup" aria-label={cr.name}>
                {LEVELS.map((l) => (
                  <button key={l} role="radio" aria-checked={sheet[cr.key] === l} className={sheet[cr.key] === l ? 'level on' : 'level'}
                    disabled={disabled} onClick={() => onPick(cr.key, l)}>
                    <span className="level-num">{l} <span className="level-name">{levelNames[l - 1]}</span></span>
                    <span className="level-desc">{cr.levels[String(l) as '1']}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      {noteMaxLen > 0 && (
        <label className="note">
          <span>{t('noteLabel')}</span>
          <input type="text" value={note} disabled={disabled} maxLength={noteMaxLen} onChange={(e) => onNote(e.target.value)} />
        </label>
      )}
      {onFeedback && c.teamFeedback.enabled && (
        <section className="card team-feedback" data-tour="feedback">
          <label htmlFor="r1-team-feedback"><b>{c.teamFeedback.label}</b>{c.teamFeedback.required && <span aria-hidden="true"> *</span>}</label>
          <textarea id="r1-team-feedback" rows={4} value={feedback} disabled={disabled} maxLength={c.teamFeedback.maxLen}
            placeholder={c.teamFeedback.placeholder} required={c.teamFeedback.required} onChange={(e) => onFeedback(e.target.value)} />
          <span className="muted small">{t('teamFeedbackCount', { n: feedback.length, max: c.teamFeedback.maxLen })}</span>
        </section>
      )}
    </>
  )
}
