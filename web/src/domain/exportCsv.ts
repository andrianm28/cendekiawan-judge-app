// CSV exports for the archive and the event report.

import { categoryOf, groupOf } from '../event/config'
import { finalScore, isComplete, subtotal, subtotalLabels, type PartialSheet } from '../event/rubric'
import type { EventConfig, Team } from '../event/types'
import type { FinalRank } from './deliberation'

export interface ScoreRow {
  team: Team
  judgeName: string
  sheet: PartialSheet
  note: string
  status: string
  updatedAt: string
}

const cell = (v: string | number): string => {
  // A text cell starting with = + - @ (or a tab/CR) would run as a formula in Excel or Sheets.
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'

export function scoresCsv(ev: EventConfig, rows: ScoreRow[]): string {
  const header = ['Order', 'Group', 'Category', 'University', 'Team', 'App', 'Judge',
    ...ev.rubric.criteria.map((c, i) => `${i + 1} ${c.name}`), ...subtotalLabels(ev), 'Final', 'Status', 'Note', 'Updated']
  const body = [...rows]
    .sort((a, b) => a.team.order - b.team.order)
    .map((r) => {
      const cat = categoryOf(ev, r.team.category)
      const s = r.sheet
      const done = isComplete(ev, s)
      return [r.team.order, groupOf(ev, r.team.category), cat?.name ?? r.team.category, r.team.university, r.team.teamName, r.team.appName, r.judgeName,
        ...ev.rubric.criteria.map((c) => r.sheet[c.key] ?? ''),
        ...subtotalLabels(ev).map((l) => (done ? subtotal(ev, s, l) : '')), done ? finalScore(ev, s) : '',
        r.status, r.note, r.updatedAt]
    })
  return toCsv([header, ...body])
}

export function resultsCsv(ev: EventConfig, ranks: FinalRank[]): string {
  const header = ['Rank', 'Award', 'App', 'Team', 'University', 'Category', 'Final', 'Proposed rank']
  const body = ranks.map((r) => [r.rank, r.award, r.winner.team.appName, r.winner.team.teamName,
    r.winner.team.university, categoryOf(ev, r.winner.team.category)?.name ?? r.winner.team.category, r.winner.final, r.proposedRank])
  return toCsv([header, ...body])
}
