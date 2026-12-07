// Round 1 rubric math, driven by the configured criteria (not by web/src/domain/scoring.ts, which the
// Grand Final keeps). All integers, so .5 rounds the same way everywhere:
//   scaled(sheet) = sum(points x level)            from P x 1 to P x 4, P = sum of points
//   final         = round-half-up(100 x scaled / (4 x P))
// An entry's final averages the unrounded scaled values of its sheets, then rounds once.

import type { CriterionConfig } from './defaults'
import type { Level, R1PartialSheet, R1Sheet } from './types'

export interface Rubric { criteria: CriterionConfig[] }

export const totalPoints = (r: Rubric): number => r.criteria.reduce((a, c) => a + c.points, 0)

/** Half-up rounding of numerator / denominator for non-negative integers. */
export const roundHalfUp = (numerator: number, denominator: number): number => Math.floor((2 * numerator + denominator) / (2 * denominator))

export const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3 || v === 4

export const isCompleteSheet = (r: Rubric, s: R1PartialSheet): s is R1Sheet => r.criteria.every((c) => isLevel(s[c.key]))

export const scoredOf = (r: Rubric, s: R1PartialSheet): number => r.criteria.filter((c) => isLevel(s[c.key])).length

/** Sum of points x level. Exact; use it for averaging and comparisons. */
export const scaledOf = (r: Rubric, s: R1Sheet): number => r.criteria.reduce((a, c) => a + c.points * s[c.key], 0)

/** Final score 0-100 for one sheet, rounded half-up. */
export const finalOf = (r: Rubric, s: R1Sheet): number => roundHalfUp(100 * scaledOf(r, s), 4 * totalPoints(r))

/** Final for an entry scored by several judges: average the unrounded values, then round once. */
export function averagedFinalOf(r: Rubric, sheets: R1Sheet[]): number {
  if (sheets.length === 0) throw new Error('averagedFinalOf needs at least one sheet')
  return roundHalfUp(100 * sheets.reduce((a, s) => a + scaledOf(r, s), 0), 4 * totalPoints(r) * sheets.length)
}

/** Criterion weight as a percentage with one decimal, e.g. 10.8. */
export const weightPercent = (r: Rubric, c: CriterionConfig): number => Math.round((1000 * c.points) / totalPoints(r)) / 10

/** The final a judge would see for a partial sheet, or null while it is incomplete. */
export const finalIfComplete = (r: Rubric, s: R1PartialSheet): number | null => (isCompleteSheet(r, s) ? finalOf(r, s) : null)

/** The sheet restricted to the rubric's criteria (a sheet saved under an older rubric may hold other keys). */
export const currentOnly = (r: Rubric, s: R1PartialSheet): R1PartialSheet =>
  Object.fromEntries(r.criteria.filter((c) => isLevel(s[c.key])).map((c) => [c.key, s[c.key]]))
