// Round 1 contract types (own copy of /home/ubuntu/.kiro/crew/scratch/e8348e45/round1-contract.md).
import type { PartialSheet } from '../domain/scoring'

export type R1Category = 'education' | 'health' | 'environment' | 'finance' | 'govtech'
export const R1_CATEGORIES: { id: R1Category; name: string }[] = [
  { id: 'education', name: 'Education' },
  { id: 'health', name: 'Health' },
  { id: 'environment', name: 'Environment' },
  { id: 'finance', name: 'Finance' },
  { id: 'govtech', name: 'GovTech' },
]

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

export interface R1Judge {
  id: string
  name: string
  title: string
  /** University or organisation; entry.university === affiliation is a conflict of interest. */
  affiliation: string
}

export type SheetStatus = 'draft' | 'submitted'

/** What a judge saves: PUT /r1/scores/:entryId. */
export interface SheetBody {
  sheet: PartialSheet
  note: string
  status: SheetStatus
  version: number
}

/** A stored sheet, one per (judgeId, entryId). */
export interface SheetRecord extends SheetBody {
  entryId: string
  judgeId: string
  updatedAt?: string
}

export type Role = 'judge' | 'admin'
export interface LoginResult {
  token: string
  role: Role
  judge?: R1Judge
}

export interface JudgeState {
  judge: R1Judge
  entries: Entry[]
  sheets: SheetRecord[]
  locked: boolean
  epoch: string | null
  serverTime: string
}

export interface AdminState {
  judges: R1Judge[]
  entries: Entry[]
  assignments: Record<string, string[]>
  sheets: SheetRecord[]
  absent: string[]
  locked: boolean
  epoch: string | null
  serverTime: string
}

export interface RankedRow {
  rank: number
  entryId: string
  avgScaled: number
  final: number
  judgesDone: number
  judgesTotal: number
}
export interface IncompleteRow {
  entryId: string
  judgesDone: number
  judgesTotal: number
}
export interface Results {
  ranked: RankedRow[]
  incomplete: IncompleteRow[]
  cutLine: { n: number; tiedAcrossCut: string[] }
}

export interface AssignResult {
  assignments: Record<string, string[]>
  problems: string[]
}
/** Judges get new random PINs, returned once. */
export interface ImportResult {
  entries: number
  judges: (R1Judge & { pin: string })[]
}
export interface AuditEntry {
  at: string
  actor: string
  action: string
  detail: Record<string, unknown>
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly current: unknown
  constructor(status: number, code: string, message: string, current?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.current = current
  }
}
