// Round 1 CSV for one stage: one row per entry with rank, final, per-judge finals and per-criterion averages.
// Header labels and the file name come from the configuration (csv.headers).

import type { Round1Config } from './defaults'
import { countedSheets } from './results'
import { finalOf, isCompleteSheet, type Rubric } from './rubric'
import { fmt } from './text'
import type { AppFeedback, Assignments, Entry, Judge, Results, StoredSheet } from './types'

export const cell = (v: string | number | null): string => {
  // A text cell starting with = + - @ (or a tab/CR) would run as a formula in Excel or Sheets.
  const s = v === null ? '' : typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// shortcut: fixed English header (operator-only column); make it a csv.headers entry if it must change.
export const SCREENING_NOTE_HEADER = 'Screening note'

export function round1Csv(
  csv: Round1Config['csv'], rubric: Rubric, entries: Entry[], judges: Judge[], assignments: Assignments, sheets: StoredSheet[], results: Results, teamFeedback = false, notes?: Record<string, string>,
): string {
  const h = csv.headers
  const rowOf = new Map([...results.ranked, ...results.incomplete].map((r) => [r.entryId, r]))
  const header = [h.rank, h.entry, h.team, h.app, h.university, h.category, h.final, h.judgesDone, h.judgesTotal,
    ...judges.map((j) => fmt(h.judgeFinal, { name: j.name })),
    ...rubric.criteria.map((c) => fmt(h.criterionAvg, { key: c.key.toUpperCase(), name: c.name })),
    ...(teamFeedback ? [h.teamFeedback] : []),
    ...(notes ? [SCREENING_NOTE_HEADER] : [])]
  const body = [...entries]
    .sort((a, b) => (rowOf.get(a.id)?.rank ?? Infinity) - (rowOf.get(b.id)?.rank ?? Infinity) || a.id.localeCompare(b.id))
    .map((e) => {
      const r = rowOf.get(e.id)
      const assigned = assignments[e.id] ?? []
      const counted = countedSheets(rubric, e.id, assigned, sheets)
      const perJudge = judges.map((j) => {
        const s = sheets.find((x) => x.entryId === e.id && x.judgeId === j.id && x.status === 'submitted')
        return s && isCompleteSheet(rubric, s.sheet) && assigned.includes(j.id) ? finalOf(rubric, s.sheet) : null
      })
      const avgs = rubric.criteria.map((c) => (counted.length ? (counted.reduce((a, s) => a + s[c.key], 0) / counted.length).toFixed(2) : null))
      return [r?.rank ?? null, e.id, e.teamName, e.appName, e.university, e.category, r?.final ?? null,
        r?.judgesDone ?? 0, r?.judgesTotal ?? 0, ...perJudge, ...avgs,
        // shortcut: one joined column ('Judge: text', one per line), not one column per judge; split it if the operator needs a column each.
        ...(teamFeedback ? [judges.flatMap((j) => {
          const s = sheets.find((x) => x.entryId === e.id && x.judgeId === j.id && x.status === 'submitted')
          return s && assigned.includes(j.id) && s.feedback?.trim() ? [`${j.name}: ${s.feedback.trim()}`] : []
        }).join('\n')] : []),
        ...(notes ? [notes[e.id] ?? ''] : [])]
    })
  return [header, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

// shortcut: fixed English column names (an operator-only file); make them csv.headers entries if they ever need to change.
/** App feedback from judges, newest first, one row each. */
export function feedbackCsv(rows: AppFeedback[], categories: { id: string; name: string }[]): string {
  const cat = (id: string) => categories.find((c) => c.id === id)?.name ?? id
  const header = ['Time (UTC)', 'Judge', 'Category', 'Screen', 'Feedback', 'Device']
  const body = rows.map((r) => [r.at, r.judgeName, cat(r.category), r.screen, r.text, r.device])
  return [header, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
