// Round 1 (async judging) data types. Shared with the API (api/src/round1) and the web app.
// Matches the contract in round1-contract.md; do not change a field without updating both sides.

export type Level = 1 | 2 | 3 | 4
/** A complete sheet: every configured criterion has a level. Keys are the configured criterion keys. */
export type R1Sheet = Record<string, Level>
/** A sheet being filled in. */
export type R1PartialSheet = Partial<Record<string, Level>>

/** A category id from the configuration. */
export type R1Category = string

export interface Entry {
  id: string
  teamName: string
  appName: string
  university: string
  category: R1Category
  appUrl: string
  deckUrl: string
  videoUrl: string
  /** Optional neutral, checkable facts shown to judges as a small card (deck pages, video length, ...). Never scores or opinions. */
  facts?: Fact[]
}

export interface Fact { label: string; value: string }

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
  sheet: R1PartialSheet
  note: string
  /** Optional free-text feedback about the team. Never part of the score. Absent on sheets saved before it existed. */
  feedback?: string
  status: SheetStatus
  /** Must increase with every save (stale -> 409 with the current sheet). */
  version: number
}

/** A sheet as stored: one per (judgeId, entryId). */
export interface StoredSheet extends Sheet {
  stageId: string
  judgeId: string
  entryId: string
  updatedAt: string
  epoch?: string | null
}

export interface ResultRow {
  /** Competition ranking: equal averages share a rank (1, 1, 3). Null for incomplete entries. */
  rank: number | null
  entryId: string
  /** sumScaled / judgesDone: the unrounded average of sum(points x level). Null with no submitted sheet. */
  avgScaled: number | null
  /** Average final 0-100, rounded half-up once. Null with no submitted sheet. */
  final: number | null
  judgesDone: number
  judgesTotal: number
  /** Exact integer sum of the submitted sheets' scaled values; ranking compares sums by cross-multiplying. */
  sumScaled: number
}

export interface Results {
  ranked: ResultRow[]
  incomplete: ResultRow[]
  cutLine: {
    n: number
    /** Entries sharing the average at the cut line when that tie straddles it; empty when the cut is clean. */
    tiedAcrossCut: string[]
    /** Places left in the cut for the tied entries (n minus the entries ranked strictly above them); 0 when the cut is clean. */
    slots: number
    /** The operator's pick among the tied entries, when it is complete and still valid; null otherwise. */
    resolved: string[] | null
  }
  /**
   * Entry ids that leave this stage: the ranked entries inside the cut, with the operator's pick at a tie.
   * Null while a tie across the cut line is unresolved.
   */
  shortlist: string[] | null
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


/** Feedback from a judge about the judging app itself. Stored apart from the sheets. */
export interface AppFeedback {
  /** Made on the device (uuid), so a retry after a lost answer does not store it twice. */
  id: string
  judgeId: string
  judgeName: string
  at: string
  category: string
  /** Where the judge was, e.g. 'Team list' or 'Team E01'. */
  screen: string
  text: string
  /** User agent and viewport, attached by the app. */
  device: string
}
