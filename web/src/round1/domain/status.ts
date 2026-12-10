// Operator status board: one pure function turns the stage data into the numbers the Status tab shows.
// Used by the API (GET /r1/admin/status/{stage}) and by the in-memory mock, so both answer the same.
// Operator only: it carries scores, so it must never be built for a judge. It carries no PINs and no screening notes or ranks.

import { effectiveDeadline, judgeZone } from './config'
import type { Round1Config } from './defaults'
import { countedSheets } from './results'
import { finalOf } from './rubric'
import type { AppFeedback, Assignments, Entry, Judge, Results, StoredSheet } from './types'

export interface StatusJudge {
  id: string; name: string; affiliation: string; absent: boolean
  assigned: number; submitted: number; draft: number
  /** Newest save of this judge (ISO), '' when none. */
  lastActivity: string
  /** The judge's own deadline (ISO), '' when none is set. */
  deadlineAt: string
  timezone: string
}

export interface StatusTeam {
  entryId: string; appName: string; university: string; category: string
  judgesDone: number; judgesTotal: number
  /** Average final (0-100) of the submitted sheets; null with none. */
  avg: number | null
  /** Exact sum of the scaled submitted sheets, so a partial leaderboard ranks and ties like the official one. */
  sumScaled: number
  /** Highest minus lowest final among the submitted sheets; null with fewer than two. */
  spread: number | null
  /** The team sits in an exact tie across the cut line. */
  tiedAtCut: boolean
}

export interface StatusLockout { id: string; count: number; since: string; locked: boolean }

export interface Status {
  serverTime: string
  stage: { id: string; name: string; locked: boolean; cutN: number }
  announceAt: string
  /** Scores are refused after each judge's deadline (config lockAtDeadline). */
  lockAtDeadline: boolean
  eventTimezone: string
  overall: { expected: number; submitted: number; draft: number; pct: number; teams: number; teamsFull: number; teamsZero: number }
  judges: StatusJudge[]
  teams: StatusTeam[]
  /** Times only (no text), so the board can count what is new since the operator last looked. */
  feedback: { appTimes: string[]; teamTimes: string[] }
  health: {
    /** Newest sheet save of the stage (ISO), '' when none. */
    lastSheetAt: string
    lockouts: { max: number; windowMinutes: number; global: StatusLockout | null; sources: StatusLockout[] }
    /** Refused saves (locked, absent, not assigned) are not stored by the API, so there is nothing to count. */
    refusedSubmits: null
  }
}

export interface StatusInput {
  config: Round1Config
  stage: { id: string; name: string; locked: boolean; cutN: number }
  now: Date
  entries: Entry[]
  judges: Judge[]
  assignments: Assignments
  /** Sheets of this stage and the current epoch. */
  sheets: StoredSheet[]
  absent: string[]
  results: Results
  appFeedback: AppFeedback[]
  /** Wrong-PIN counters as stored: key 'global' or a hashed source. */
  failures: { key: string; count: number; since: number }[]
}

const newest = (xs: string[]) => xs.reduce((a, b) => (b > a ? b : a), '')

export function computeStatus(i: StatusInput): Status {
  const { config: c, sheets, results } = i
  const submittedOf = (s: StoredSheet) => s.status === 'submitted'
  const assignedTo = (judgeId: string) => i.entries.filter((e) => (i.assignments[e.id] ?? []).includes(judgeId)).map((e) => e.id)

  const judges: StatusJudge[] = i.judges.map((j) => {
    const mine = new Set(assignedTo(j.id))
    const own = sheets.filter((s) => s.judgeId === j.id && mine.has(s.entryId))
    return {
      id: j.id, name: j.name, affiliation: j.affiliation, absent: i.absent.includes(j.id),
      assigned: mine.size, submitted: own.filter(submittedOf).length, draft: own.filter((s) => !submittedOf(s)).length,
      lastActivity: newest(sheets.filter((s) => s.judgeId === j.id).map((s) => s.updatedAt)),
      deadlineAt: effectiveDeadline(c, j.id), timezone: judgeZone(c, j.id),
    }
  })

  const rowOf = new Map([...results.ranked, ...results.incomplete].map((r) => [r.entryId, r]))
  const tied = new Set(results.cutLine.tiedAcrossCut)
  const teams: StatusTeam[] = i.entries.map((e) => {
    const r = rowOf.get(e.id)
    const finals = countedSheets(c.rubric, e.id, i.assignments[e.id] ?? [], sheets).map((s) => finalOf(c.rubric, s))
    return {
      entryId: e.id, appName: e.appName, university: e.university, category: e.category,
      judgesDone: r?.judgesDone ?? 0, judgesTotal: r?.judgesTotal ?? 0, avg: r?.final ?? null, sumScaled: r?.sumScaled ?? 0,
      spread: finals.length > 1 ? Math.max(...finals) - Math.min(...finals) : null, tiedAtCut: tied.has(e.id),
    }
  })

  const expected = judges.reduce((a, j) => a + j.assigned, 0)
  const submitted = judges.reduce((a, j) => a + j.submitted, 0)
  const assignedTeams = teams.filter((t) => t.judgesTotal > 0)

  const now = i.now.getTime()
  const windowMs = c.limits.loginWindowMinutes * 60_000
  const lockout = (f: { key: string; count: number; since: number }, max: number): StatusLockout => ({
    id: f.key, count: f.count, since: new Date(f.since).toISOString(), locked: f.count >= max,
  })
  const live = i.failures.filter((f) => now - f.since < windowMs && f.count > 0)
  const globalMax = c.limits.loginGlobalMaxFailures ?? 500
  const g = live.find((f) => f.key === 'global')

  return {
    serverTime: i.now.toISOString(), stage: i.stage, announceAt: c.announceAt, lockAtDeadline: c.lockAtDeadline, eventTimezone: c.eventTimezone,
    overall: {
      expected, submitted, draft: judges.reduce((a, j) => a + j.draft, 0), pct: expected ? Math.round((100 * submitted) / expected) : 0,
      teams: assignedTeams.length, teamsFull: assignedTeams.filter((t) => t.judgesDone === t.judgesTotal).length, teamsZero: assignedTeams.filter((t) => t.judgesDone === 0).length,
    },
    judges, teams,
    feedback: { appTimes: i.appFeedback.map((f) => f.at), teamTimes: sheets.filter((s) => (s.feedback ?? '').trim()).map((s) => s.updatedAt) },
    health: {
      lastSheetAt: newest(sheets.map((s) => s.updatedAt)),
      lockouts: {
        max: c.limits.loginMaxFailures, windowMinutes: c.limits.loginWindowMinutes,
        global: g ? lockout(g, globalMax) : null,
        sources: live.filter((f) => f.key !== 'global').map((f) => lockout(f, c.limits.loginMaxFailures)).sort((a, b) => b.count - a.count),
      },
      refusedSubmits: null,
    },
  }
}

/** A judge's standing against their own deadline. 'done' once everything assigned is submitted; absent judges are 'absent'. */
export type JudgeStanding = 'done' | 'absent' | 'overdue' | 'behind' | 'ok'
// shortcut: fixed 24 h window for "behind"; make it a configuration limit if the committee wants another value.
export const BEHIND_WITHIN_MS = 24 * 3600_000

export function standing(j: StatusJudge, now: number): JudgeStanding {
  if (j.absent) return 'absent'
  if (j.assigned > 0 && j.submitted >= j.assigned) return 'done'
  if (!j.deadlineAt) return 'ok'
  const left = Date.parse(j.deadlineAt) - now
  return left <= 0 ? 'overdue' : left <= BEHIND_WITHIN_MS ? 'behind' : 'ok'
}
