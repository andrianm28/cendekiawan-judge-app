import { categoryOf, teamOf, text } from '../event/config'
import { useEvent } from '../event/context'
import { segmentsOf, weightPct } from '../event/rubric'
import { fmt } from '../event/texts'
import type { EventConfig, Team } from '../event/types'
import type { Judge } from '../judges'
import { Header } from './Header'

/**
 * Paper backup for the day: a one-page rubric card for the judges' brief, and one
 * score sheet per judge (all teams, running order) in case the tablets fail.
 */
export function PrintSheets({ judges, order, onBack }: { judges: Judge[]; order?: string[]; onBack: () => void }) {
  const ev = useEvent()
  const teams = order ? order.map((id) => teamOf(ev, id)).filter((t): t is Team => !!t) : ev.teams
  const ALL = segmentsOf(ev).flatMap((s) => s.criteria)
  const levels = ev.rubric.levelNames.map((n, i) => `${i + 1} ${n}`).join(' · ')
  const segments = segmentsOf(ev).map((s) => s.title.toLowerCase()).join(', ')
  return (
    <div className="screen wide">
      <div className="no-print">
      <Header>
        <button className="link" onClick={onBack}>‹ Back</button>
        <div className="bar-title"><strong>Print sheets</strong><span className="sub">Rubric card + one backup score sheet per judge (A4)</span></div>
        <button className="link" onClick={() => window.print()}>Print / PDF</button>
      </Header>
      </div>

      <section className="print-page">
        <Brand ev={ev} title="Judging rubric · Pitch and demo video" />
        <p className="small">{fmt(text(ev, 'printRubricIntro'), { minutes: Math.round(ev.pitch.seconds / 6) / 10, segments, levels })}</p>
        <table>
          <thead><tr><th>Criterion</th>{([1, 2, 3, 4] as const).map((l) => <th key={l}>{l} {ev.rubric.levelNames[l - 1]}</th>)}</tr></thead>
          <tbody>
            {ALL.map((c) => (
              <tr key={c.key}>
                <td><b>{c.code}</b> {c.name}{ev.rubric.showWeights && ` (${weightPct(ev, c).toFixed(1)}%)`}<br /><span className="small">{c.question}</span></td>
                {(['1', '2', '3', '4'] as const).map((l) => <td key={l}>{c.levels[l]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <Formula ev={ev} />
      </section>

      {judges.map((judge) => (
        <section className="print-page" key={judge.id}>
          <Brand ev={ev} title={`Backup score sheet · ${judge.name}`} />
          <p className="small">
            Write one level (1–4) per criterion for each team, in the running order. The operator enters these into the app.
            {categoryOf(ev, judge.category ?? '') && <>You own <b>{categoryOf(ev, judge.category ?? '')?.name}</b>: if its top teams end equal, you choose the winner.</>}
          </p>
          <table className="backup">
            <thead>
              <tr>
                <th>#</th><th>Team</th>
                {ALL.map((c) => <th key={c.key} className="crit-col">{c.code}</th>)}
                <th>Final</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t, i) => (
                <tr key={t.id}>
                  <td>{i + 1}</td>
                  <td><b>{t.appName}</b> <span className="small">{t.university} · {categoryOf(ev, t.category)?.name ?? t.category}</span></td>
                  {ALL.map((c) => <td key={c.key} className="box" />)}
                  <td className="box" />
                </tr>
              ))}
            </tbody>
          </table>
          <Formula ev={ev} />
          <p className="small">Signature: ____________________ &nbsp; Time: ________</p>
        </section>
      ))}
    </div>
  )
}

function Brand({ ev, title }: { ev: EventConfig; title: string }) {
  return (
    <div className="print-brand">
      <div>
        <div className="small">{[ev.event.name, ev.event.venue, ev.event.dateRange].filter(Boolean).join(' · ')}</div>
        <h1>{title}</h1>
      </div>
      {ev.brand.printLogo && <img src={ev.brand.printLogo} alt={ev.brand.logoAlt} />}
    </div>
  )
}

function Formula({ ev }: { ev: EventConfig }) {
  return (
    <p className="small">
      Final = (sum of level × weight) ÷ 4 × 100, from 25 to 100,
      rounded half up (69.5 → 70). Each team's final is the average of all judges.{' '}
      {ev.awards.mode === 'category-winners'
        ? "If the top unrounded averages in a category are exactly equal, that category's judge picks the winner."
        : 'If two teams are exactly equal across the last award place, the operator records the choice.'}
    </p>
  )
}
