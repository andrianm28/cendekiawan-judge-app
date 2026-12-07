// Round 1 CSV: one row per entry with rank, final, per-judge finals and per-criterion averages.

import { CRITERIA, finalScore, isComplete } from '../../domain/scoring'
import { countedSheets } from './results'
import type { Assignments, Entry, Judge, Results, StoredSheet } from './types'

const cell = (v: string | number | null): string => {
  // A text cell starting with = + - @ (or a tab/CR) would run as a formula in Excel or Sheets.
  const s = v === null ? '' : typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function round1Csv(entries: Entry[], judges: Judge[], assignments: Assignments, sheets: StoredSheet[], results: Results): string {
  const rowOf = new Map([...results.ranked, ...results.incomplete].map((r) => [r.entryId, r]))
  const header = ['Rank', 'Entry', 'Team', 'App', 'University', 'Category', 'Final', 'Judges done', 'Judges total',
    ...judges.map((j) => `Final ${j.name}`), ...CRITERIA.map((c) => `Avg ${c.toUpperCase()}`)]
  const body = [...entries]
    .sort((a, b) => (rowOf.get(a.id)?.rank ?? Infinity) - (rowOf.get(b.id)?.rank ?? Infinity) || a.id.localeCompare(b.id))
    .map((e) => {
      const r = rowOf.get(e.id)
      const assigned = assignments[e.id] ?? []
      const counted = countedSheets(e.id, assigned, sheets)
      const perJudge = judges.map((j) => {
        const s = sheets.find((x) => x.entryId === e.id && x.judgeId === j.id && x.status === 'submitted')
        return s && isComplete(s.sheet) && assigned.includes(j.id) ? finalScore(s.sheet) : null
      })
      const avgs = CRITERIA.map((c) => (counted.length ? (counted.reduce((a, s) => a + s[c], 0) / counted.length).toFixed(2) : null))
      return [r?.rank ?? null, e.id, e.teamName, e.appName, e.university, e.category, r?.final ?? null,
        r?.judgesDone ?? 0, r?.judgesTotal ?? 0, ...perJudge, ...avgs]
    })
  return [header, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
