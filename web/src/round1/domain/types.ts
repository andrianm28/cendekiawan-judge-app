// Round 1 (async judging) data types. Shared with the API (api/src/round1) and the web app.
// Matches the contract in round1-contract.md; do not change a field without updating both sides.

import type { PartialSheet } from '../../domain/scoring'

export const R1_CATEGORIES = ['education', 'health', 'environment', 'finance', 'govtech'] as const
export type R1Category = (typeof R1_CATEGORIES)[number]

export interface Entry {
  id: string
  teamName: string
  appName: string
  university: string
  category: R1Category
  appUrl: string
  deckUrl: string
  videoUrl: string
}

export interface Judge {
  id: string
  name: string
  title: string
  /** University or organisation; entry.university === judge.affiliation is a conflict of interest. */
  affiliation: string
}

/** entryId -> judgeIds */
export type Assignments = Record<string, string[]>

export type SheetStatus = 'draft' | 'submitted'

/** What a judge saves for one entry. */
export interface Sheet {
  sheet: PartialSheet
  note: string
  status: SheetStatus
  /** Must increase with every save (stale -> 409 with the current sheet). */
  version: number
}

/** A sheet as stored: one per (judgeId, entryId). */
export interface StoredSheet extends Sheet {
  judgeId: string
  entryId: string
  updatedAt: string
  epoch?: string | null
}

export interface ResultRow {
  /** Competition ranking: equal averages share a rank (1, 1, 3). Null for incomplete entries. */
  rank: number | null
  entryId: string
  /** sumScaled / judgesDone: 37 x the unrounded average final. Null with no submitted sheet. */
  avgScaled: number | null
  /** Average final 25-100, rounded half-up once. Null with no submitted sheet. */
  final: number | null
  judgesDone: number
  judgesTotal: number
  /** Exact integer sum of the submitted sheets' finalScaled; ranking compares sums by cross-multiplying. */
  sumScaled: number
}

export interface Results {
  ranked: ResultRow[]
  incomplete: ResultRow[]
  cutLine: {
    n: number
    /** Entries sharing the average at the cut line when that tie straddles it; empty when the cut is clean. */
    tiedAcrossCut: string[]
  }
}

export interface AssignmentProblem {
  entryId?: string
  judgeId?: string
  code: 'not_enough_judges' | 'unbalanced' | 'conflict' | 'below_k'
  message: string
}

export interface AssignmentPlan {
  assignments: Assignments
  problems: AssignmentProblem[]
}

export const DEFAULT_K = 3
export const DEFAULT_TOP_N = 10
