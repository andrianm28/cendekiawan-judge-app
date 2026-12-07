// Rubric math for the Grand Final, driven by the configured criteria. It reuses the Round 1 integer math
// (same formula, one implementation): Final = round-half-up(100 x sum(points x level) / (4 x sum(points))).
// With the UM preset (points 20,25,... = the old weights / 5) the results equal web/src/domain/scoring.ts
// exactly; event/parity.test.ts proves it.

import type { CriterionConfig, EventConfig, Level } from './types'
import {
  averagedFinalOf, finalOf, isCompleteSheet, roundHalfUp, scaledOf, totalPoints, weightPercent,
  type Rubric,
} from '../round1/domain/rubric'

export type Sheet = Record<string, Level>
export type PartialSheet = Partial<Record<string, Level>>
type Ev = Pick<EventConfig, 'rubric'>

export interface Segment { title: string; time: string; criteria: (CriterionConfig & { code: string })[] }

/** Consecutive criteria with the same segment share a heading; codes number the criteria 1..n in order. */
export function segmentsOf(ev: Ev): Segment[] {
  const out: Segment[] = []
  ev.rubric.criteria.forEach((c, i) => {
    const last = out[out.length - 1]
    const item = { ...c, code: String(i + 1) }
    if (last && last.title === c.segment) last.criteria.push(item)
    else out.push({ title: c.segment, time: c.segmentTime, criteria: [item] })
  })
  return out
}

export const rubricOf = (ev: Ev): Rubric => ({ criteria: ev.rubric.criteria })

export const isComplete = (ev: Ev, s: PartialSheet): s is Sheet => isCompleteSheet(rubricOf(ev), s)
export const finalScore = (ev: Ev, s: Sheet): number => finalOf(rubricOf(ev), s)
export const scaled = (ev: Ev, s: Sheet): number => scaledOf(rubricOf(ev), s)
export const averagedFinal = (ev: Ev, sheets: Sheet[]): number => averagedFinalOf(rubricOf(ev), sheets)
export const points = (ev: Ev): number => totalPoints(rubricOf(ev))
export const weightPct = (ev: Ev, c: CriterionConfig): number => weightPercent(rubricOf(ev), c)
export { roundHalfUp }

/** The sheet restricted to the configured criteria (a sheet saved under an older rubric may hold other keys). */
// Keeps the sheet's own key order, so the tablet copy and the server copy stay byte-equal.
export const currentCriteria = (ev: Ev, s: PartialSheet): PartialSheet => {
  const keys = new Set(ev.rubric.criteria.map((c) => c.key))
  return Object.fromEntries(Object.entries(s).filter(([k, v]) => keys.has(k) && v !== undefined))
}

/** Labels of the operator subtotals, in criteria order (UM preset: C1, C2). */
export const subtotalLabels = (ev: Ev): string[] => [...new Set(ev.rubric.criteria.map((c) => c.subtotal).filter(Boolean))]

/** Subtotal of the criteria labelled `label`, out of 100, 2 decimals (operator views). */
export function subtotal(ev: Ev, s: Sheet, label: string): number {
  const cs = ev.rubric.criteria.filter((c) => c.subtotal === label)
  const max = cs.reduce((a, c) => a + c.points * 4, 0)
  return max === 0 ? 0 : Math.round((cs.reduce((a, c) => a + c.points * s[c.key], 0) / max) * 10000) / 100
}
