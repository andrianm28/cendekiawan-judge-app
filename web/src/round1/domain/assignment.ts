// Balanced, conflict-free assignment of judges to entries (ADR 0012).
// Greedy by scarcity (entries with fewest eligible judges first, lowest-load judge first),
// then a local-search pass that moves assignments from the busiest to the idlest judge until
// loads differ by at most 1. Problems are reported, never hidden.

import type { Round1Config } from './defaults'
import type { AssignmentPlan, AssignmentProblem, Assignments, Entry, Judge } from './types'

export type ConflictRule = Round1Config['conflictRule']

/** A conflict of interest per the configured rule: the entry's field equals the judge's field (ignoring case). Always false when the rule is off. */
export const hasConflict = (e: Entry, j: Judge, rule: ConflictRule): boolean =>
  rule.enabled && String(e[rule.entryField]).trim().toLowerCase() === String(j[rule.judgeField]).trim().toLowerCase()

export interface PlanInput {
  rule: ConflictRule
  entries: Entry[]
  /** Judges who may take work (not absent). */
  judges: Judge[]
  k: number
  /** Assignments to keep as they are; entries are only topped up to k. */
  keep?: Assignments
  /** Whether a kept (entryId, judgeId) pair may be moved by balancing. Default: none. */
  movable?: (entryId: string, judgeId: string) => boolean
}

export function planAssignments({ rule, entries, judges, k, keep = {}, movable = () => false }: PlanInput): AssignmentPlan {
  const problems: AssignmentProblem[] = []
  const ids = new Set(judges.map((j) => j.id))
  const byId = new Map(judges.map((j) => [j.id, j]))
  const out: Assignments = {}
  const load = new Map(judges.map((j) => [j.id, 0]))
  // Kept pairs by judges who left the pool stay in the plan but take no load.
  for (const e of entries) {
    out[e.id] = [...(keep[e.id] ?? [])]
    for (const id of out[e.id]) if (ids.has(id)) load.set(id, load.get(id)! + 1)
  }
  const eligible = (e: Entry) => judges.filter((j) => !hasConflict(e, j, rule) && !out[e.id].includes(j.id))
  if (judges.length < k) problems.push({ code: 'not_enough_judges', message: `${judges.length} judges cannot cover k=${k}` })

  const order = [...entries].sort((a, b) => eligible(a).length - eligible(b).length || a.id.localeCompare(b.id))
  for (const e of order) {
    while (out[e.id].length < k) {
      const pick = eligible(e).sort((a, b) => load.get(a.id)! - load.get(b.id)! || a.id.localeCompare(b.id))[0]
      if (!pick) {
        problems.push({ entryId: e.id, code: 'below_k', message: `Entry ${e.id} has ${out[e.id].length} of ${k} judges: no conflict-free judge left` })
        break
      }
      out[e.id].push(pick.id)
      load.set(pick.id, load.get(pick.id)! + 1)
    }
  }

  // Balance: move one assignment from a busy judge to an idle one until loads differ by at most 1.
  for (let guard = 0; guard < entries.length * judges.length + 10; guard++) {
    const sorted = [...judges].sort((a, b) => load.get(b.id)! - load.get(a.id)! || a.id.localeCompare(b.id))
    if (sorted.length < 2 || load.get(sorted[0].id)! - load.get(sorted[sorted.length - 1].id)! <= 1) break
    let moved = false
    outer: for (const hi of sorted) {
      for (const lo of [...sorted].reverse()) {
        if (load.get(hi.id)! - load.get(lo.id)! < 2) continue
        for (const e of entries) {
          const list = out[e.id]
          if (!list.includes(hi.id) || list.includes(lo.id) || hasConflict(e, byId.get(lo.id)!, rule)) continue
          if ((keep[e.id] ?? []).includes(hi.id) && !movable(e.id, hi.id)) continue
          out[e.id] = list.map((x) => (x === hi.id ? lo.id : x))
          load.set(hi.id, load.get(hi.id)! - 1)
          load.set(lo.id, load.get(lo.id)! + 1)
          moved = true
          break outer
        }
      }
    }
    if (!moved) break
  }
  const loads = [...load.values()]
  if (loads.length && Math.max(...loads) - Math.min(...loads) > 1) {
    problems.push({ code: 'unbalanced', message: `Judge loads differ by more than 1 (${Math.min(...loads)} to ${Math.max(...loads)}); conflicts or kept sheets prevent a balance` })
  }
  return { assignments: out, problems }
}

/** The judges in `judgeIds` that conflict with the entry. */
export function conflictsIn(rule: ConflictRule, entry: Entry, judgeIds: string[], judges: Judge[]): string[] {
  return judgeIds.filter((id) => {
    const j = judges.find((x) => x.id === id)
    return j !== undefined && hasConflict(entry, j, rule)
  })
}

export const judgeLoads = (assignments: Assignments, judges: Judge[]): Record<string, number> => {
  const out = Object.fromEntries(judges.map((j) => [j.id, 0]))
  for (const list of Object.values(assignments)) for (const id of list) if (id in out) out[id]++
  return out
}
