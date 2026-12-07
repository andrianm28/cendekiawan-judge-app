// Server rules for Round 1 async judging. Pure apart from the R1Store, so it is tested without AWS.

import { randomInt } from 'node:crypto'
import { CRITERIA, isComplete } from '../../../web/src/domain/scoring'
import { conflictsIn, planAssignments } from '../../../web/src/round1/domain/assignment'
import { round1Csv } from '../../../web/src/round1/domain/exportCsv'
import { computeResults } from '../../../web/src/round1/domain/results'
import { RESET_LOCKED_PHRASE, RESET_PHRASE } from '../../../web/src/round1/domain/defaults'
import {
  DEFAULT_K, DEFAULT_TOP_N, R1_CATEGORIES,
  type AssignmentPlan, type Assignments, type Entry, type Judge, type Sheet, type StoredSheet,
} from '../../../web/src/round1/domain/types'
import { hashPin, pinKey, signToken, verifyPin, type Session } from '../auth'
import { ApiError, CORRECTION_STEP, LOGIN_MAX_FAILURES } from '../service'
import type { R1Judge, R1Store } from './store'

const SESSION_DAYS = 365
const LOGIN_WINDOW_MS = 15 * 60_000
const MAX_VERSION = 1_000_000_000
/** What the operator types to reset after the round has been locked. */
export const R1_RESET_LOCKED = RESET_LOCKED_PHRASE

const publicJudge = ({ id, name, title, affiliation }: R1Judge): Judge => ({ id, name, title, affiliation })

export class Round1Service {
  private store: R1Store
  private secret: string
  private now: () => Date

  constructor(store: R1Store, secret: string, now: () => Date = () => new Date()) {
    this.store = store
    this.secret = secret
    this.now = now
  }

  // ---- auth ----

  async login(pin: string) {
    const now = this.now().getTime()
    const f = await this.store.getLoginFailures()
    const open = f && now - f.since < LOGIN_WINDOW_MS ? f : { since: now, count: 0 }
    if (open.count >= LOGIN_MAX_FAILURES) {
      const admin = await this.store.getAdminPinHash()
      if (/^\d{4,8}$/.test(pin) && admin && verifyPin(pin, admin)) {
        await this.store.putLoginFailures({ since: now, count: 0 })
        return this.checkPin(pin)
      }
      const minutes = Math.ceil((open.since + LOGIN_WINDOW_MS - now) / 60000)
      throw new ApiError(429, 'too_many_tries', `Too many wrong PINs. Try again in ${minutes} min, or ask the operator.`)
    }
    try {
      return await this.checkPin(pin)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'bad_pin') await this.store.putLoginFailures({ since: open.since, count: open.count + 1 })
      throw e
    }
  }

  private async checkPin(pin: string) {
    if (!/^\d{4,8}$/.test(pin)) throw new ApiError(401, 'bad_pin', 'Wrong PIN')
    const exp = Math.floor(this.now().getTime() / 1000) + SESSION_DAYS * 86400
    const admin = await this.store.getAdminPinHash()
    if (admin && verifyPin(pin, admin)) {
      return { token: signToken({ role: 'admin', sub: 'admin', exp, key: pinKey(admin) }, this.secret), role: 'admin' as const }
    }
    for (const j of await this.store.getJudges()) {
      if (verifyPin(pin, j.pinHash)) {
        return { token: signToken({ role: 'judge', sub: j.id, exp, key: pinKey(j.pinHash) }, this.secret), role: 'judge' as const, judge: publicJudge(j) }
      }
    }
    throw new ApiError(401, 'bad_pin', 'Wrong PIN')
  }

  /** The session's PIN is still the current one; a rotated PIN or a new import logs that device out. */
  async checkSession(s: Session) {
    const stored = s.role === 'admin'
      ? await this.store.getAdminPinHash()
      : (await this.store.getJudges()).find((j) => j.id === s.sub)?.pinHash
    if (!stored || !s.key || pinKey(stored) !== s.key) throw new ApiError(401, 'unauthorized', 'Please log in again')
  }

  // ---- reads ----

  /** Sheets of the current event data (a sheet written while a reset was deleting carries the old epoch). */
  private async sheets(): Promise<StoredSheet[]> {
    const [all, epoch] = await Promise.all([this.store.listSheets(), this.store.getEpoch()])
    return all.filter((x) => x.epoch === undefined || x.epoch === epoch)
  }

  private async assignments(): Promise<{ assignments: Assignments; k: number }> {
    return (await this.store.getAssignments()) ?? { assignments: {}, k: DEFAULT_K }
  }

  async state(s: Session) {
    const [entries, judges, { assignments }, sheets, absent, locked, epoch] = await Promise.all([
      this.store.getEntries(), this.store.getJudges(), this.assignments(), this.sheets(),
      this.store.getAbsent(), this.store.getLocked(), this.store.getEpoch(),
    ])
    const common = { locked, epoch, serverTime: this.now().toISOString() }
    if (s.role === 'judge') {
      const me = judges.find((j) => j.id === s.sub)
      if (!me) throw new ApiError(401, 'unauthorized', 'Please log in again')
      const mine = entries.filter((e) => (assignments[e.id] ?? []).includes(me.id))
      return {
        ...common,
        judge: publicJudge(me),
        entries: mine,
        sheets: sheets.filter((x) => x.judgeId === me.id),
        absent: absent.includes(me.id),
      }
    }
    return { ...common, judges: judges.map(publicJudge), entries, assignments, sheets, absent }
  }

  async results(s: Session, n = DEFAULT_TOP_N) {
    requireAdmin(s)
    const [entries, { assignments }, sheets] = await Promise.all([this.store.getEntries(), this.assignments(), this.sheets()])
    return computeResults(entries, assignments, sheets, n)
  }

  async exportCsv(s: Session) {
    requireAdmin(s)
    const [entries, judges, { assignments }, sheets] = await Promise.all([this.store.getEntries(), this.store.getJudges(), this.assignments(), this.sheets()])
    return round1Csv(entries, judges.map(publicJudge), assignments, sheets, computeResults(entries, assignments, sheets))
  }

  async listAudit(s: Session) {
    requireAdmin(s)
    return this.store.listAudit()
  }

  // ---- judge writes ----

  async saveScore(s: Session, entryId: string, input: Sheet & { epoch?: string | null }): Promise<StoredSheet> {
    if (s.role !== 'judge') throw new ApiError(403, 'forbidden', 'Only judges submit scores; use a correction')
    const [judges, entries, { assignments }] = await Promise.all([this.store.getJudges(), this.store.getEntries(), this.assignments()])
    const judge = judges.find((j) => j.id === s.sub)
    if (!judge || !entries.some((e) => e.id === entryId)) throw new ApiError(404, 'not_found', 'Unknown judge or entry')
    validate(input)
    if (!(assignments[entryId] ?? []).includes(judge.id)) throw new ApiError(403, 'not_assigned', 'This entry is not assigned to you')
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'Round 1 is locked. Scores can no longer change.')
    const epoch = await this.store.getEpoch()
    if (input.epoch !== undefined && input.epoch !== epoch) {
      throw new ApiError(409, 'epoch_changed', 'The event data was reset; this sheet belongs to the old data')
    }
    if ((await this.store.getAbsent()).includes(judge.id)) {
      throw new ApiError(423, 'absent', 'You are marked absent, so your scores do not count. Ask the operator.')
    }
    const stored = await this.store.getSheet(judge.id, entryId)
    const prev = stored && (stored.epoch === undefined || stored.epoch === epoch) ? stored : undefined
    if (prev && input.version <= prev.version) throw new ApiError(409, 'stale', 'A newer version is already saved', prev)
    const next: StoredSheet = {
      judgeId: judge.id, entryId, sheet: input.sheet, note: input.note, status: input.status,
      version: input.version, updatedAt: this.now().toISOString(), epoch,
    }
    await this.store.putSheet(next)
    // A Lock landing between the check and the write: put the old sheet back and refuse.
    if (await this.store.getLocked()) {
      if (prev) await this.store.putSheet(prev)
      throw new ApiError(423, 'locked', 'Round 1 is locked. Scores can no longer change.')
    }
    return next
  }

  // ---- operator ----

  /**
   * Replace entries and judges. Judges get new random 6-digit PINs, returned once (only salted
   * hashes are stored). Assignments are cleared. Refused once sheets are submitted, unless force.
   */
  async importRoster(s: Session, body: { entries?: unknown; judges?: unknown; force?: unknown }) {
    requireAdmin(s)
    const entries = validateEntries(body.entries)
    const judges = validateJudges(body.judges)
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'Round 1 is locked')
    const existing = (await this.sheets()).filter((x) => x.status === 'submitted').length
    if (existing > 0 && body.force !== true) {
      throw new ApiError(409, 'has_scores', `${existing} submitted sheets exist; importing would orphan them. Send force: true to continue.`)
    }
    const admin = await this.store.getAdminPinHash()
    const pins = new Set<string>()
    const accounts: R1Judge[] = []
    const issued: { id: string; name: string; pin: string }[] = []
    for (const j of judges) {
      let pin = String(randomInt(100000, 1000000))
      while (pins.has(pin) || (admin && verifyPin(pin, admin))) pin = String(randomInt(100000, 1000000))
      pins.add(pin)
      accounts.push({ ...j, pinHash: hashPin(pin) })
      issued.push({ id: j.id, name: j.name, pin })
    }
    await this.store.putRoster(entries, accounts)
    await this.store.putAssignments({ assignments: {}, k: DEFAULT_K })
    for (const x of await this.store.listSheets()) await this.store.putSheet({ ...x, epoch: '__orphaned__' })
    for (const id of await this.store.getAbsent()) await this.store.setAbsent(id, false)
    await this.audit('import', { entries: entries.length, judges: judges.length })
    return { entries: entries.length, judges: issued }
  }

  async autoAssign(s: Session, body: { k?: unknown; dryRun?: unknown }): Promise<AssignmentPlan & { k: number; dryRun: boolean }> {
    requireAdmin(s)
    const k = body.k === undefined ? (await this.assignments()).k : body.k
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > 20) throw new ApiError(400, 'bad_k', 'k must be a whole number from 1 to 20')
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'Round 1 is locked')
    const [entries, judges, absent, current, sheets] = await Promise.all([
      this.store.getEntries(), this.store.getJudges(), this.store.getAbsent(), this.assignments(), this.sheets(),
    ])
    // Work already submitted stays where it is; everything else is planned again.
    const done = new Set(sheets.filter((x) => x.status === 'submitted').map((x) => `${x.judgeId}#${x.entryId}`))
    const keep: Assignments = {}
    for (const e of entries) keep[e.id] = (current.assignments[e.id] ?? []).filter((id) => done.has(`${id}#${e.id}`))
    const plan = planAssignments({
      entries, judges: judges.filter((j) => !absent.includes(j.id)).map(publicJudge), k, keep,
      movable: (entryId, judgeId) => !done.has(`${judgeId}#${entryId}`),
    })
    const dryRun = body.dryRun === true
    if (!dryRun) {
      await this.store.putAssignments({ assignments: plan.assignments, k })
      await this.audit('assign', { k, problems: plan.problems.length })
    }
    return { ...plan, k, dryRun }
  }

  async setAssignment(s: Session, entryId: string, body: { judgeIds?: unknown }) {
    requireAdmin(s)
    const ids = body.judgeIds
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string') || new Set(ids).size !== ids.length) {
      throw new ApiError(400, 'bad_assignment', 'judgeIds must be a list of distinct judge ids')
    }
    const judgeIds = ids as string[]
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'Round 1 is locked')
    const [entries, judges, cur, sheets] = await Promise.all([this.store.getEntries(), this.store.getJudges(), this.assignments(), this.sheets()])
    const entry = entries.find((e) => e.id === entryId)
    if (!entry) throw new ApiError(404, 'not_found', 'Unknown entry')
    const unknown = judgeIds.filter((id) => !judges.some((j) => j.id === id))
    if (unknown.length) throw new ApiError(400, 'unknown_judge', `Unknown judge: ${unknown.join(', ')}`)
    const conflicts = conflictsIn(entry, judgeIds, judges.map(publicJudge))
    if (conflicts.length) throw new ApiError(409, 'conflict', `Conflict of interest: ${conflicts.join(', ')} is from ${entry.university}`)
    const dropped = (cur.assignments[entryId] ?? []).filter((id) => !judgeIds.includes(id))
    const withSheet = dropped.filter((id) => sheets.some((x) => x.judgeId === id && x.entryId === entryId && x.status === 'submitted'))
    if (withSheet.length) throw new ApiError(409, 'has_sheet', `${withSheet.join(', ')} already submitted this entry; use a correction instead`)
    await this.store.putAssignments({ assignments: { ...cur.assignments, [entryId]: judgeIds }, k: cur.k })
    await this.audit('assign_entry', { entryId, judgeIds })
    const warnings = judgeIds.length < cur.k ? [`Entry has ${judgeIds.length} judges, below k=${cur.k}`] : []
    return { entryId, judgeIds, warnings }
  }

  /**
   * Mark a judge absent: their unsubmitted entries move to other judges (balanced, conflict-free).
   * Their submitted sheets stay and count. Bringing them back does not move anything.
   */
  async setJudgeAbsent(s: Session, judgeId: string, absent: boolean) {
    requireAdmin(s)
    const [entries, judges, cur, sheets, absentNow] = await Promise.all([
      this.store.getEntries(), this.store.getJudges(), this.assignments(), this.sheets(), this.store.getAbsent(),
    ])
    if (!judges.some((j) => j.id === judgeId)) throw new ApiError(404, 'not_found', 'Unknown judge')
    if (absent && (await this.store.getLocked())) throw new ApiError(423, 'locked', 'Round 1 is locked')
    await this.store.setAbsent(judgeId, absent)
    let plan: AssignmentPlan | undefined
    if (absent && !absentNow.includes(judgeId)) {
      const done = new Set(sheets.filter((x) => x.status === 'submitted').map((x) => `${x.judgeId}#${x.entryId}`))
      const keep: Assignments = {}
      for (const e of entries) {
        keep[e.id] = (cur.assignments[e.id] ?? []).filter((id) => id !== judgeId || done.has(`${id}#${e.id}`))
      }
      // Entries are topped back up to the size they had, so a manual override keeps its width.
      plan = planAssignments({
        entries, judges: judges.filter((j) => j.id !== judgeId && !absentNow.includes(j.id)).map(publicJudge), k: cur.k, keep,
        movable: (entryId, jId) => !done.has(`${jId}#${entryId}`),
      })
      await this.store.putAssignments({ assignments: plan.assignments, k: cur.k })
    }
    await this.audit(absent ? 'absent' : 'present', { judgeId })
    return { absent: await this.store.getAbsent(), assignments: plan?.assignments ?? cur.assignments, problems: plan?.problems ?? [] }
  }

  async setLocked(s: Session, locked: boolean) {
    requireAdmin(s)
    await this.store.setLocked(locked)
    await this.audit(locked ? 'lock' : 'unlock', {})
    return { locked }
  }

  /** Operator correction, always with a reason in the audit log. Allowed after the lock. */
  async correctScore(s: Session, judgeId: string, entryId: string, input: Omit<Sheet, 'version'> & { reason?: unknown }) {
    requireAdmin(s)
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    if (!reason) throw new ApiError(400, 'reason_required', 'A reason is required')
    validate({ ...input, version: 0 })
    const [judges, entries, { assignments }, epoch] = await Promise.all([this.store.getJudges(), this.store.getEntries(), this.assignments(), this.store.getEpoch()])
    if (!judges.some((j) => j.id === judgeId) || !entries.some((e) => e.id === entryId)) throw new ApiError(404, 'not_found', 'Unknown judge or entry')
    if (!(assignments[entryId] ?? []).includes(judgeId)) throw new ApiError(409, 'not_assigned', 'This entry is not assigned to that judge')
    const stored = await this.store.getSheet(judgeId, entryId)
    const prev: StoredSheet = stored && (stored.epoch === undefined || stored.epoch === epoch)
      ? stored
      : { judgeId, entryId, sheet: {}, note: '', status: 'draft', version: 0, updatedAt: '' }
    const next: StoredSheet = {
      ...prev, sheet: input.sheet, note: input.note, status: input.status,
      version: prev.version + CORRECTION_STEP, updatedAt: this.now().toISOString(), epoch,
    }
    await this.store.putSheet(next)
    await this.audit('correct_score', { judgeId, entryId, reason, before: prev, after: next })
    return next
  }

  async reset(s: Session, confirm: string) {
    requireAdmin(s)
    const locked = await this.store.getLocked()
    const phrase = locked ? R1_RESET_LOCKED : RESET_PHRASE
    if (confirm !== phrase) throw new ApiError(400, 'confirm_required', `Type ${phrase} to confirm`)
    const [sheets, cur, absent, audit, oldEpoch] = await Promise.all([
      this.store.listSheets(), this.assignments(), this.store.getAbsent(), this.store.listAudit(), this.store.getEpoch(),
    ])
    const epoch = this.now().toISOString()
    await this.store.archive(epoch, { archivedAt: epoch, epoch: oldEpoch, locked, assignments: cur, absent, sheets, audit })
    await this.store.resetEventData(epoch)
    await this.audit('reset', { sheets: sheets.length })
    return { epoch, sheets: sheets.length }
  }

  private audit(action: string, detail: Record<string, unknown>) {
    return this.store.appendAudit({ at: this.now().toISOString(), actor: 'admin', action, detail })
  }
}

function requireAdmin(s: Session) {
  if (s.role !== 'admin') throw new ApiError(403, 'forbidden', 'Operator only')
}

function validate(input: Sheet) {
  if (typeof input?.sheet !== 'object' || input.sheet === null || Array.isArray(input.sheet)) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  const ok =
    Object.keys(input.sheet).every((k) => (CRITERIA as readonly string[]).includes(k)) &&
    Object.values(input.sheet).every((v) => v === 1 || v === 2 || v === 3 || v === 4) &&
    typeof input.note === 'string' && input.note.length <= 200 &&
    (input.status === 'draft' || input.status === 'submitted') &&
    Number.isInteger(input.version) && input.version >= 0 && input.version <= MAX_VERSION
  if (!ok) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  if (input.status === 'submitted' && !isComplete(input.sheet)) {
    throw new ApiError(400, 'incomplete', `All ${CRITERIA.length} criteria are needed to submit`)
  }
}

const str = (v: unknown, what: string, max = 200): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new ApiError(400, 'bad_import', `${what} must be a non-empty text of at most ${max} characters`)
  return v.trim()
}
const https = (v: unknown, what: string, optional = false): string => {
  if (optional && (v === undefined || v === '')) return ''
  const s = str(v, what, 500)
  let u: URL
  try {
    u = new URL(s)
  } catch {
    throw new ApiError(400, 'bad_import', `${what} is not a link`)
  }
  if (u.protocol !== 'https:') throw new ApiError(400, 'bad_import', `${what} must be an https link`)
  return s
}
const idOf = (v: unknown, what: string): string => {
  const s = str(v, what, 40)
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new ApiError(400, 'bad_import', `${what} may only hold letters, digits, - and _`)
  return s
}

function validateEntries(raw: unknown): Entry[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 500) throw new ApiError(400, 'bad_import', 'entries must be a list of 1 to 500 entries')
  const seen = new Set<string>()
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>
    const id = idOf(o.id, `entries[${i}].id`)
    if (seen.has(id)) throw new ApiError(400, 'bad_import', `Duplicate entry id ${id}`)
    seen.add(id)
    if (!(R1_CATEGORIES as readonly unknown[]).includes(o.category)) throw new ApiError(400, 'bad_import', `entries[${i}].category must be one of ${R1_CATEGORIES.join(', ')}`)
    return {
      id, teamName: str(o.teamName, `entries[${i}].teamName`), appName: str(o.appName, `entries[${i}].appName`),
      university: str(o.university, `entries[${i}].university`), category: o.category as Entry['category'],
      appUrl: https(o.appUrl, `entries[${i}].appUrl`, true), deckUrl: https(o.deckUrl, `entries[${i}].deckUrl`), videoUrl: https(o.videoUrl, `entries[${i}].videoUrl`),
    }
  })
}

function validateJudges(raw: unknown): Judge[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) throw new ApiError(400, 'bad_import', 'judges must be a list of 1 to 100 judges')
  const seen = new Set<string>()
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>
    const id = idOf(o.id, `judges[${i}].id`)
    if (seen.has(id)) throw new ApiError(400, 'bad_import', `Duplicate judge id ${id}`)
    seen.add(id)
    return {
      id, name: str(o.name, `judges[${i}].name`, 80),
      title: typeof o.title === 'string' ? o.title.trim().slice(0, 120) : '',
      affiliation: str(o.affiliation, `judges[${i}].affiliation`, 120),
    }
  })
}
