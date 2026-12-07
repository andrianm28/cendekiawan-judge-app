// Results for Round 1: average of SUBMITTED sheets per entry, exact ranking, Top-N cut.
// An entry's average is sumScaled / judgesDone, compared by cross-multiplying (integers only).
// Ties are flagged for the operator, never broken automatically (ADR 0012).

import { averagedFinal, finalScaled, isComplete, type ScoreSheet } from '../../domain/scoring'
import { DEFAULT_TOP_N, type Assignments, type Entry, type ResultRow, type Results, type StoredSheet } from './types'

/** Submitted, complete sheets of the judges assigned to this entry. */
export function countedSheets(entryId: string, judgeIds: string[], sheets: StoredSheet[]): ScoreSheet[] {
  const out: ScoreSheet[] = []
  for (const s of sheets) {
    if (s.entryId === entryId && s.status === 'submitted' && judgeIds.includes(s.judgeId) && isComplete(s.sheet)) out.push(s.sheet)
  }
  return out
}

const sum = (xs: ScoreSheet[]) => xs.reduce((a, s) => a + finalScaled(s), 0)

/** Positive when a's average is higher than b's, exactly. */
const cmp = (a: ResultRow, b: ResultRow) => a.sumScaled * b.judgesDone - b.sumScaled * a.judgesDone

export function computeResults(entries: Entry[], assignments: Assignments, sheets: StoredSheet[], n = DEFAULT_TOP_N): Results {
  const rows: ResultRow[] = entries.map((e) => {
    const judgeIds = assignments[e.id] ?? []
    const counted = countedSheets(e.id, judgeIds, sheets)
    return {
      rank: null,
      entryId: e.id,
      avgScaled: counted.length ? sum(counted) / counted.length : null,
      final: counted.length ? averagedFinal(counted) : null,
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
  return { ranked, incomplete, cutLine: { n, tiedAcrossCut: tied } }
}
