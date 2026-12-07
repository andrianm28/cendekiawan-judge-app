// Results for one Round 1 stage: average of SUBMITTED sheets per entry, exact ranking, cut line.
// An entry's average is sumScaled / judgesDone, compared by cross-multiplying (integers only).
// Ties are flagged for the operator, never broken automatically (ADR 0012); the operator's pick among
// entries tied across the cut line decides the shortlist (ADR 0013).

import { averagedFinalOf, isCompleteSheet, scaledOf, type Rubric } from './rubric'
import type { Assignments, Entry, R1Sheet, ResultRow, Results, StoredSheet } from './types'

/** Submitted, complete sheets of the judges assigned to this entry (pass the sheets of one stage). */
export function countedSheets(rubric: Rubric, entryId: string, judgeIds: string[], sheets: StoredSheet[]): R1Sheet[] {
  const out: R1Sheet[] = []
  for (const s of sheets) {
    if (s.entryId === entryId && s.status === 'submitted' && judgeIds.includes(s.judgeId) && isCompleteSheet(rubric, s.sheet)) out.push(s.sheet)
  }
  return out
}

/** Positive when a's average is higher than b's, exactly. */
const cmp = (a: ResultRow, b: ResultRow) => a.sumScaled * b.judgesDone - b.sumScaled * a.judgesDone

/**
 * `n` is the stage's cut. `resolution` is the operator's pick among entries tied across the cut line
 * (ignored unless it names exactly the places left, all from the tie).
 */
export function computeResults(
  rubric: Rubric, entries: Entry[], assignments: Assignments, sheets: StoredSheet[], n: number, resolution: string[] = [],
): Results {
  const sum = (xs: R1Sheet[]) => xs.reduce((a, s) => a + scaledOf(rubric, s), 0)
  const rows: ResultRow[] = entries.map((e) => {
    const judgeIds = assignments[e.id] ?? []
    const counted = countedSheets(rubric, e.id, judgeIds, sheets)
    return {
      rank: null,
      entryId: e.id,
      avgScaled: counted.length ? sum(counted) / counted.length : null,
      final: counted.length ? averagedFinalOf(rubric, counted) : null,
      judgesDone: counted.length,
      judgesTotal: judgeIds.length,
      sumScaled: sum(counted),
    }
  })
  const complete = (r: ResultRow) => r.judgesTotal > 0 && r.judgesDone === r.judgesTotal
  const ranked = rows.filter(complete).sort((a, b) => cmp(b, a) || a.entryId.localeCompare(b.entryId))
  ranked.forEach((r, i) => {
    r.rank = i > 0 && cmp(ranked[i - 1], r) === 0 ? ranked[i - 1].rank : i + 1
  })
  const incomplete = rows.filter((r) => !complete(r)).sort((a, b) => a.entryId.localeCompare(b.entryId))
  const tied = n >= 1 && n < ranked.length && cmp(ranked[n - 1], ranked[n]) === 0
    ? ranked.filter((r) => cmp(r, ranked[n - 1]) === 0).map((r) => r.entryId)
    : []
  if (tied.length === 0) {
    const inside = n >= ranked.length ? ranked : ranked.slice(0, n)
    return { ranked, incomplete, cutLine: { n, tiedAcrossCut: [], slots: 0, resolved: null }, shortlist: inside.map((r) => r.entryId) }
  }
  const above = ranked.filter((r) => cmp(r, ranked[n - 1]) > 0).map((r) => r.entryId)
  const slots = n - above.length
  const ok = resolution.length === slots && new Set(resolution).size === slots && resolution.every((id) => tied.includes(id))
  return {
    ranked, incomplete,
    cutLine: { n, tiedAcrossCut: tied, slots, resolved: ok ? resolution : null },
    shortlist: ok ? [...above, ...resolution] : null,
  }
}
