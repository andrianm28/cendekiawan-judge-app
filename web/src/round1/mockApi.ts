// In-memory Round 1 backend for development and tests, behaving like the contract:
// assigned entries only, version rule (409), lock (423), results with Top-N cut line.
// Demo PINs: judges 111111..555555, operator 99999999.
import { CRITERIA, FINAL_SCALE, isComplete, finalScaled, type ScoreSheet } from '../domain/scoring'
import type { Round1Api } from './api'
import { autoAssign, hasConflict } from './logic'
import {
  ApiError, type AdminState, type AssignResult, type AuditEntry, type Entry, type ImportResult, type JudgeState, type LoginResult,
  type R1Category, type R1Judge, type Results, type SheetBody, type SheetRecord,
} from './types'

const CATS: R1Category[] = ['education', 'health', 'environment', 'finance', 'govtech']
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
  { id: 'j1', name: 'Dr. Aisha Rahman', title: 'Head of AI', affiliation: 'Universiti Malaya' },
  { id: 'j2', name: 'Budi Santoso', title: 'CTO', affiliation: 'Universitas Indonesia' },
  { id: 'j3', name: 'Chen Wei Ling', title: 'Solutions Architect', affiliation: 'AWS' },
  { id: 'j4', name: 'Prof. Daniel Lim', title: 'Professor', affiliation: 'Sunway University' },
  { id: 'j5', name: 'Eka Putri', title: 'Founder', affiliation: 'Startup Hub' },
]
const PINS: Record<string, string> = { '111111': 'j1', '222222': 'j2', '333333': 'j3', '444444': 'j4', '555555': 'j5' }
const ADMIN_PIN = '99999999'

interface Db {
  entries: Entry[]
  judges: R1Judge[]
  assignments: Record<string, string[]>
  sheets: Map<string, SheetRecord>
  absent: Set<string>
  locked: boolean
  epoch: string
  audit: AuditEntry[]
  pins: Record<string, string>
}

const fresh = (): Db => ({
  entries: SEED_ENTRIES, judges: SEED_JUDGES, assignments: autoAssign(SEED_ENTRIES, SEED_JUDGES, 3).assignments,
  sheets: new Map(), absent: new Set(), locked: false, epoch: String(Date.now()), audit: [], pins: { ...PINS },
})

const key = (j: string, e: string) => `${j}|${e}`
const roundHalfUp = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d))

/** Ranking per the contract: complete entries by exact average desc, Top-N cut line, ties across it flagged. */
export function computeResults(db: Pick<Db, 'entries' | 'assignments' | 'sheets'>, topN = 10): Results {
  const rows = db.entries.map((e) => {
    const ids = db.assignments[e.id] ?? []
    const done = ids.map((j) => db.sheets.get(key(j, e.id))).filter((s): s is SheetRecord => !!s && s.status === 'submitted' && isComplete(s.sheet))
    const sum = done.reduce((a, s) => a + finalScaled(s.sheet as ScoreSheet), 0)
    return { entryId: e.id, sum, n: done.length, total: ids.length }
  })
  const complete = rows.filter((r) => r.total > 0 && r.n === r.total)
  // average = sum / n, compared by cross-multiplication so it stays exact
  complete.sort((a, b) => b.sum * a.n - a.sum * b.n || a.entryId.localeCompare(b.entryId))
  const same = (a: (typeof rows)[number], b: (typeof rows)[number]) => a.sum * b.n === b.sum * a.n
  const ranked = complete.map((r, i) => ({
    rank: i > 0 && same(complete[i - 1], r) ? 0 : i + 1, entryId: r.entryId, avgScaled: r.sum / r.n,
    final: roundHalfUp(r.sum, FINAL_SCALE * r.n), judgesDone: r.n, judgesTotal: r.total,
  }))
  ranked.forEach((r, i) => { if (r.rank === 0) r.rank = ranked[i - 1].rank })
  // a tie crosses the cut when the last entry inside Top N equals the first one outside it
  const tied = complete.length > topN && same(complete[topN - 1], complete[topN]) ? complete.filter((r) => same(r, complete[topN - 1])).map((r) => r.entryId) : []
  return {
    ranked,
    incomplete: rows.filter((r) => !(r.total > 0 && r.n === r.total)).map((r) => ({ entryId: r.entryId, judgesDone: r.n, judgesTotal: r.total })),
    cutLine: { n: topN, tiedAcrossCut: tied },
  }
}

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
    this.db.audit.unshift({ at: new Date().toISOString(), actor, action, detail })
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
      judge, entries, locked: this.db.locked, epoch: this.db.epoch, serverTime: new Date().toISOString(),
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
    if (this.db.locked) return fail(423, 'locked', 'Round 1 is locked', cur)
    if (cur && body.version <= cur.version) return fail(409, 'stale', 'A newer version exists', cur)
    if (body.status === 'submitted' && !isComplete(body.sheet)) return fail(400, 'incomplete', 'Score all 8 criteria before submitting')
    const rec: SheetRecord = { entryId, judgeId: judge.id, sheet: body.sheet, note: body.note, status: body.status, version: body.version, updatedAt: new Date().toISOString() }
    this.db.sheets.set(key(judge.id, entryId), rec)
    return rec
  }
  async results() { this.admin(); return computeResults(this.db) }
  async importData(data: { entries: Entry[]; judges: R1Judge[] }): Promise<ImportResult> {
    this.admin()
    const d = this.db
    const ids = new Set<string>()
    for (const e of data.entries) {
      if (ids.has(e.id)) fail(400, 'duplicate', `Duplicate entry id ${e.id}`)
      ids.add(e.id)
      if (!CATS.includes(e.category)) fail(400, 'category', `Bad category on ${e.id}`)
      for (const u of [e.appUrl, e.deckUrl, e.videoUrl]) if (!u.startsWith('https://')) fail(400, 'link', `Links must be https (${e.id})`)
    }
    if (new Set(data.judges.map((j) => j.id)).size !== data.judges.length) fail(400, 'duplicate', 'Duplicate judge id')
    d.entries = data.entries; d.judges = data.judges; d.assignments = {}; d.sheets = new Map(); d.absent = new Set(); d.pins = {}
    const judges = data.judges.map((j) => {
      let pin = ''
      do pin = String(100000 + Math.floor(Math.random() * 900000)); while (d.pins[pin])
      d.pins[pin] = j.id
      return { ...j, pin }
    })
    this.log('admin', 'import', { entries: data.entries.length, judges: data.judges.length })
    return { entries: data.entries.length, judges }
  }
  async assign(opts: { k?: number; dryRun?: boolean }): Promise<AssignResult> {
    this.admin()
    const r = autoAssign(this.db.entries, this.db.judges.filter((j) => !this.db.absent.has(j.id)), opts.k ?? 3)
    if (!opts.dryRun) { this.db.assignments = r.assignments; this.log('admin', 'assign', { k: opts.k ?? 3 }) }
    return r
  }
  async setAssignment(entryId: string, judgeIds: string[]) {
    this.admin()
    const e = this.db.entries.find((x) => x.id === entryId) ?? fail(404, 'not_found', 'No such entry')
    for (const id of judgeIds) {
      const j = this.db.judges.find((x) => x.id === id) ?? fail(400, 'judge', `No judge ${id}`)
      if (hasConflict(e, j)) fail(400, 'conflict', `${j.name} is from ${e.university}: conflict of interest`)
    }
    this.db.assignments = { ...this.db.assignments, [entryId]: judgeIds }
    this.log('admin', 'assignment', { entryId, judgeIds })
    return { warning: judgeIds.length < 3 ? 'Fewer than 3 judges' : undefined }
  }
  async setAbsent(judgeId: string, absent: boolean) {
    this.admin()
    const d = this.db
    if (absent) d.absent.add(judgeId); else d.absent.delete(judgeId)
    if (absent) {
      const load = (id: string) => Object.values(d.assignments).filter((a) => a.includes(id)).length
      for (const e of d.entries) {
        const mine = d.assignments[e.id] ?? []
        if (!mine.includes(judgeId) || d.sheets.get(key(judgeId, e.id))?.status === 'submitted') continue
        const pick = d.judges.filter((j) => !d.absent.has(j.id) && !mine.includes(j.id) && !hasConflict(e, j)).sort((a, b) => load(a.id) - load(b.id))[0]
        d.assignments = { ...d.assignments, [e.id]: mine.filter((x) => x !== judgeId).concat(pick ? [pick.id] : []) }
      }
    }
    this.log('admin', 'absent', { judgeId, absent })
    return { absent: [...d.absent] }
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
    const r = computeResults(this.db)
    const rows = r.ranked.map((x) => {
      const e = this.db.entries.find((y) => y.id === x.entryId)!
      const per = (this.db.assignments[x.entryId] ?? []).map((j) => this.db.sheets.get(key(j, x.entryId))).map((s) => (s && isComplete(s.sheet) ? Math.round(finalScaled(s.sheet) / FINAL_SCALE) : ''))
      const avg = CRITERIA.map((k) => {
        const v = (this.db.assignments[x.entryId] ?? []).map((j) => this.db.sheets.get(key(j, x.entryId))?.sheet[k]).filter((n): n is NonNullable<typeof n> => n !== undefined)
        return v.length ? (v.reduce((a, n) => a + n, 0) / v.length).toFixed(2) : ''
      })
      return [x.rank, e.id, e.appName, e.university, x.final, ...per, ...avg].join(',')
    })
    return ['rank,id,app,university,final,judge finals...,' + CRITERIA.join(','), ...rows].join('\n')
  }
  async audit() { this.admin(); return this.db.audit }
  async reset() { this.admin(); Object.assign(this.db, fresh()); return { epoch: this.db.epoch } }
}

export const createMockApi = (): Round1Api => new MockApi(fresh())
