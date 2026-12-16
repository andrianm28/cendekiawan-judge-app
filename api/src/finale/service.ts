// Server rules for the Grand Finale scorecard. Pure apart from the FinStore, so it is tested without AWS.
// Everything event-specific (criteria, subsets, weights, finalists, tie-break, deadline) comes from the stored configuration.
// Roles: 'judge' (general: the only ones who score), 'validator' (own PIN, one validator note per team, no scores), 'admin' (operator).
// Session subs are 'fin:<id>' so a finale token can never match a Round 1 or Grand Final judge id (and the other way round).

import { createHash } from 'node:crypto'
import { defaultFinaleConfig, judgeView, scoringChanged, validateFinaleConfig } from '../../../web/src/finale/domain/config'
import { computeFinaleResults, isComplete, isLevel, leaderboardCsv, sheetsCsv, validatorFacts } from '../../../web/src/finale/domain/score'
import {
  LABELS, LINE_MAX, type FinaleConfig, type FinaleJudge, type SheetBody, type SheetRecord, type StoredFinaleConfig, type ValidatorBody, type ValidatorNote,
} from '../../../web/src/finale/domain/types'
import { pinKey, signToken, verifyPin, type Session } from '../auth'
import { ApiError } from '../service'
import type { FinJudge, FinStore } from './store'

const MAX_VERSION = 1_000_000_000
const PIN_RE = /^\d{4,8}$/

const SUB = 'fin:'
export const finSub = (id: string) => SUB + id
const publicJudge = ({ id, name, title, affiliation, group }: FinJudge): FinaleJudge => ({ id, name, title, affiliation, group })

function requireAdmin(s: Session) {
  if (s.role !== 'admin') throw new ApiError(403, 'forbidden', 'Operator only')
}

export class FinaleService {
  private store: FinStore
  private secret: string
  private now: () => Date
  constructor(store: FinStore, secret: string, now: () => Date = () => new Date()) {
    this.store = store
    this.secret = secret
    this.now = now
  }

  async storedConfig(): Promise<StoredFinaleConfig> {
    return (await this.store.getConfig()) ?? { version: 0, updatedAt: '', config: defaultFinaleConfig() }
  }
  private async cfg(): Promise<FinaleConfig> {
    return (await this.storedConfig()).config
  }
  private async audit(actor: string, action: string, detail: Record<string, unknown>) {
    await this.store.appendAudit({ at: this.now().toISOString(), actor, action, detail })
  }

  // ---- auth ----

  /** Wrong PINs are counted per source and the source pauses after cfg.loginMaxFailures in the window. The operator PIN always works. */
  async login(pin: string, source = 'unknown') {
    const cfg = await this.cfg()
    const windowMs = cfg.loginWindowMinutes * 60_000
    const now = this.now().getTime()
    const key = `src#${createHash('sha256').update(source).digest('hex').slice(0, 16)}`
    const f = await this.store.getLoginFailures(key)
    const cur = f && now - f.since < windowMs ? f : { since: now, count: 0 }
    const admin = await this.store.getAdminPinHash()
    const isAdmin = PIN_RE.test(pin) && !!admin && verifyPin(pin, admin)
    if (cur.count >= cfg.loginMaxFailures && !isAdmin) {
      throw new ApiError(429, 'too_many_tries', `Too many wrong PINs. Try again in ${Math.ceil((cur.since + windowMs - now) / 60000)} min, or ask the operator.`)
    }
    const exp = Math.floor(now / 1000) + cfg.sessionDays * 86400
    if (isAdmin) {
      await this.store.putLoginFailures(key, { since: now, count: 0 })
      return { token: signToken({ role: 'admin', sub: finSub('admin'), exp, key: pinKey(admin!) }, this.secret), role: 'admin' as const }
    }
    if (PIN_RE.test(pin)) {
      for (const j of await this.store.getJudges()) {
        if (verifyPin(pin, j.pinHash)) {
          const role = j.group === 'validator' ? ('validator' as const) : ('judge' as const)
          return { token: signToken({ role, sub: finSub(j.id), exp, key: pinKey(j.pinHash) }, this.secret), role, judge: publicJudge(j) }
        }
      }
    }
    await this.store.putLoginFailures(key, { since: cur.since, count: cur.count + 1 })
    throw new ApiError(401, 'bad_pin', 'Wrong PIN')
  }

  async checkSession(s: Session) {
    if (!s.sub.startsWith(SUB)) throw new ApiError(401, 'unauthorized', 'Please log in again')
    const id = s.sub.slice(SUB.length)
    const stored = s.role === 'admin'
      ? await this.store.getAdminPinHash()
      : (await this.store.getJudges()).find((j) => j.id === id && (j.group === 'validator') === (s.role === 'validator'))?.pinHash
    if (!stored || !s.key || pinKey(stored) !== s.key) throw new ApiError(401, 'unauthorized', 'Please log in again')
  }

  private me(s: Session, judges: FinJudge[]): FinJudge {
    const j = judges.find((x) => x.id === s.sub.slice(SUB.length))
    if (!j) throw new ApiError(401, 'unauthorized', 'Please log in again')
    return j
  }

  // ---- config ----

  publicConfig = async () => {
    const c = await this.cfg()
    return { eventName: c.eventName, title: c.title }
  }

  /** Operator: everything. Judges and validators: all criteria without weights, no tie-break rule. */
  async getConfig(s: Session) {
    const sc = await this.storedConfig()
    if (s.role === 'admin') return sc
    return { version: sc.version, updatedAt: sc.updatedAt, config: judgeView(sc.config) }
  }

  /** PUT /fin/admin/config. Changing criteria, weights, validator caps or finalists once sheets are submitted needs force. */
  async putConfig(s: Session, body: { config?: unknown; force?: unknown }) {
    requireAdmin(s)
    const { config, errors } = validateFinaleConfig(body.config)
    if (!config) throw new ApiError(400, 'bad_config', `${errors.length} problem${errors.length === 1 ? '' : 's'} in the configuration`, errors)
    const cur = await this.storedConfig()
    if (scoringChanged(cur.config, config)) {
      const submitted = (await this.store.listSheets()).filter((x) => x.status === 'submitted').length
      if (submitted > 0 && body.force !== true) {
        throw new ApiError(409, 'has_scores', `${submitted} submitted sheets exist; this change would alter their meaning. Send force: true to continue.`)
      }
    }
    const next = { version: cur.version + 1, updatedAt: this.now().toISOString(), config }
    await this.store.putConfig(next)
    await this.audit('admin', 'config_update', { version: next.version, force: body.force === true })
    return next
  }

  // ---- reads ----

  async state(s: Session) {
    const sc = await this.storedConfig()
    const cfg = sc.config
    const [judges, locked, absent] = await Promise.all([this.store.getJudges(), this.store.getLocked(), this.store.getAbsent()])
    const common = { configVersion: sc.version, serverTime: this.now().toISOString(), locked, deadline: cfg.deadline }
    if (s.role === 'admin') {
      const [sheets, notes, manualOrder] = await Promise.all([this.store.listSheets(), this.store.listNotes(), this.store.getManualOrder()])
      return { ...common, finalists: cfg.finalists, judges: judges.map(publicJudge), absent, sheets, notes, manualOrder, excluded: cfg.excluded }
    }
    const me = this.me(s, judges)
    const [sheets, notes] = await Promise.all([this.store.listSheets(), this.store.listNotes()])
    return {
      ...common, judge: publicJudge(me), absent: absent.includes(me.id), finalists: cfg.finalists,
      sheets: sheets.filter((x) => x.judgeId === me.id),
      // A validator sees and edits only their own notes. General judges see the label and two lines of the latest complete note per team.
      ...(me.group === 'validator' ? { notes: notes.filter((x) => x.judgeId === me.id) } : { facts: validatorFacts(notes) }),
    }
  }

  async results(s: Session) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const [judges, absent, sheets, notes, manual] = await Promise.all([
      this.store.getJudges(), this.store.getAbsent(), this.store.listSheets(), this.store.listNotes(), this.store.getManualOrder(),
    ])
    return { ...computeFinaleResults(cfg, judges.map(publicJudge), absent, sheets, notes, manual), locked: await this.store.getLocked() }
  }

  /** kind 'leaderboard' (one row per team) or 'sheets' (one row per judge and team, with notes). Operator only. */
  async exportCsv(s: Session, kind: string) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const judges = (await this.store.getJudges()).map(publicJudge)
    if (kind === 'sheets') return { filename: 'finale-sheets.csv', body: sheetsCsv(cfg, judges, await this.store.listSheets()) }
    if (kind !== 'leaderboard') throw new ApiError(404, 'not_found', 'Unknown export')
    const [absent, sheets, notes, manual] = await Promise.all([this.store.getAbsent(), this.store.listSheets(), this.store.listNotes(), this.store.getManualOrder()])
    return { filename: 'finale-leaderboard.csv', body: leaderboardCsv(cfg, computeFinaleResults(cfg, judges, absent, sheets, notes, manual), notes) }
  }

  // ---- judge writes ----

  /** PUT /fin/scores/{teamId}. The general judge's own sheet. */
  async saveScore(s: Session, teamId: string, body: Partial<SheetBody>): Promise<SheetRecord> {
    if (s.role !== 'judge') throw new ApiError(403, 'forbidden', 'Only general judges submit scores; use a correction')
    const [sc, judges] = await Promise.all([this.storedConfig(), this.store.getJudges()])
    const cfg = sc.config
    const me = this.me(s, judges)
    if (!cfg.finalists.some((f) => f.id === teamId)) throw new ApiError(404, 'unknown_team', `Unknown finalist ${teamId}`)
    await this.writable(cfg, me.id)
    const rec = this.validSheet(cfg, body)
    const cur = await this.store.getSheet(me.id, teamId)
    if (cur && rec.version <= cur.version) throw new ApiError(409, 'stale', 'A newer version of this sheet exists', cur)
    const out: SheetRecord = { ...rec, judgeId: me.id, teamId, updatedAt: this.now().toISOString() }
    await this.store.putSheet(out)
    return out
  }

  /** 423 when the round is locked, the deadline has passed, or the judge is marked absent. A refused write is never stored. */
  private async writable(cfg: FinaleConfig, judgeId: string) {
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'The Finale is locked. Not submitted.')
    if (cfg.deadline && this.now().getTime() > Date.parse(cfg.deadline)) throw new ApiError(423, 'deadline', 'The deadline has passed. Not submitted.')
    if ((await this.store.getAbsent()).includes(judgeId)) throw new ApiError(423, 'absent', 'You are marked absent. Not submitted.')
  }

  private validSheet(cfg: FinaleConfig, body: Partial<SheetBody>): SheetBody {
    const allowed = new Set(cfg.criteria.map((x) => x.key))
    if (typeof body.sheet !== 'object' || body.sheet === null || Array.isArray(body.sheet)) throw new ApiError(400, 'bad_sheet', 'sheet must be an object')
    const sheet: SheetBody['sheet'] = {}
    for (const [k, v] of Object.entries(body.sheet)) {
      if (!allowed.has(k)) throw new ApiError(400, 'bad_sheet', `Unknown criterion ${k}`)
      if (!isLevel(v)) throw new ApiError(400, 'bad_sheet', `${k} must be a level from 1 to 4`)
      sheet[k] = v
    }
    const note = body.note ?? ''
    if (typeof note !== 'string' || note.length > cfg.noteMaxLen) throw new ApiError(400, 'bad_note', `The note is at most ${cfg.noteMaxLen} characters`)
    if (typeof body.backupVideo !== 'boolean') throw new ApiError(400, 'bad_sheet', 'backupVideo must be true or false')
    if (body.status !== 'draft' && body.status !== 'submitted') throw new ApiError(400, 'bad_sheet', 'status must be draft or submitted')
    const version = body.version
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > MAX_VERSION) throw new ApiError(400, 'bad_sheet', 'version must be a whole number from 1')
    if (body.status === 'submitted' && !isComplete(cfg, sheet)) throw new ApiError(400, 'incomplete', 'Score every criterion before you submit')
    return { sheet, note, backupVideo: body.backupVideo, status: body.status, version }
  }

  /** PUT /fin/validator-notes/{teamId}: a validator's own note for a team (label + two lines). No score. */
  async saveNote(s: Session, teamId: string, body: Partial<ValidatorBody>): Promise<ValidatorNote> {
    if (s.role !== 'validator') throw new ApiError(403, 'forbidden', 'Only validators write validator notes')
    const [sc, judges] = await Promise.all([this.storedConfig(), this.store.getJudges()])
    const cfg = sc.config
    const me = this.me(s, judges)
    if (!cfg.finalists.some((f) => f.id === teamId)) throw new ApiError(404, 'unknown_team', `Unknown finalist ${teamId}`)
    await this.writable(cfg, me.id)
    const version = body.version
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > MAX_VERSION) throw new ApiError(400, 'bad_note', 'version must be a whole number from 1')
    const label = body.label ?? null
    if (label !== null && !LABELS.includes(label)) throw new ApiError(400, 'bad_note', 'label must be verified, partly, not_verified or empty')
    const lines = body.lines
    if (!Array.isArray(lines) || lines.length !== 2 || lines.some((l) => typeof l !== 'string' || l.length > LINE_MAX)) throw new ApiError(400, 'bad_note', `lines must be two texts of at most ${LINE_MAX} characters`)
    const rec: ValidatorNote = { teamId, judgeId: me.id, label, lines: [lines[0], lines[1]], version, updatedAt: this.now().toISOString() }
    const cur = await this.store.getNote(me.id, teamId)
    if (cur && version <= cur.version) throw new ApiError(409, 'stale', 'A newer version of this note exists', cur)
    await this.store.putNote(rec)
    return rec
  }

  // ---- operator ----

  /** Operator correction of one judge's sheet (for example the Live Demo cap after a backup video). Always submitted, always audited. */
  async correctScore(s: Session, judgeId: string, teamId: string, body: Partial<SheetBody> & { reason?: unknown }) {
    requireAdmin(s)
    const [cfg, judges] = await Promise.all([this.cfg(), this.store.getJudges()])
    const j = judges.find((x) => x.id === judgeId)
    if (!j) throw new ApiError(404, 'unknown_judge', `Unknown judge ${judgeId}`)
    if (j.group !== 'general') throw new ApiError(400, 'bad_judge', 'Validators have no sheets')
    if (!cfg.finalists.some((f) => f.id === teamId)) throw new ApiError(404, 'unknown_team', `Unknown finalist ${teamId}`)
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    if (!reason) throw new ApiError(400, 'reason_required', 'Give a reason for the correction')
    const cur = await this.store.getSheet(judgeId, teamId)
    const rec = this.validSheet(cfg, { ...body, status: 'submitted', version: (cur?.version ?? 0) + 1 })
    const out: SheetRecord = { ...rec, judgeId, teamId, updatedAt: this.now().toISOString() }
    await this.store.putSheet(out)
    await this.audit('admin', 'correct_score', { judgeId, teamId, reason, before: cur?.sheet ?? null, after: out.sheet })
    return out
  }

  async setLocked(s: Session, locked: boolean, force = false) {
    requireAdmin(s)
    if (locked && !force) {
      const r = await this.results(s)
      if (r.provisional || r.notesMissing.length || r.labelsDiffer.length) {
        throw new ApiError(409, 'incomplete', `${r.expected - r.submitted} sheets and ${r.notesMissing.length} validator notes are still missing, ${r.labelsDiffer.length} teams have validator labels that differ. Send force: true to lock anyway.`)
      }
    }
    await this.store.setLocked(locked)
    await this.audit('admin', locked ? 'lock' : 'unlock', { force })
    return { locked }
  }

  /** Conflict of interest: the judge does not score the team. Stored in the config (version + 1), audited, refused after the lock. */
  async setExcluded(s: Session, judgeId: string, teamId: string, excluded: boolean, reason: unknown) {
    requireAdmin(s)
    const [sc, judges] = await Promise.all([this.storedConfig(), this.store.getJudges()])
    if (!judges.some((j) => j.id === judgeId && j.group === 'general')) throw new ApiError(404, 'unknown_judge', `Unknown general judge ${judgeId}`)
    if (!sc.config.finalists.some((f) => f.id === teamId)) throw new ApiError(404, 'unknown_team', `Unknown finalist ${teamId}`)
    if (await this.store.getLocked()) throw new ApiError(423, 'locked', 'The Finale is locked. Unlock it first.')
    const why = typeof reason === 'string' ? reason.trim() : ''
    if (excluded && !why) throw new ApiError(400, 'reason_required', 'Give a reason for the exclusion')
    const rest = sc.config.excluded.filter((e) => !(e.judgeId === judgeId && e.teamId === teamId))
    const config = { ...sc.config, excluded: excluded ? [...rest, { judgeId, teamId }] : rest }
    await this.store.putConfig({ version: sc.version + 1, updatedAt: this.now().toISOString(), config })
    await this.audit('admin', excluded ? 'exclude_judge' : 'include_judge', { judgeId, teamId, reason: why })
    return { judgeId, teamId, excluded }
  }

  async setAbsent(s: Session, judgeId: string, absent: boolean) {
    requireAdmin(s)
    if (!(await this.store.getJudges()).some((j) => j.id === judgeId)) throw new ApiError(404, 'unknown_judge', `Unknown judge ${judgeId}`)
    await this.store.setAbsent(judgeId, absent)
    await this.audit('admin', 'absent', { judgeId, absent })
    return { judgeId, absent }
  }

  /** The operator's own order for teams still tied after the configured tie-break steps (best first). */
  async putManualOrder(s: Session, ids: unknown) {
    requireAdmin(s)
    const cfg = await this.cfg()
    if (!Array.isArray(ids) || ids.some((i) => !cfg.finalists.some((f) => f.id === i)) || new Set(ids).size !== ids.length) {
      throw new ApiError(400, 'bad_order', 'order must list distinct finalist ids')
    }
    await this.store.putManualOrder(ids.map(String))
    await this.audit('admin', 'manual_order', { ids })
    return { order: ids }
  }

  async listAudit(s: Session) {
    requireAdmin(s)
    return (await this.store.listAudit()).sort((a, b) => b.at.localeCompare(a.at))
  }
}
