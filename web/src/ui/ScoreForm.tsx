import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { TimerClock } from '../domain/runOrder'
import { categoryOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { finalScore, isComplete, segmentsOf, weightPct, type PartialSheet, type Segment } from '../event/rubric'
import { fmt } from '../event/texts'
import type { CriterionGuide, Level, Team } from '../event/types'
import type { ScoreRecord } from '../storage/scoreStore'
import type { Judge } from '../judges'
import { Header } from './Header'
import { JudgeBadge } from './JudgeBadge'
import { Materials } from './Materials'
import { Round1CardView } from '../finale/Round1CardView'
import { Timer } from './Timer'

const LEVELS: Level[] = [1, 2, 3, 4]


interface Props {
  team: Team
  record: ScoreRecord | undefined
  locked: boolean
  onChange: (change: { sheet?: PartialSheet; note?: string; status?: ScoreRecord['status'] }) => void
  onBack: () => void
  /** Replaces the submit bar, e.g. with the operator's correction form. */
  footer?: ReactNode
  /** Pitch timer set by the operator (this tablet's clock); omit for the judge's own timer. */
  timer?: TimerClock | null
  /** This team is on stage now. */
  onStage?: boolean
  /** Who is scoring on this tablet; shown so tablets are not swapped. */
  judge?: Judge
  /** A submitted sheet cannot change (outside the judges' deliberation). */
  submittedFrozen?: boolean
  /** The next team is already on stage; its sheet opens once this one is submitted. */
  nextUp?: string
  /** Why the sheet is locked, when it is not a closed category. */
  lockedReason?: string
}

export function ScoreForm({ team, record, locked, onChange, onBack, footer, timer, onStage, judge, submittedFrozen = false, nextUp, lockedReason }: Props) {
  const ev = useEvent()
  const t = (k: string, v?: Record<string, string | number>) => fmt(text(ev, k), v)
  const sheet = record?.sheet ?? {}
  const complete = isComplete(ev, sheet)
  const keys = ev.rubric.criteria.map((c) => c.key)
  const submitted = record?.status === 'submitted'
  const frozen = locked || (submitted && submittedFrozen)
  // Changing a submitted sheet makes it a draft again, so the judge submits it again.
  const edit = (change: { sheet?: PartialSheet; note?: string }) => onChange(submitted ? { ...change, status: 'draft' } : change)
  // A note still being typed when the sheet closes (the operator put the next team on stage)
  // gets no blur event: save it as the sheet closes.
  const typed = useRef<string | null>(null)
  const latest = useRef({ edit, note: record?.note ?? '', submitted, frozen })
  latest.current = { edit, note: record?.note ?? '', submitted, frozen }
  useEffect(() => () => {
    const { edit, note, submitted, frozen } = latest.current
    // A submitted sheet is not turned back into a draft just because it closed.
    if (typed.current !== null && typed.current !== note && !submitted && !frozen) edit({ note: typed.current })
  }, [])
  // iPad Safari keeps focus in the note when Submit is tapped, so the note rides on the submit.
  const submit = () => {
    const note = typed.current
    typed.current = null
    onChange({ status: 'submitted', ...(note !== null && note !== (record?.note ?? '') ? { note } : {}) })
  }

  return (
    <div className="screen">
      <Header>
        <button className="link" onClick={onBack}>{t('backToTeams')}</button>
        <div className="bar-title">
          <strong>{team.appName}</strong>
          <span className="sub">{onStage && <span className="on-stage">● {t('onStage')}</span>}{team.teamName} · {team.university} · {categoryOf(ev, team.category)?.name ?? team.category}</span>
        </div>
        <Timer clock={timer} />
        <div className="final" aria-live="polite">
          <span className="final-num">{complete ? finalScore(ev, sheet) : '–'}</span>
          <span className="sub small">/100</span>
        </div>
      </Header>

      {judge && <JudgeBadge judge={judge} compact />}
      {locked && <p className="banner">{lockedReason ?? t('closedBanner')}</p>}

      <Materials team={team} />
      <Round1CardView card={team.round1Card} />

      <p className="muted small rubric-hint">{t('rubricHint', { minutes: Math.round(ev.pitch.seconds / 6) / 10 })}</p>

      {segmentsOf(ev).map((seg, i) => (
        <Section key={`${seg.title}-${i}`} title={seg.title} subtitle={seg.time}
          criteria={seg.criteria} sheet={sheet} disabled={frozen} onPick={(k, l) => edit({ sheet: { [k]: l } })} />
      ))}

      {ev.rubric.noteMaxLen > 0 && <label className="note">
        <span>{t('noteLabel')}</span>
        <input
          type="text"
          defaultValue={record?.note ?? ''}
          disabled={frozen}
          maxLength={ev.rubric.noteMaxLen}
          onChange={(e) => { typed.current = e.target.value }}
          onBlur={(e) => {
            typed.current = null
            if (e.target.value !== (record?.note ?? '')) edit({ note: e.target.value })
          }}
        />
      </label>}

      <footer className="actions">
        {nextUp && !submitted && !footer && (
          <p className="banner next-up" role="alert">
            <strong>{t('nextUpBanner', { team: nextUp })}</strong> {t('nextUpHint')}
          </p>
        )}
        {footer ?? (submitted ? (
          <p className="muted submitted-note">
            {locked ? t('submittedDone') : submittedFrozen ? t('submittedLocked') : t('submittedEditable')}
          </p>
        ) : (
          <button className="primary" disabled={!complete || locked} onClick={submit}>
            {complete ? t('submitScore') : t('scoreAll', { n: keys.length, done: keys.filter((k) => sheet[k] !== undefined).length })}
          </button>
        ))}
      </footer>
    </div>
  )
}

function Section(props: {
  title: string
  subtitle: string
  criteria: Segment['criteria']
  sheet: PartialSheet
  disabled: boolean
  onPick: (key: string, level: Level) => void
}) {
  return (
    <section className="card">
      <h2>
        {props.title} {props.subtitle && <span className="muted small">{props.subtitle}</span>}
      </h2>
      {props.criteria.map((c) => (
        <CriterionRow key={c.key} c={c} value={props.sheet[c.key]} disabled={props.disabled} onPick={props.onPick} />
      ))}
    </section>
  )
}

/** One criterion: every level shows its descriptor, so the rubric is always in front of the judge. */
function CriterionRow({ c, value, disabled, onPick }: {
  c: Segment['criteria'][number]
  value: Level | undefined
  disabled: boolean
  onPick: (key: string, level: Level) => void
}) {
  const ev = useEvent()
  const [open, setOpen] = useState(false)
  const panelId = `guide-${c.key}`
  return (
    <div className="crit">
      <div className="crit-head">
        <span><b>{c.code}</b> {c.name} {ev.rubric.showWeights && <span className="muted small">{weightPct(ev, c).toFixed(1)}%</span>}</span>
        <span className="crit-question">{c.question}</span>
      </div>
      {c.stageGuide && (
        <>
          <button type="button" className="guide-btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
            {open ? 'Hide guide' : 'Guide'}
          </button>
          {open && <GuidePanel id={panelId} guide={c.stageGuide} />}
        </>
      )}
      <div className="levels" role="radiogroup" aria-label={c.name}>
        {LEVELS.map((l) => (
          <button
            key={l}
            role="radio"
            aria-checked={value === l}
            className={value === l ? 'level on' : 'level'}
            disabled={disabled}
            onClick={() => onPick(c.key, l)}
          >
            <span className="level-num">{l} <span className="level-name">{ev.rubric.levelNames[l - 1]}</span></span>
            <span className="level-desc">{c.levels[String(l) as '1']}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Plain text with "- " bullet lines (same format as the Round 1 guide). */
function GuideText({ body }: { body: string }) {
  const lines = body.split('\n').filter(Boolean)
  const bullets = lines.filter((l) => l.startsWith('- '))
  const plain = lines.filter((l) => !l.startsWith('- '))
  return (
    <>
      {plain.map((l, i) => <p key={i}>{l}</p>)}
      {bullets.length > 0 && <ul>{bullets.map((l, i) => <li key={i}>{l.slice(2)}</li>)}</ul>}
    </>
  )
}

/** The guide of one criterion: what it asks, what to look for, how to decide between levels, one tip. */
function GuidePanel({ id, guide }: { id: string; guide: CriterionGuide }) {
  const parts: [string, string][] = [
    ['What it asks', guide.asks], ['What to look for on stage', guide.look], ['How to decide between levels', guide.decide], ['Tip', guide.tip],
  ]
  return (
    <div id={id} className="guide-panel">
      {parts.filter(([, b]) => b).map(([h, b]) => <section key={h}><h3>{h}</h3><GuideText body={b} /></section>)}
    </div>
  )
}
