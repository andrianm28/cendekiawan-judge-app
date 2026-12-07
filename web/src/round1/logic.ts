// Pure logic for Round 1: queue, progress, local-first merge, balanced assignment. No React, no I/O.
import { CRITERIA, finalScore, isComplete, type PartialSheet } from '../domain/scoring'
import type { AdminState, Entry, R1Category, R1Judge, SheetBody, SheetRecord } from './types'

export type QueueStatus = 'todo' | 'draft' | 'submitted'
export interface QueueItem { entry: Entry; status: QueueStatus; scored: number; final: number | null }

/** A sheet as held on the device: the server fields plus whether the server has this version. */
export interface LocalSheet extends SheetBody { synced: boolean }
export type LocalSheets = Record<string, LocalSheet>

export const statusOf = (s: LocalSheet | undefined): QueueStatus =>
  !s ? 'todo' : s.status === 'submitted' ? 'submitted' : CRITERIA.some((k) => s.sheet[k] !== undefined) || s.note ? 'draft' : 'todo'

export const scoredCount = (sheet: PartialSheet) => CRITERIA.filter((k) => sheet[k] !== undefined).length
export const finalOf = (sheet: PartialSheet) => (isComplete(sheet) ? finalScore(sheet) : null)

export function queue(entries: Entry[], sheets: LocalSheets, category?: R1Category | 'all'): QueueItem[] {
  return entries
    .filter((e) => !category || category === 'all' || e.category === category)
    .map((entry) => {
      const s = sheets[entry.id]
      return {
        entry, status: statusOf(s),
        scored: s ? CRITERIA.filter((k) => s.sheet[k] !== undefined).length : 0,
        final: s && isComplete(s.sheet) ? finalScore(s.sheet) : null,
      }
    })
}

export function progress(items: QueueItem[]): { submitted: number; total: number; percent: number } {
  const submitted = items.filter((i) => i.status === 'submitted').length
  return { submitted, total: items.length, percent: items.length ? Math.round((100 * submitted) / items.length) : 0 }
}

/** A judge's edit: bumps the version, marks it unsynced; changing a submitted sheet makes it a draft again. */
export function applyEdit(prev: LocalSheet | undefined, change: { sheet?: PartialSheet; note?: string; status?: 'draft' | 'submitted' }): LocalSheet {
  const base: LocalSheet = prev ?? { sheet: {}, note: '', status: 'draft', version: 0, synced: true }
  const status = change.status ?? (base.status === 'submitted' ? 'draft' : base.status)
  return { sheet: { ...base.sheet, ...change.sheet }, note: change.note ?? base.note, status, version: base.version + 1, synced: false }
}

const fromServer = (r: SheetRecord): LocalSheet => ({ sheet: r.sheet, note: r.note, status: r.status, version: r.version, synced: true })

/**
 * Merge the server's sheets into the device's. Rules:
 * - locked round: the server copy always wins;
 * - no local copy: take the server copy;
 * - local is synced: take the server copy when its version is newer;
 * - local has unsynced edits: keep them unless the server holds an equal or newer version
 *   (an operator correction), in which case the server wins and the id is listed in `replaced`.
 */
export function mergeServer(local: LocalSheets, server: SheetRecord[], locked: boolean): { sheets: LocalSheets; replaced: string[] } {
  const sheets: LocalSheets = { ...local }
  const replaced: string[] = []
  for (const r of server) {
    const mine = sheets[r.entryId]
    if (!mine) { sheets[r.entryId] = fromServer(r); continue }
    const take = locked ? r.version !== mine.version || !mine.synced : mine.synced ? r.version > mine.version : r.version >= mine.version
    if (!take) continue
    if (!mine.synced) replaced.push(r.entryId)
    sheets[r.entryId] = fromServer(r)
  }
  return { sheets, replaced }
}

export const waiting = (sheets: LocalSheets): string[] => Object.keys(sheets).filter((id) => !sheets[id].synced)

// ---- operator ----

export interface JudgeProgress { judge: R1Judge; absent: boolean; assigned: number; submitted: number }
export interface EntryProgress { entry: Entry; assigned: string[]; submitted: number }

export function adminProgress(s: AdminState): { judges: JudgeProgress[]; entries: EntryProgress[] } {
  const done = new Set(s.sheets.filter((x) => x.status === 'submitted').map((x) => `${x.judgeId}|${x.entryId}`))
  const judges = s.judges.map((judge) => {
    const mine = s.entries.filter((e) => (s.assignments[e.id] ?? []).includes(judge.id))
    return { judge, absent: s.absent.includes(judge.id), assigned: mine.length, submitted: mine.filter((e) => done.has(`${judge.id}|${e.id}`)).length }
  })
  const entries = s.entries.map((entry) => {
    const assigned = s.assignments[entry.id] ?? []
    return { entry, assigned, submitted: assigned.filter((j) => done.has(`${j}|${entry.id}`)).length }
  })
  return { judges, entries }
}

export const hasConflict = (e: Entry, j: R1Judge) => e.university === j.affiliation

/** Balanced, conflict-free assignment: each entry gets k judges with the lowest load (ties by judge order). */
export function autoAssign(entries: Entry[], judges: R1Judge[], k: number): { assignments: Record<string, string[]>; problems: string[] } {
  const load = new Map(judges.map((j) => [j.id, 0]))
  const assignments: Record<string, string[]> = {}
  const problems: string[] = []
  for (const e of entries) {
    const ok = judges.filter((j) => !hasConflict(e, j)).sort((a, b) => load.get(a.id)! - load.get(b.id)!)
    const pick = ok.slice(0, k)
    if (pick.length < k) problems.push(`${e.appName}: only ${pick.length} of ${k} judges are free of conflict`)
    pick.forEach((j) => load.set(j.id, load.get(j.id)! + 1))
    assignments[e.id] = pick.map((j) => j.id)
  }
  return { assignments, problems }
}
