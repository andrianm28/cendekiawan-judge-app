// Test and E2E helper ONLY: produces a Round 1 stage-2 results CSV with the real Round 1 exporter
// (web/src/round1/domain/exportCsv.ts), from the Round 1 demo entries. Nothing in the app imports this module.

import { DEMO_ENTRIES, DEMO_JUDGES } from '../round1/demo'
import { DEFAULT_CONFIG } from '../round1/domain/defaults'
import { round1Csv } from '../round1/domain/exportCsv'
import { computeResults } from '../round1/domain/results'
import type { Assignments, R1Sheet, StoredSheet } from '../round1/domain/types'

/** Every entry judged by three judges; levels vary by entry and judge (the ranking may hold ties). */
export function round1Top10Csv(top = 10): string {
  const rubric = { criteria: DEFAULT_CONFIG.rubric.criteria }
  const assignments: Assignments = {}
  const sheets: StoredSheet[] = []
  DEMO_ENTRIES.forEach((e, i) => {
    const judges = [0, 1, 2].map((k) => DEMO_JUDGES[(i + k) % DEMO_JUDGES.length].id)
    assignments[e.id] = judges
    judges.forEach((judgeId, k) => {
      const sheet: R1Sheet = Object.fromEntries(rubric.criteria.map((c, n) => [c.key, 1 + ((i * 7 + n * 3 + k) % 4)])) as R1Sheet
      sheets.push({ stageId: 'stage2', judgeId, entryId: e.id, sheet, note: '', status: 'submitted', version: 1, updatedAt: '2026-12-10T00:00:00Z' })
    })
  })
  const results = computeResults(rubric, DEMO_ENTRIES, assignments, sheets, top)
  return round1Csv(DEFAULT_CONFIG.csv, rubric, DEMO_ENTRIES, DEMO_JUDGES, assignments, sheets, results)
}
