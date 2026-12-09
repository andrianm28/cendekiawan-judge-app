// Status board as CSV: one table, a row per judge and per team, so it opens in a spreadsheet as it is.
// shortcut: fixed English column names (operator-only file); make them csv.headers entries if they must change.

import { cell } from './exportCsv'
import { standing, type Status } from './status'

export const STATUS_CSV_HEADER = ['Type', 'Name', 'Organisation', 'Done', 'Total', 'Draft', 'Last activity (UTC)', 'Deadline (UTC)', 'Standing', 'Average', 'Spread', 'Tie at cut']

export function statusCsv(s: Status, now: number): string {
  const row = (r: (string | number | null)[]) => r.map(cell).join(',')
  const judges = s.judges.map((j) => row(['Judge', j.name, j.affiliation, j.submitted, j.assigned, j.draft, j.lastActivity, j.deadlineAt, standing(j, now), null, null, null]))
  const teams = s.teams.map((t) => row(['Team', t.appName, t.university, t.judgesDone, t.judgesTotal, null, null, null, null, t.avg, t.spread, t.tiedAtCut ? 'yes' : '']))
  return [row(STATUS_CSV_HEADER), ...judges, ...teams].join('\r\n') + '\r\n'
}
