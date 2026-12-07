// In-memory Round 1 backend for development and tests, behaving like the contract:
// assigned entries only, version rule (409), lock (423), results with Top-N cut line.
// Demo PINs: judges 111111..777777, operator 99999999.
import { isComplete } from '../domain/scoring'
import type { Round1Api } from './api'
import { conflictsIn, planAssignments } from './domain/assignment'
import { round1Csv } from './domain/exportCsv'
import { computeResults } from './domain/results'
import { CATEGORIES, DEFAULT_K, RESET_LOCKED_PHRASE, RESET_PHRASE } from './domain/defaults'
import {
  ApiError, type AdminState, type AssignResult, type AuditEntry, type Entry, type ImportResult, type JudgeState, type LoginResult,
  type R1Category, type R1Judge, type SheetBody, type SheetRecord,
} from './types'

const CATS: R1Category[] = CATEGORIES.map((c) => c.id)
const UNIS = ['Universiti Malaya', 'Universiti Putra Malaysia', 'Universitas Indonesia', 'Sunway University']
const APPS = ['EduBuddy', 'MediScan', 'GreenLoop', 'PayWise', 'CivicDesk', 'LearnLens', 'ClinicQ', 'EcoTrace', 'BudgetBee', 'PermitPal', 'TutorMate', 'CareLink']

export const SEED_ENTRIES: Entry[] = APPS.map((appName, i) => ({
  id: `e${String(i + 1).padStart(2, '0')}`,
  teamName: `Team ${appName}`,
  appName,
  university: UNIS[i % UNIS.length],
  category: CATS[i % CATS.length],
  appUrl: `https://example.com/apps/${appName.toLowerCase()}`,
  deckUrl: `https://example.com/decks/${appName.toLowerCase()}.pdf`,
  videoUrl: `https://example.com/videos/${appName.toLowerCase()}`,
}))

export const SEED_JUDGES: R1Judge[] = [
  { id: 'j1', name: 'Dr. Aisha Rahman', title: 'Head of AI', affiliation: 'AWS' },
  { id: 'j2', name: 'Budi Santoso', title: 'CTO', affiliation: 'Elitery' },
  { id: 'j3', name: 'Chen Wei Ling', title: 'Solutions Architect', affiliation: 'AWS' },
  { id: 'j4', name: 'Daniel Lim', title: 'Principal Engineer', affiliation: 'Elitery' },
  { id: 'j5', name: 'Eka Putri', title: 'Founder', affiliation: 'Elitery' },
  { id: 'j6', name: 'Farah Zain', title: 'Specialist SA', affiliation: 'AWS' },
  { id: 'j7', name: 'Gita Wirawan', title: 'Mentor', affiliation: 'Elitery' },
]
const PINS: Record<string, string> = { '111111': 'j1', '222222': 'j2', '333333': 'j3', '444444': 'j4', '555555': 'j5', '666666': 'j6', '777777': 'j7' }
const ADMIN_PIN = '99999999'

interface Db {
  entries: Entry[]
  judges: R1Judge[]
  assignments: Record<string, string[]>
  k: number
  sheets: Map<string, SheetRecord>
  absent: Set<string>
  locked: boolean
  epoch: string
  audit: AuditEntry[]
  pins: Record<string, string>
}

const fresh = (): Db => ({
  entries: SEED_ENTRIES, judges: SEED_JUDGES, assignments: planAssignments({ entries: SEED_ENTRIES, judges: SEED_JUDGES, k: DEFAULT_K }).assignments, k: DEFAULT_K,
  sheets: new Map(), absent: new Set(), locked: false, epoch: String(Date.now()), audit: [], pins: { ...PINS },
})

const key = (j: string, e: string) => `${j}|${e}`
const submittedKeys = (d: Db) => new Set([...d.sheets.values()].filter((s) => s.status === 'submitted').map((s) => key(s.judgeId, s.entryId)))

const fail = (status: number, code: string, message: string, current?: unknown): never => { throw new ApiError(status, code, message, current) }

class MockApi implements Round1Api {
  private readonly db: Db
  private readonly token?: string
  constructor(db: Db, token?: string) { this.db = db; this.token = token }
  withToken(token: string) { return new MockApi(this.db, token) }

  private who(): { role: 'judge' | 'admin'; judge?: R1Judge } {
    if (this.token === 'mock:admin') return { role: 'admin' }
    const judge = this.db.judges.find((j) => `mock:${j.id}` === this.token)
    return judge ? { role: 'judge', judge } : fail(401, 'unauthorized', 'Please log in again')
  }
  private admin() { if (this.who().role !== 'admin') fail(403, 'forbidden', 'Operator only') }
  private log(actor: string, action: string, detail: Record<string, unknown>) {
    this.db.audit.push({ at: new Date().toISOString(), actor, action, detail })
  }

  async login(pin: string): Promise<LoginResult> {
    if (pin === ADMIN_PIN) return { token: 'mock:admin', role: 'admin' }
    const judge = this.db.judges.find((j) => j.id === this.db.pins[pin])
    return judge ? { token: `mock:${judge.id}`, role: 'judge', judge } : fail(401, 'bad_pin', 'Wrong PIN')
  }
  async judgeState(): Promise<JudgeState> {
    const { judge } = this.who()
    if (!judge) return fail(403, 'forbidden', 'Judges only')
    const entries = this.db.entries.filter((e) => (this.db.assignments[e.id] ?? []).includes(judge.id))
    return {
      judge, entries, locked: this.db.locked, absent: this.db.absent.has(judge.id), epoch: this.db.epoch, serverTime: new Date().toISOString(),
      sheets: [...this.db.sheets.values()].filter((s) => s.judgeId === judge.id),
    }
  }
  async adminState(): Promise<AdminState> {
    this.admin()
    const d = this.db
    return {
      judges: d.judges, entries: d.entries, assignments: d.assignments, sheets: [...d.sheets.values()],
      absent: [...d.absent], locked: d.locked, epoch: d.epoch, serverTime: new Date().toISOString(),
    }
  }
  async saveScore(entryId: string, body: SheetBody): Promise<SheetRecord> {
    const { judge } = this.who()
    if (!judge) return fail(403, 'forbidden', 'Judges only')
    if (!(this.db.assignments[entryId] ?? []).includes(judge.id)) return fail(403, 'not_assigned', 'This entry is not assigned to you')
    const cur = this.db.sheets.get(key(judge.id, entryId))
    if (this.db.locked) return fail(423, 'locked', 'Round 1 is locked. Scores can no longer change.')
    if (this.db.absent.has(judge.id)) return fail(423, 'absent', 'You are marked absent, so your scores do not count. Ask the operator.')
    if (cur && body.version <= cur.version) return fail(409, 'stale', 'A newer version exists', cur)
    if (body.status === 'submitted' && !isComplete(body.sheet)) return fail(400, 'incomplete', 'Score all 8 criteria before submitting')
    const rec: SheetRecord = { entryId, judgeId: judge.id, sheet: body.sheet, note: body.note, status: body.status, version: body.version, updatedAt: new Date().toISOString() }
    this.db.sheets.set(key(judge.id, entryId), rec)
    return rec
  }
  async results() { this.admin(); return computeResults(this.db.entries, this.db.assignments, [...this.db.sheets.values()]) }
  async importData(data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }): Promise<ImportResult> {
    this.admin()
    const d = this.db
    const submitted = submittedKeys(d).size
    if (submitted > 0 && data.force !== true) fail(409, 'has_scores', `${submitted} submitted sheets exist; importing would orphan them. Send force: true to continue.`)
    const ids = new Set<string>()
    for (const e of data.entries) {
      if (ids.has(e.id)) fail(400, 'duplicate', `Duplicate entry id ${e.id}`)
      ids.add(e.id)
      if (!CATS.includes(e.category)) fail(400, 'category', `Bad category on ${e.id}`)
      for (const u of [e.appUrl, e.deckUrl, e.videoUrl]) if (!u.startsWith('https://')) fail(400, 'link', `Links must be https (${e.id})`)
    }
    if (new Set(data.judges.map((j) => j.id)).size !== data.judges.length) fail(400, 'duplicate', 'Duplicate judge id')
    d.entries = data.entries; d.judges = data.judges; d.assignments = {}; d.k = DEFAULT_K; d.sheets = new Map(); d.absent = new Set(); d.pins = {}
    const judges = data.judges.map((j) => {
      let pin = ''
      do pin = String(100000 + Math.floor(Math.random() * 900000)); while (d.pins[pin])
      d.pins[pin] = j.id
      return { id: j.id, name: j.name, pin }
    })
    this.log('admin', 'import', { entries: data.entries.length, judges: data.judges.length })
    return { entries: data.entries.length, judges }
  }
  async assign(opts: { k?: number; dryRun?: boolean }): Promise<AssignResult> {
    this.admin()
    const d = this.db
    const k = opts.k ?? d.k
    const done = submittedKeys(d)
    const keep: Record<string, string[]> = {}
    for (const e of d.entries) keep[e.id] = (d.assignments[e.id] ?? []).filter((j) => done.has(key(j, e.id)))
    const plan = planAssignments({ entries: d.entries, judges: d.judges.filter((j) => !d.absent.has(j.id)), k, keep, movable: (e, j) => !done.has(key(j, e)) })
    if (!opts.dryRun) { d.assignments = plan.assignments; d.k = k; this.log('admin', 'assign', { k }) }
    return { ...plan, k, dryRun: opts.dryRun === true }
  }
  async setAssignment(entryId: string, judgeIds: string[]) {
    this.admin()
    const d = this.db
    const e = d.entries.find((x) => x.id === entryId) ?? fail(404, 'not_found', 'No such entry')
    for (const id of judgeIds) if (!d.judges.some((x) => x.id === id)) fail(400, 'unknown_judge', `Unknown judge: ${id}`)
    const bad = conflictsIn(e, judgeIds, d.judges)
    if (bad.length) fail(409, 'conflict', `Conflict of interest: ${bad.join(', ')} is from ${e.university}`)
    const withSheet = (d.assignments[entryId] ?? []).filter((id) => !judgeIds.includes(id) && d.sheets.get(key(id, entryId))?.status === 'submitted')
    if (withSheet.length) fail(409, 'has_sheet', `${withSheet.join(', ')} already submitted this entry; use a correction instead`)
    d.assignments = { ...d.assignments, [entryId]: judgeIds }
    this.log('admin', 'assign_entry', { entryId, judgeIds })
    return { entryId, judgeIds, warnings: judgeIds.length < d.k ? [`Entry has ${judgeIds.length} judges, below k=${d.k}`] : [] }
  }
  async setAbsent(judgeId: string, absent: boolean) {
    this.admin()
    const d = this.db
    const wasAbsent = d.absent.has(judgeId)
    if (absent) d.absent.add(judgeId); else d.absent.delete(judgeId)
    if (absent && !wasAbsent) {
      const done = submittedKeys(d)
      const keep: Record<string, string[]> = {}
      for (const e of d.entries) keep[e.id] = (d.assignments[e.id] ?? []).filter((id) => id !== judgeId || done.has(key(id, e.id)))
      const plan = planAssignments({ entries: d.entries, judges: d.judges.filter((j) => !d.absent.has(j.id)), k: d.k, keep, movable: (e, j) => !done.has(key(j, e)) })
      d.assignments = plan.assignments
    }
    this.log('admin', absent ? 'absent' : 'present', { judgeId })
    return { absent: [...d.absent], assignments: d.assignments, problems: [] }
  }
  async correctScore(judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'status'> & { reason: string }) {
    this.admin()
    if (!body.reason.trim()) fail(400, 'reason', 'A reason is required')
    const cur = this.db.sheets.get(key(judgeId, entryId))
    const rec: SheetRecord = { entryId, judgeId, sheet: body.sheet, note: body.note, status: body.status, version: (cur?.version ?? 0) + 1, updatedAt: new Date().toISOString() }
    this.db.sheets.set(key(judgeId, entryId), rec)
    this.log('admin', 'correction', { judgeId, entryId, reason: body.reason })
    return rec
  }
  async setLocked(locked: boolean) { this.admin(); this.db.locked = locked; this.log('admin', 'lock', { locked }); return { locked } }
  async exportCsv() {
    this.admin()
    const sheets = [...this.db.sheets.values()]
    return round1Csv(this.db.entries, this.db.judges, this.db.assignments, sheets, computeResults(this.db.entries, this.db.assignments, sheets))
  }
  async audit() { this.admin(); return this.db.audit }
  async reset(confirm: string) {
    this.admin()
    const phrase = this.db.locked ? RESET_LOCKED_PHRASE : RESET_PHRASE
    if (confirm !== phrase) fail(400, 'confirm_required', `Type ${phrase} to confirm`)
    Object.assign(this.db, fresh())
    return { epoch: this.db.epoch }
  }
}

export const createMockApi = (): Round1Api => new MockApi(fresh())
