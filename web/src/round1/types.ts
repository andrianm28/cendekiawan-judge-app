// Round 1 types for the web client. The data contract (entries, judges, sheets, results, assignment)
// is defined once in ./domain/types.ts, shared with the API; this file adds only what the client needs.
import type { PublicConfig, StoredConfig } from './domain/config'
import type { Round1Config } from './domain/defaults'
import type { Status } from './domain/status'
import type { AppFeedback, Entry, Judge, Results, ResultRow, Sheet, StoredSheet, AssignmentPlan, R1Category } from './domain/types'

export type { Status, AppFeedback, Entry, Results, R1Category, PublicConfig, StoredConfig, Round1Config }

/** One stage as the server reports it (GET /r1/stages). */
export interface StageStatus { id: string; name: string; open: boolean; locked: boolean; cutN: number; kPerEntry: number }
export type R1Judge = Judge
export type SheetBody = Sheet
export type SheetRecord = StoredSheet
/** Ranked and incomplete rows share one shape (incomplete ones carry null rank/avgScaled/final). */
export type RankedRow = ResultRow
export type AssignResult = AssignmentPlan & { k?: number; dryRun?: boolean }

export type Role = 'judge' | 'admin'
export interface LoginResult {
  token: string
  role: Role
  judge?: R1Judge
}

export interface JudgeState {
  stageId: string
  stages: StageStatus[]
  configVersion: number
  judge: R1Judge
  entries: Entry[]
  sheets: SheetRecord[]
  locked: boolean
  /** This judge is marked absent: the server refuses their writes. */
  absent?: boolean
  epoch: string | null
  serverTime: string
}

export interface AdminState {
  stageId: string
  stages: StageStatus[]
  configVersion: number
  judges: R1Judge[]
  entries: Entry[]
  assignments: Record<string, string[]>
  sheets: SheetRecord[]
  absent: string[]
  /** Operator-only screening notes by entry id. */
  notes?: Record<string, string>
  locked: boolean
  epoch: string | null
  serverTime: string
}

/** Judges get new random PINs, returned once. */
export interface ImportResult {
  entries: number
  judges: { id: string; name: string; pin: string }[]
}
/** PUT /r1/admin/assignments/:entryId */
export interface AssignmentSaved {
  entryId: string
  judgeIds: string[]
  warnings: string[]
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
