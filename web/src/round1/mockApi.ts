// In-memory Round 1 backend for development and tests, behaving like the contract: configuration,
// stages (Top N then a shortlist), assigned entries only, version rule (409), lock (423), tie resolution.
// It starts from the default configuration and the demo roster (./demo.ts).
import type { Round1Api } from './api'
import { conflictsIn, planAssignments } from './domain/assignment'
import { changedSections, publicConfig, scoringChanged, validateConfig } from './domain/config'
import { defaultConfig, type Round1Config } from './domain/defaults'
import { DEMO_ADMIN_PIN, DEMO_ENTRIES, DEMO_JUDGES, demoPin } from './demo'
import { feedbackCsv, round1Csv } from './domain/exportCsv'
import { computeResults } from './domain/results'
import { computeStatus } from './domain/status'
import { isCompleteSheet } from './domain/rubric'
import { fmt } from './domain/text'
import {
  ApiError, type AdminState, type AppFeedback, type AssignResult, type AuditEntry, type Entry, type ImportResult, type JudgeState, type LoginResult,
  type R1Judge, type SheetBody, type SheetRecord, type StageStatus, type StoredConfig,
} from './types'

export const SEED_ENTRIES: Entry[] = DEMO_ENTRIES
export const SEED_JUDGES: R1Judge[] = DEMO_JUDGES

interface StageDb { assignments: Record<string, string[]>; k: number; locked: boolean; opened?: string[]; resolution?: string[] }

interface Db {
  config: StoredConfig
  entries: Entry[]
  judges: R1Judge[]
  stages: Record<string, StageDb>
  sheets: Map<string, SheetRecord>
  absent: Set<string>
  epoch: string
  audit: AuditEntry[]
  feedback: AppFeedback[]
  pins: Record<string, string>
}

const stageDb = (db: Db, id: string): StageDb => (db.stages[id] ??= { assignments: {}, k: db.config.config.stages.find((s) => s.id === id)?.kPerEntry ?? 1, locked: false })

const fresh = (): Db => {
  const config = defaultConfig()
  const db: Db = {
    config: { version: 0, updatedAt: '', config }, entries: SEED_ENTRIES, judges: SEED_JUDGES, stages: {},
    sheets: new Map(), absent: new Set(), epoch: String(Date.now()), audit: [], feedback: [],
    pins: Object.fromEntries(SEED_JUDGES.map((j, i) => [demoPin(i), j.id])),
  }
  const s1 = config.stages[0]
  db.stages[s1.id] = {
    assignments: planAssignments({ rule: config.conflictRule, entries: SEED_ENTRIES, judges: SEED_JUDGES, k: s1.kPerEntry }).assignments,
    k: s1.kPerEntry, locked: false,
  }
  return db
}

const key = (s: string, j: string, e: string) => `${s}|${j}|${e}`
const submittedKeys = (d: Db, stageId: string) =>
  new Set([...d.sheets.values()].filter((s) => s.stageId === stageId && s.status === 'submitted').map((s) => `${s.judgeId}|${s.entryId}`))

const fail = (status: number, code: string, message: string, current?: unknown): never => { throw new ApiError(status, code, message, current) }

class MockApi implements Round1Api {
  private readonly db: Db
  private readonly token?: string
  constructor(db: Db, token?: string) { this.db = db; this.token = token }
  withToken(token: string) { return new MockApi(this.db, token) }

  private get cfg(): Round1Config { return this.db.config.config }
  private who(): { role: 'judge' | 'admin'; judge?: R1Judge } {
    if (this.token === 'mock:admin') return { role: 'admin' }
    const judge = this.db.judges.find((j) => `mock:${j.id}` === this.token)
    return judge ? { role: 'judge', judge } : fail(401, 'unauthorized', 'Please log in again')
  }
  private admin() { if (this.who().role !== 'admin') fail(403, 'forbidden', 'Operator only') }
  private log(action: string, detail: Record<string, unknown>) {
    this.db.audit.push({ at: new Date().toISOString(), actor: 'admin', action, detail })
  }
  private stageIndex(id: string) {
    const i = this.cfg.stages.findIndex((s) => s.id === id)
    return i < 0 ? fail(404, 'unknown_stage', `Unknown stage ${id}`) : i
  }
  private isOpen(id: string) { return this.stageIndex(id) === 0 || this.db.stages[id]?.opened !== undefined }
  private entriesOf(id: string): Entry[] {
    if (!this.isOpen(id)) return fail(409, 'stage_not_open', 'This stage is not open yet')
    const opened = this.db.stages[id]?.opened
    return opened ? opened.map((e) => this.db.entries.find((x) => x.id === e)).filter((e): e is Entry => !!e) : this.db.entries
  }
  private sheetsOf(id: string) { return [...this.db.sheets.values()].filter((s) => s.stageId === id) }
  private resultsOf(id: string) {
    const st = this.cfg.stages[this.stageIndex(id)]
    return computeResults(this.cfg.rubric, this.entriesOf(id), stageDb(this.db, id).assignments, this.sheetsOf(id), st.cutN, stageDb(this.db, id).resolution ?? [])
  }
  private lockedError(id: string) {
    return new ApiError(423, 'locked', fmt(this.cfg.texts.lockedBanner, { stage: this.cfg.stages[this.stageIndex(id)].name }))
  }

  async login(pin: string): Promise<LoginResult> {
    if (pin === DEMO_ADMIN_PIN) return { token: 'mock:admin', role: 'admin' }
    const judge = this.db.judges.find((j) => j.id === this.db.pins[pin])
    return judge ? { token: `mock:${judge.id}`, role: 'judge', judge } : fail(401, 'bad_pin', 'Wrong PIN')
  }
  async loginGoogle(): Promise<LoginResult> { return fail(403, 'sso_off', 'Google sign-in is not set up in the demo') }
  async publicConfig() { return publicConfig(this.cfg) }
  async config() { this.who(); return structuredClone(this.db.config) }
  async saveConfig(raw: unknown, force?: boolean): Promise<StoredConfig> {
    this.admin()
    const { config, errors } = validateConfig(raw)
    if (!config) return fail(400, 'bad_config', `${errors.length} problems in the configuration`, errors)
    const submitted = [...this.db.sheets.values()].filter((s) => s.status === 'submitted').length
    if (scoringChanged(this.cfg, config) && submitted > 0 && force !== true) fail(409, 'has_scores', `${submitted} submitted sheets exist. Send force: true to continue.`)
    const before = this.cfg
    this.db.config = { version: this.db.config.version + 1, updatedAt: new Date().toISOString(), config }
    this.log('config_update', { version: this.db.config.version, sections: changedSections(before, config), force: force === true })
    return structuredClone(this.db.config)
  }
  async stages(): Promise<StageStatus[]> {
    this.who()
    return this.cfg.stages.map((s) => ({ id: s.id, name: s.name, cutN: s.cutN, kPerEntry: s.kPerEntry, open: this.isOpen(s.id), locked: stageDb(this.db, s.id).locked }))
  }
  async judgeState(stageId: string): Promise<JudgeState> {
    const { judge } = this.who()
    if (!judge) return fail(403, 'forbidden', 'Judges only')
    const sd = stageDb(this.db, stageId)
    return {
      stageId, stages: await this.stages(), configVersion: this.db.config.version,
      judge, entries: this.entriesOf(stageId).filter((e) => this.db.absent.has(judge.id) || (sd.assignments[e.id] ?? []).includes(judge.id)), locked: sd.locked,
      absent: this.db.absent.has(judge.id), epoch: this.db.epoch, serverTime: new Date().toISOString(),
      sheets: this.sheetsOf(stageId).filter((s) => s.judgeId === judge.id),
    }
  }
  async adminState(stageId: string): Promise<AdminState> {
    this.admin()
    const sd = stageDb(this.db, stageId)
    return {
      stageId, stages: await this.stages(), configVersion: this.db.config.version,
      judges: this.db.judges, entries: this.entriesOf(stageId), assignments: sd.assignments, sheets: this.sheetsOf(stageId),
      absent: [...this.db.absent], notes: {}, locked: sd.locked, epoch: this.db.epoch, serverTime: new Date().toISOString(),
    }
  }
  async saveScore(stageId: string, entryId: string, body: SheetBody): Promise<SheetRecord> {
    const { judge } = this.who()
    if (!judge) return fail(403, 'forbidden', 'Judges only')
    const sd = stageDb(this.db, stageId)
    this.entriesOf(stageId)
    if (!(sd.assignments[entryId] ?? []).includes(judge.id)) return fail(403, 'not_assigned', 'This entry is not assigned to you')
    const cur = this.db.sheets.get(key(stageId, judge.id, entryId))
    if (sd.locked) throw this.lockedError(stageId)
    if (this.db.absent.has(judge.id)) return fail(423, 'absent', this.cfg.texts.absentBanner)
    if (cur && body.version <= cur.version) return fail(409, 'stale', 'A newer version exists', cur)
    const fb = this.cfg.teamFeedback
    if (body.feedback !== undefined && body.feedback.length > fb.maxLen) return fail(400, 'bad_score', 'Invalid score sheet')
    if (body.status === 'submitted' && fb.enabled && fb.required && !(body.feedback ?? cur?.feedback ?? '').trim()) return fail(400, 'feedback_required', `${fb.label} is required to submit`)
    if (body.status === 'submitted' && !isCompleteSheet(this.cfg.rubric, body.sheet)) return fail(400, 'incomplete', `Score all ${this.cfg.rubric.criteria.length} criteria before submitting`)
    const rec: SheetRecord = { stageId, entryId, judgeId: judge.id, sheet: body.sheet, note: body.note, feedback: this.cfg.teamFeedback.enabled ? (body.feedback ?? cur?.feedback ?? '') : (cur?.feedback ?? ''), status: body.status, version: body.version, updatedAt: new Date().toISOString() }
    this.db.sheets.set(key(stageId, judge.id, entryId), rec)
    return rec
  }
  async results(stageId: string) { this.admin(); return this.resultsOf(stageId) }
  async importData(data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }): Promise<ImportResult> {
    this.admin()
    const d = this.db
    const submitted = [...d.sheets.values()].filter((s) => s.status === 'submitted').length
    if (submitted > 0 && data.force !== true) fail(409, 'has_scores', `${submitted} submitted sheets exist; importing would orphan them. Send force: true to continue.`)
    const ids = new Set<string>()
    for (const e of data.entries) {
      if (ids.has(e.id)) fail(400, 'duplicate', `Duplicate entry id ${e.id}`)
      ids.add(e.id)
      if (!this.cfg.categories.some((c) => c.id === e.category)) fail(400, 'category', `Bad category on ${e.id}`)
      for (const u of [e.appUrl, e.deckUrl, e.videoUrl]) if (u && !u.startsWith('https://')) fail(400, 'link', `Links must be https (${e.id})`)
    }
    if (new Set(data.judges.map((j) => j.id)).size !== data.judges.length) fail(400, 'duplicate', 'Duplicate judge id')
    d.entries = data.entries; d.judges = data.judges; d.stages = {}; d.sheets = new Map(); d.absent = new Set(); d.pins = {}
    const len = this.cfg.limits.pinLength
    const judges = data.judges.map((j) => {
      let pin = ''
      do pin = String(10 ** (len - 1) + Math.floor(Math.random() * 9 * 10 ** (len - 1))); while (d.pins[pin])
      d.pins[pin] = j.id
      return { id: j.id, name: j.name, pin }
    })
    this.log('import', { entries: data.entries.length, judges: data.judges.length })
    return { entries: data.entries.length, judges }
  }
  async assign(stageId: string, opts: { k?: number; dryRun?: boolean }): Promise<AssignResult> {
    this.admin()
    const d = this.db
    const sd = stageDb(d, stageId)
    const entries = this.entriesOf(stageId)
    const k = opts.k ?? sd.k
    const done = submittedKeys(d, stageId)
    const keep: Record<string, string[]> = {}
    for (const e of entries) keep[e.id] = (sd.assignments[e.id] ?? []).filter((j) => done.has(`${j}|${e.id}`))
    const plan = planAssignments({ rule: this.cfg.conflictRule, entries, judges: d.judges.filter((j) => !d.absent.has(j.id)), k, keep, movable: (e, j) => !done.has(`${j}|${e}`) })
    if (!opts.dryRun) { sd.assignments = plan.assignments; sd.k = k; this.log('assign', { stage: stageId, k }) }
    return { ...plan, k, dryRun: opts.dryRun === true }
  }
  async setAssignment(stageId: string, entryId: string, judgeIds: string[]) {
    this.admin()
    const d = this.db
    const sd = stageDb(d, stageId)
    const e = this.entriesOf(stageId).find((x) => x.id === entryId) ?? fail(404, 'not_found', 'No such entry')
    for (const id of judgeIds) if (!d.judges.some((x) => x.id === id)) fail(400, 'unknown_judge', `Unknown judge: ${id}`)
    const bad = conflictsIn(this.cfg.conflictRule, e, judgeIds, d.judges)
    if (bad.length) fail(409, 'conflict', `Conflict of interest: ${bad.join(', ')} is from ${e[this.cfg.conflictRule.entryField]}`)
    const withSheet = (sd.assignments[entryId] ?? []).filter((id) => !judgeIds.includes(id) && d.sheets.get(key(stageId, id, entryId))?.status === 'submitted')
    if (withSheet.length) fail(409, 'has_sheet', `${withSheet.join(', ')} already submitted this entry; use a correction instead`)
    sd.assignments = { ...sd.assignments, [entryId]: judgeIds }
    this.log('assign_entry', { stage: stageId, entryId, judgeIds })
    return { entryId, judgeIds, warnings: judgeIds.length < sd.k ? [`Entry has ${judgeIds.length} judges, below k=${sd.k}`] : [] }
  }
  async setAbsent(judgeId: string, absent: boolean) {
    this.admin()
    const d = this.db
    const wasAbsent = d.absent.has(judgeId)
    if (absent) d.absent.add(judgeId); else d.absent.delete(judgeId)
    if (absent && !wasAbsent) {
      for (const st of this.cfg.stages) {
        const sd = stageDb(d, st.id)
        if (!this.isOpen(st.id) || sd.locked) continue
        const entries = this.entriesOf(st.id)
        const done = submittedKeys(d, st.id)
        const keep: Record<string, string[]> = {}
        for (const e of entries) keep[e.id] = (sd.assignments[e.id] ?? []).filter((id) => id !== judgeId || done.has(`${id}|${e.id}`))
        sd.assignments = planAssignments({ rule: this.cfg.conflictRule, entries, judges: d.judges.filter((j) => !d.absent.has(j.id)), k: sd.k, keep, movable: (e, j) => !done.has(`${j}|${e}`) }).assignments
      }
    }
    this.log(absent ? 'absent' : 'present', { judgeId })
    return { absent: [...d.absent], problems: [] }
  }
  async correctScore(stageId: string, judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'feedback' | 'status'> & { reason: string }) {
    this.admin()
    this.entriesOf(stageId)
    if (!body.reason.trim()) fail(400, 'reason', 'A reason is required')
    const cur = this.db.sheets.get(key(stageId, judgeId, entryId))
    const rec: SheetRecord = { stageId, entryId, judgeId, sheet: body.sheet, note: body.note, feedback: body.feedback ?? cur?.feedback ?? '', status: body.status, version: (cur?.version ?? 0) + 1, updatedAt: new Date().toISOString() }
    this.db.sheets.set(key(stageId, judgeId, entryId), rec)
    this.log('correct_score', { stage: stageId, judgeId, entryId, reason: body.reason })
    return rec
  }
  async setLocked(stageId: string, locked: boolean) {
    this.admin()
    const i = this.stageIndex(stageId)
    const next = this.cfg.stages[i + 1]
    if (!locked && next && this.db.stages[next.id]?.opened) fail(409, 'next_stage_open', `${next.name} is already open, so this stage cannot be unlocked`)
    stageDb(this.db, stageId).locked = locked
    this.log(locked ? 'lock' : 'unlock', { stage: stageId })
    return { locked }
  }
  async resolveTie(stageId: string, keep: string[]) {
    this.admin()
    const r = this.resultsOf(stageId)
    if (!r.cutLine.tiedAcrossCut.length) fail(409, 'no_tie', 'No tie across the cut line')
    if (keep.length !== r.cutLine.slots || new Set(keep).size !== keep.length || keep.some((id) => !r.cutLine.tiedAcrossCut.includes(id))) {
      fail(400, 'bad_resolution', `Pick exactly ${r.cutLine.slots} of: ${r.cutLine.tiedAcrossCut.join(', ')}`)
    }
    stageDb(this.db, stageId).resolution = keep
    this.log('resolve_tie', { stage: stageId, keep })
    return this.resultsOf(stageId)
  }
  async openStage(stageId: string, force?: boolean) {
    this.admin()
    const i = this.stageIndex(stageId)
    if (i === 0) fail(409, 'first_stage', 'The first stage is always open')
    const prev = this.cfg.stages[i - 1]
    if (!stageDb(this.db, prev.id).locked) fail(409, 'previous_not_locked', `Lock ${prev.name} first`)
    const r = this.resultsOf(prev.id)
    const shortlist = r.shortlist ?? fail(409, 'tie_unresolved', `Entries are tied across the ${prev.name} cut line; resolve the tie first`)
    if (r.incomplete.length && force !== true) fail(409, 'incomplete_entries', `${r.incomplete.length} entries in ${prev.name} are incomplete. Send force: true to continue without them.`)
    stageDb(this.db, stageId).opened = shortlist
    this.log('open_stage', { stage: stageId, shortlist })
    return { stageId, shortlist }
  }
  async exportCsv(stageId: string) {
    this.admin()
    const sd = stageDb(this.db, stageId)
    return round1Csv(this.cfg.csv, this.cfg.rubric, this.entriesOf(stageId), this.db.judges, sd.assignments, this.sheetsOf(stageId), this.resultsOf(stageId), this.cfg.teamFeedback.enabled)
  }
  async sendFeedback(body: { id: string; category: string; text: string; screen: string; device: string }): Promise<AppFeedback> {
    const { judge } = this.who()
    if (!judge) return fail(403, 'forbidden', 'Judges only')
    const f = this.cfg.appFeedback
    if (!f.enabled) return fail(403, 'feedback_off', 'Feedback is switched off')
    const text = body.text.trim()
    if (!f.categories.some((c) => c.id === body.category) || !text || text.length > f.maxLen) return fail(400, 'bad_feedback', 'Invalid feedback')
    const same = this.db.feedback.find((x) => x.id === body.id)
    if (same) return same
    const row: AppFeedback = { id: body.id, judgeId: judge.id, judgeName: judge.name, at: new Date().toISOString(), category: body.category, screen: body.screen, text, device: body.device }
    this.db.feedback.push(row)
    return row
  }
  async listFeedback() {
    const w = this.who()
    return this.db.feedback.filter((x) => w.role === 'admin' || x.judgeId === w.judge?.id).sort((a, b) => b.at.localeCompare(a.at))
  }
  async feedbackCsv() { this.admin(); return feedbackCsv(await this.listFeedback(), this.cfg.appFeedback.categories) }
  async audit() { this.admin(); return this.db.audit }
  async status(stageId: string) {
    this.admin()
    const sd = stageDb(this.db, stageId)
    const st = this.cfg.stages[this.stageIndex(stageId)]
    return computeStatus({
      config: this.cfg, stage: { id: st.id, name: st.name, locked: sd.locked, cutN: st.cutN }, now: new Date(), entries: this.entriesOf(stageId), judges: this.db.judges,
      assignments: sd.assignments, sheets: this.sheetsOf(stageId), absent: [...this.db.absent], results: this.resultsOf(stageId), appFeedback: this.db.feedback, failures: [],
    })
  }
  async reset(confirm: string) {
    this.admin()
    const anyLocked = Object.values(this.db.stages).some((s) => s.locked)
    const phrase = anyLocked ? this.cfg.texts.resetLockedPhrase : this.cfg.texts.resetPhrase
    if (confirm !== phrase) fail(400, 'confirm_required', `Type ${phrase} to confirm`)
    const config = this.db.config
    Object.assign(this.db, fresh(), { config, feedback: this.db.feedback }) // app feedback survives a score reset
    this.db.stages = {}
    return { epoch: this.db.epoch }
  }
}

export const createMockApi = (): Round1Api => new MockApi(fresh())
