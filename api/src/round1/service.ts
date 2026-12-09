// Server rules for Round 1 async judging. Pure apart from the R1Store, so it is tested without AWS.
// Everything event-specific (rubric, categories, stages, limits, texts) comes from the stored
// configuration (web/src/round1/domain/config.ts), never from literals here. See ADR 0013.

import { createHash, randomInt } from 'node:crypto'
import { conflictsIn, planAssignments } from '../../../web/src/round1/domain/assignment'
import {
  deadlineLocks, changedSections, withFeedbackDefaults, publicConfig, scoringChanged, validateConfig, withDefaults, type PublicConfig, type StoredConfig,
} from '../../../web/src/round1/domain/config'
import { defaultConfig, type Round1Config, type StageConfig } from '../../../web/src/round1/domain/defaults'
import { orderForJudge } from '../../../web/src/round1/domain/judgeOrder'
import { feedbackCsv, round1Csv } from '../../../web/src/round1/domain/exportCsv'
import { computeResults } from '../../../web/src/round1/domain/results'
import { isCompleteSheet, isLevel } from '../../../web/src/round1/domain/rubric'
import { computeStatus, type Status } from '../../../web/src/round1/domain/status'
import { fmt } from '../../../web/src/round1/domain/text'
import type { AppFeedback, AssignmentPlan, Assignments, Entry, Fact, Judge, Sheet, StoredSheet } from '../../../web/src/round1/domain/types'
import { verifyGoogleIdToken, googleKeys, type GoogleKeys } from './google'
import { hashPin, pinKey, signToken, verifyPin, type Session } from '../auth'
import { ApiError, CORRECTION_STEP } from '../service'
import type { R1Judge, R1Store } from './store'

// Technical constants (not event settings): structural limits of ids and stored text, the version cap
// that keeps the sheet-version counter an exact integer, and the PIN shapes the login accepts.
const MAX_VERSION = 1_000_000_000
const MAX_ID = 40
const MAX_NAME = 80
const MAX_TITLE = 120
const MAX_K = 20
/** Any PIN (judge or operator) is 4 to 8 digits; the judge PIN length actually issued is limits.pinLength. */
const PIN_RE = /^\d{4,8}$/
const DEFAULT_GLOBAL_MAX_FAILURES = 500

const publicJudge = ({ id, name, title, affiliation }: R1Judge): Judge => ({ id, name, title, affiliation })

export interface StageStatus { id: string; name: string; open: boolean; locked: boolean; cutN: number; kPerEntry: number }

const MAX_FEEDBACK_PER_JUDGE = 500

export class Round1Service {
  private store: R1Store
  private secret: string
  private now: () => Date

  private google: { clientId: string; domain: string; keys: GoogleKeys }

  /** google: defaults from the environment (GOOGLE_CLIENT_ID, GOOGLE_ALLOWED_DOMAIN); the stored configuration's sso section wins when set. */
  constructor(store: R1Store, secret: string, now: () => Date = () => new Date(), google: { clientId?: string; domain?: string; keys?: GoogleKeys } = {}) {
    this.store = store
    this.secret = secret
    this.now = now
    this.google = { clientId: google.clientId ?? '', domain: google.domain ?? '', keys: google.keys ?? googleKeys }
  }

  /** POST /r1/login/google { credential }: a verified Google account of the allowed domain gets the operator session. */
  async loginGoogle(credential: unknown) {
    const cfg = await this.cfg()
    const clientId = cfg.sso.clientId || this.google.clientId
    if (!clientId) throw new ApiError(403, 'sso_off', 'Google sign-in is not set up')
    const { email } = await verifyGoogleIdToken(credential, { clientId, domain: cfg.sso.allowedDomain || this.google.domain, now: this.now().getTime(), keys: this.google.keys })
    const admin = await this.store.getAdminPinHash()
    if (!admin) throw new ApiError(401, 'sso_failed', 'Google sign-in failed')
    const exp = Math.floor(this.now().getTime() / 1000) + cfg.limits.sessionDays * 86400
    await this.audit('sso_login', { email })
    return { token: signToken({ role: 'admin', sub: 'admin', exp, key: pinKey(admin) }, this.secret), role: 'admin' as const }
  }

  // ---- configuration ----

  /** The stored configuration, or the seed defaults while nothing is stored. */
  async storedConfig(): Promise<StoredConfig> {
    const s = await this.store.getConfig()
    if (!s) return { version: 0, updatedAt: '', config: defaultConfig() }
    // A configuration stored before newer keys existed: fill every missing key (texts included) from the defaults.
    return { ...s, config: withDefaults(withFeedbackDefaults(s.config)) }
  }

  private async cfg(): Promise<Round1Config> {
    return (await this.storedConfig()).config
  }

  /** GET /r1/public-config: what the login screen shows. No PIN needed. */
  async publicConfig(): Promise<PublicConfig> {
    return publicConfig(await this.cfg(), this.google.clientId)
  }

  /** GET /r1/config: the whole configuration, for any logged-in role. */
  async getConfig(): Promise<StoredConfig> {
    return this.storedConfig()
  }

  /**
   * PUT /r1/admin/config. Wording, labels, dates, categories, limits and timing can always change.
   * Changing the rubric's criteria (keys, order, points) or the stages needs force once submitted sheets exist.
   */
  async putConfig(s: Session, body: { config?: unknown; force?: unknown }): Promise<StoredConfig> {
    requireAdmin(s)
    const { config, errors } = validateConfig(body.config)
    if (!config) throw new ApiError(400, 'bad_config', `${errors.length} problem${errors.length === 1 ? '' : 's'} in the configuration`, errors)
    const cur = await this.storedConfig()
    const [entries, sheets] = await Promise.all([this.store.getEntries(), this.sheets()])
    const unknown = [...new Set(entries.map((e) => e.category))].filter((c) => !config.categories.some((x) => x.id === c))
    if (unknown.length) throw new ApiError(400, 'category_in_use', `Entries still use the categories ${unknown.join(', ')}; import entries without them first`)
    if (scoringChanged(cur.config, config)) {
      const submitted = sheets.filter((x) => x.status === 'submitted').length
      if (submitted > 0 && body.force !== true) {
        throw new ApiError(409, 'has_scores', `${submitted} submitted sheets exist; changing the rubric, k or the stages would change their meaning. Send force: true to continue.`)
      }
      if (JSON.stringify(cur.config.stages) !== JSON.stringify(config.stages)) {
        for (const st of cur.config.stages.slice(1)) {
          if (await this.store.getOpened(st.id)) throw new ApiError(409, 'stage_open', 'A later stage is already open; reset the event data before changing the stages')
        }
      }
    }
    const next: StoredConfig = { version: cur.version + 1, updatedAt: this.now().toISOString(), config }
    await this.store.putConfig(next)
    const sections = changedSections(cur.config, config)
    await this.audit('config_update', {
      version: next.version, sections, force: body.force === true,
      before: Object.fromEntries(sections.map((k) => [k, cur.config[k as keyof Round1Config]])),
      after: Object.fromEntries(sections.map((k) => [k, config[k as keyof Round1Config]])),
    })
    return next
  }

  // ---- auth ----

  /**
   * Wrong PINs are counted per source (the client IP) and, as a much higher backstop, for everyone.
   * One device or one IP cannot pause the other judges. The operator PIN always works and clears both counters.
   * shortcut: judges behind one shared NAT share a source counter; raise limits.loginMaxFailures if that bites.
   */
  async login(pin: string, source = 'unknown') {
    const cfg = await this.cfg()
    const windowMs = cfg.limits.loginWindowMinutes * 60_000
    const now = this.now().getTime()
    const srcKey = `src#${createHash('sha256').update(source).digest('hex').slice(0, 16)}`
    const globalMax = cfg.limits.loginGlobalMaxFailures ?? DEFAULT_GLOBAL_MAX_FAILURES
    const openOf = async (key: string) => {
      const f = await this.store.getLoginFailures(key)
      return f && now - f.since < windowMs ? f : { since: now, count: 0 }
    }
    const src = await openOf(srcKey)
    const glob = await openOf('global')
    const locked = src.count >= cfg.limits.loginMaxFailures ? src : glob.count >= globalMax ? glob : null
    if (locked) {
      const admin = await this.store.getAdminPinHash()
      if (PIN_RE.test(pin) && admin && cfg.sso.operatorPinEnabled && verifyPin(pin, admin)) {
        await this.store.putLoginFailures(srcKey, { since: now, count: 0 })
        await this.store.putLoginFailures('global', { since: now, count: 0 })
        return this.checkPin(pin, cfg)
      }
      const minutes = Math.ceil((locked.since + windowMs - now) / 60000)
      throw new ApiError(429, 'too_many_tries', `Too many wrong PINs. Try again in ${minutes} min, or ask the operator.`)
    }
    try {
      return await this.checkPin(pin, cfg)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'bad_pin') {
        await this.store.putLoginFailures(srcKey, { since: src.since, count: src.count + 1 })
        await this.store.putLoginFailures('global', { since: glob.since, count: glob.count + 1 })
      }
      throw e
    }
  }

  private async checkPin(pin: string, cfg: Round1Config) {
    if (!PIN_RE.test(pin)) throw new ApiError(401, 'bad_pin', 'Wrong PIN')
    const exp = Math.floor(this.now().getTime() / 1000) + cfg.limits.sessionDays * 86400
    const admin = await this.store.getAdminPinHash()
    if (admin && cfg.sso.operatorPinEnabled && verifyPin(pin, admin)) {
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

  // ---- stages ----

  private stageOf(cfg: Round1Config, stageId: string): { stage: StageConfig; index: number } {
    const index = cfg.stages.findIndex((x) => x.id === stageId)
    if (index < 0) throw new ApiError(404, 'unknown_stage', `Unknown stage ${stageId}`)
    return { stage: cfg.stages[index], index }
  }

  /** Entries taking part in a stage: every imported entry for the first, the frozen shortlist for later ones. */
  private async stageEntries(cfg: Round1Config, stageId: string): Promise<Entry[] | undefined> {
    const { index } = this.stageOf(cfg, stageId)
    const all = await this.store.getEntries()
    if (index === 0) return all
    const opened = await this.store.getOpened(stageId)
    return opened ? opened.map((id) => all.find((e) => e.id === id)).filter((e): e is Entry => e !== undefined) : undefined
  }

  /** Context of an open stage; 409 stage_not_open otherwise. */
  private async open(cfg: Round1Config, stageId: string) {
    const { stage, index } = this.stageOf(cfg, stageId)
    const entries = await this.stageEntries(cfg, stageId)
    if (!entries) throw new ApiError(409, 'stage_not_open', `${stage.name} is not open yet`)
    return { stage, index, entries }
  }

  async stages(): Promise<StageStatus[]> {
    const cfg = await this.cfg()
    return Promise.all(cfg.stages.map(async (st, i) => ({
      id: st.id, name: st.name, cutN: st.cutN, kPerEntry: st.kPerEntry,
      open: i === 0 || (await this.store.getOpened(st.id)) !== undefined,
      locked: await this.store.getLocked(st.id),
    })))
  }

  private lockedError(stage: StageConfig, cfg: Round1Config) {
    return new ApiError(423, 'locked', fmt(cfg.texts.lockedBanner, { stage: stage.name }))
  }

  // ---- reads ----

  /** Sheets of the current event data (a sheet written while a reset was deleting carries the old epoch). */
  private async sheets(stageId?: string): Promise<StoredSheet[]> {
    const [all, epoch] = await Promise.all([this.store.listSheets(), this.store.getEpoch()])
    return all.filter((x) => (x.epoch === undefined || x.epoch === epoch) && (stageId === undefined || x.stageId === stageId))
  }

  private async assignments(stage: StageConfig): Promise<{ assignments: Assignments; k: number }> {
    return (await this.store.getAssignments(stage.id)) ?? { assignments: {}, k: stage.kPerEntry }
  }

  async state(s: Session, stageId: string) {
    const [sc, stages] = await Promise.all([this.storedConfig(), this.stages()])
    const cfg = sc.config
    const { stage, entries } = await this.open(cfg, stageId)
    const [judges, { assignments }, sheets, absent, locked, epoch] = await Promise.all([
      this.store.getJudges(), this.assignments(stage), this.sheets(stageId), this.store.getAbsent(), this.store.getLocked(stageId), this.store.getEpoch(),
    ])
    const common = { stageId, stages, locked, epoch, serverTime: this.now().toISOString(), configVersion: sc.version }
    if (s.role === 'judge') {
      const me = judges.find((j) => j.id === s.sub)
      if (!me) throw new ApiError(401, 'unauthorized', 'Please log in again')
      // An absent judge (the ETA Internal Judge tester) is on no assignment and scores nothing; it may open every entry read-only.
      // Same view as a judge (facts yes, notes never). Assignments, results and counts are not touched. Saving stays refused.
      const isAbsent = absent.includes(me.id)
      return {
        ...common,
        judge: publicJudge(me),
        entries: orderForJudge(entries.filter((e) => isAbsent || (assignments[e.id] ?? []).includes(me.id)), me.id, cfg.home.judgeOrder).map((e) => forJudge(cfg, e)),
        sheets: sheets.filter((x) => x.judgeId === me.id),
        absent: isAbsent,
      }
    }
    return { ...common, judges: judges.map(publicJudge), entries, assignments, sheets, absent, notes: await this.noteMap(entries) }
  }

  /** Results of a stage: ranking, cut line, the shortlist (null while a tie across the cut line is unresolved). */
  async results(s: Session, stageId: string) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    const [{ assignments }, sheets, resolution] = await Promise.all([this.assignments(stage), this.sheets(stageId), this.store.getResolution(stageId)])
    return computeResults(cfg.rubric, entries, assignments, sheets, stage.cutN, resolution ?? [])
  }

  async exportCsv(s: Session, stageId: string) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    const [judges, { assignments }, sheets, resolution] = await Promise.all([this.store.getJudges(), this.assignments(stage), this.sheets(stageId), this.store.getResolution(stageId)])
    const results = computeResults(cfg.rubric, entries, assignments, sheets, stage.cutN, resolution ?? [])
    return { filename: cfg.csv.filename, body: round1Csv(cfg.csv, cfg.rubric, entries, judges.map(publicJudge), assignments, sheets, results, cfg.teamFeedback.enabled, await this.noteMapIfAny(entries)) }
  }

  /** Operator-only screening notes of these entries (only entries that have one). Never put this in a judge reply. */
  private async noteMap(entries: Entry[]): Promise<Record<string, string>> {
    const all = await this.store.getNotes()
    return Object.fromEntries(entries.filter((e) => all[e.id]).map((e) => [e.id, all[e.id]]))
  }

  /** For the CSV: the notes, or undefined when none exist (then no column, so the file stays as before). */
  private async noteMapIfAny(entries: Entry[]) {
    const n = await this.noteMap(entries)
    return Object.keys(n).length ? n : undefined
  }

  /**
   * PUT /r1/admin/notes { notes: { entryId: text } }: set (or with '' clear) screening notes. Touches nothing else:
   * no PINs, assignments, sheets or entries change. Unknown entry ids are refused.
   */
  async putNotes(s: Session, body: { notes?: unknown }) {
    requireAdmin(s)
    const raw = body.notes
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ApiError(400, 'bad_notes', 'notes must be an object of entryId: text')
    const ids = new Set((await this.store.getEntries()).map((e) => e.id))
    const next = { ...(await this.store.getNotes()) }
    for (const [id, v] of Object.entries(raw)) {
      if (!ids.has(id)) throw new ApiError(400, 'bad_notes', `Unknown entry ${id}`)
      const t = noteOf(v, `notes.${id}`)
      if (t) next[id] = t
      else delete next[id]
    }
    await this.store.putNotes(next)
    await this.audit('notes', { entries: Object.keys(raw).length })
    return { notes: Object.keys(next).length }
  }

  /**
   * PUT /r1/admin/facts { facts: { entryId: [{label, value}] } }: set (or with [] clear) the Quick facts of existing entries.
   * Touches only entry.facts: no PINs, assignments or sheets change.
   */
  async putFacts(s: Session, body: { facts?: unknown }) {
    requireAdmin(s)
    const raw = body.facts
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new ApiError(400, 'bad_facts', 'facts must be an object of entryId: [{label, value}]')
    const cfg = await this.cfg()
    const entries = await this.store.getEntries()
    const next = entries.map((e) => ({ ...e }))
    for (const [id, v] of Object.entries(raw)) {
      const e = next.find((x) => x.id === id)
      if (!e) throw new ApiError(400, 'bad_facts', `Unknown entry ${id}`)
      const f = validateFacts(cfg, v, `facts.${id}`)
      if (f) e.facts = f
      else delete e.facts
    }
    await this.store.putRoster(next, await this.store.getJudges())
    await this.audit('facts', { entries: Object.keys(raw).length })
    return { entries: Object.keys(raw).length }
  }

  /**
   * GET /r1/admin/status/{stage}: the numbers for the operator's Status tab. Operator only.
   * No PINs or PIN hashes, no screening notes, no screening rank. Wrong-PIN sources are shown by their hashed id.
   */
  async status(s: Session, stageId: string): Promise<Status> {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    const [judges, { assignments }, sheets, absent, locked, resolution, appFeedback, failures] = await Promise.all([
      this.store.getJudges(), this.assignments(stage), this.sheets(stageId), this.store.getAbsent(), this.store.getLocked(stageId),
      this.store.getResolution(stageId), this.store.listFeedback(), this.store.listLoginFailures(),
    ])
    return computeStatus({
      config: cfg, stage: { id: stage.id, name: stage.name, locked, cutN: stage.cutN }, now: this.now(), entries, judges: judges.map(publicJudge), assignments, sheets, absent,
      results: computeResults(cfg.rubric, entries, assignments, sheets, stage.cutN, resolution ?? []), appFeedback, failures,
    })
  }

  async listAudit(s: Session) {
    requireAdmin(s)
    return this.store.listAudit()
  }

  // ---- judge writes ----

  async saveScore(s: Session, stageId: string, entryId: string, input: Sheet & { epoch?: string | null }): Promise<StoredSheet> {
    if (s.role !== 'judge') throw new ApiError(403, 'forbidden', 'Only judges submit scores; use a correction')
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    const [judges, { assignments }] = await Promise.all([this.store.getJudges(), this.assignments(stage)])
    const judge = judges.find((j) => j.id === s.sub)
    if (!judge || !entries.some((e) => e.id === entryId)) throw new ApiError(404, 'not_found', 'Unknown judge or entry')
    validate(cfg, input)
    if (!(assignments[entryId] ?? []).includes(judge.id)) throw new ApiError(403, 'not_assigned', 'This entry is not assigned to you')
    if ((await this.store.getLocked(stageId)) || deadlineLocks(cfg, this.now().getTime(), judge.id)) throw this.lockedError(stage, cfg)
    const epoch = await this.store.getEpoch()
    if (input.epoch !== undefined && input.epoch !== epoch) {
      throw new ApiError(409, 'epoch_changed', 'The event data was reset; this sheet belongs to the old data')
    }
    if ((await this.store.getAbsent()).includes(judge.id)) throw new ApiError(423, 'absent', cfg.texts.absentBanner)
    const stored = await this.store.getSheet(stageId, judge.id, entryId)
    const prev = stored && (stored.epoch === undefined || stored.epoch === epoch) ? stored : undefined
    if (prev && input.version <= prev.version) throw new ApiError(409, 'stale', 'A newer version is already saved', prev)
    const next: StoredSheet = {
      stageId, judgeId: judge.id, entryId, sheet: input.sheet, note: input.note, feedback: feedbackOf(cfg, input, prev), status: input.status,
      version: input.version, updatedAt: this.now().toISOString(), epoch,
    }
    await this.store.putSheet(next)
    // A Lock landing between the check and the write: put the old sheet back and refuse.
    if (await this.store.getLocked(stageId)) {
      if (prev) await this.store.putSheet(prev)
      throw this.lockedError(stage, cfg)
    }
    return next
  }

  // ---- operator ----

  /**
   * Replace entries and judges. Judges get new random PINs (limits.pinLength digits), returned once (only
   * salted hashes are stored). Assignments of every stage are cleared. Refused once sheets are submitted,
   * unless force, and refused while a later stage is open.
   */
  async importRoster(s: Session, body: { entries?: unknown; judges?: unknown; force?: unknown; keepJudges?: unknown }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const keep = body.keepJudges === true
    if (keep && body.judges !== undefined) throw new ApiError(400, 'bad_import', 'keepJudges cannot be combined with judges')
    const { entries, notes: importedNotes } = validateEntries(cfg, body.entries)
    const judges = keep ? [] : validateJudges(cfg, body.judges)
    if (await this.store.getLocked(cfg.stages[0].id)) throw this.lockedError(cfg.stages[0], cfg)
    for (const st of cfg.stages.slice(1)) {
      if (await this.store.getOpened(st.id)) throw new ApiError(409, 'stage_open', `${st.name} is already open; reset the event data to import again`)
    }
    const existing = (await this.sheets()).filter((x) => x.status === 'submitted').length
    if (existing > 0 && !keep && body.force !== true) {
      throw new ApiError(409, 'has_scores', `${existing} submitted sheets exist; importing would orphan them. Send force: true to continue.`)
    }
    if (keep) {
      // Teams only: judges, PINs and absent marks stay. Assignments are cleared, so assign again.
      const kept = await this.store.getJudges()
      if (!kept.length) throw new ApiError(409, 'no_judges', 'No judges to keep; import with judges first')
      await this.store.putRoster(entries, kept)
      await this.keepNotes(entries, importedNotes)
      for (const st of cfg.stages) await this.store.putAssignments(st.id, { assignments: {}, k: st.kPerEntry })
      // Scores for teams that are still in the list stay; only scores of removed teams are orphaned.
      const ids = new Set(entries.map((e) => e.id))
      for (const x of await this.store.listSheets()) if (!ids.has(x.entryId)) await this.store.putSheet({ ...x, epoch: '__orphaned__' })
      await this.audit('import', { entries: entries.length, judges: kept.length, keepJudges: true })
      return { entries: entries.length, judges: [] as { id: string; name: string; pin: string }[], keptJudges: kept.length }
    }
    const admin = await this.store.getAdminPinHash()
    const lo = 10 ** (cfg.limits.pinLength - 1)
    const newPin = () => String(randomInt(lo, lo * 10))
    const pins = new Set<string>()
    const accounts: R1Judge[] = []
    const issued: { id: string; name: string; pin: string }[] = []
    for (const j of judges) {
      let pin = newPin()
      while (pins.has(pin) || (admin && verifyPin(pin, admin))) pin = newPin()
      pins.add(pin)
      accounts.push({ ...j, pinHash: hashPin(pin) })
      issued.push({ id: j.id, name: j.name, pin })
    }
    await this.store.putRoster(entries, accounts)
    await this.keepNotes(entries, importedNotes)
    for (const st of cfg.stages) await this.store.putAssignments(st.id, { assignments: {}, k: st.kPerEntry })
    for (const x of await this.store.listSheets()) await this.store.putSheet({ ...x, epoch: '__orphaned__' })
    for (const id of await this.store.getAbsent()) await this.store.setAbsent(id, false)
    await this.audit('import', { entries: entries.length, judges: judges.length })
    return { entries: entries.length, judges: issued }
  }

  async autoAssign(s: Session, stageId: string, body: { k?: unknown; dryRun?: unknown }): Promise<AssignmentPlan & { k: number; dryRun: boolean }> {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    const k = body.k === undefined ? (await this.assignments(stage)).k : body.k
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > MAX_K) throw new ApiError(400, 'bad_k', `k must be a whole number from 1 to ${MAX_K}`)
    if (await this.store.getLocked(stageId)) throw this.lockedError(stage, cfg)
    const [judges, absent, current, sheets] = await Promise.all([this.store.getJudges(), this.store.getAbsent(), this.assignments(stage), this.sheets(stageId)])
    // Work already submitted stays where it is; everything else is planned again.
    const done = new Set(sheets.filter((x) => x.status === 'submitted').map((x) => `${x.judgeId}#${x.entryId}`))
    const keep: Assignments = {}
    for (const e of entries) keep[e.id] = (current.assignments[e.id] ?? []).filter((id) => done.has(`${id}#${e.id}`))
    const plan = planAssignments({
      rule: cfg.conflictRule, entries, judges: judges.filter((j) => !absent.includes(j.id)).map(publicJudge), k, keep,
      movable: (entryId, judgeId) => !done.has(`${judgeId}#${entryId}`),
    })
    const dryRun = body.dryRun === true
    if (!dryRun) {
      await this.store.putAssignments(stageId, { assignments: plan.assignments, k })
      await this.audit('assign', { stage: stageId, k, problems: plan.problems.length })
    }
    return { ...plan, k, dryRun }
  }

  async setAssignment(s: Session, stageId: string, entryId: string, body: { judgeIds?: unknown }) {
    requireAdmin(s)
    const ids = body.judgeIds
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string') || new Set(ids).size !== ids.length) {
      throw new ApiError(400, 'bad_assignment', 'judgeIds must be a list of distinct judge ids')
    }
    const judgeIds = ids as string[]
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    if (await this.store.getLocked(stageId)) throw this.lockedError(stage, cfg)
    const [judges, cur, sheets] = await Promise.all([this.store.getJudges(), this.assignments(stage), this.sheets(stageId)])
    const entry = entries.find((e) => e.id === entryId)
    if (!entry) throw new ApiError(404, 'not_found', 'Unknown entry')
    const unknown = judgeIds.filter((id) => !judges.some((j) => j.id === id))
    if (unknown.length) throw new ApiError(400, 'unknown_judge', `Unknown judge: ${unknown.join(', ')}`)
    const conflicts = conflictsIn(cfg.conflictRule, entry, judgeIds, judges.map(publicJudge))
    if (conflicts.length) throw new ApiError(409, 'conflict', `Conflict of interest: ${conflicts.join(', ')} is from ${entry[cfg.conflictRule.entryField]}`)
    const dropped = (cur.assignments[entryId] ?? []).filter((id) => !judgeIds.includes(id))
    const withSheet = dropped.filter((id) => sheets.some((x) => x.judgeId === id && x.entryId === entryId && x.status === 'submitted'))
    if (withSheet.length) throw new ApiError(409, 'has_sheet', `${withSheet.join(', ')} already submitted this entry; use a correction instead`)
    await this.store.putAssignments(stageId, { assignments: { ...cur.assignments, [entryId]: judgeIds }, k: cur.k })
    await this.audit('assign_entry', { stage: stageId, entryId, judgeIds })
    const warnings = judgeIds.length < cur.k ? [`Entry has ${judgeIds.length} judges, below k=${cur.k}`] : []
    return { entryId, judgeIds, warnings }
  }

  /**
   * Mark a judge absent: their unsubmitted entries move to other judges in every open, unlocked stage
   * (balanced, conflict-free). Their submitted sheets stay and count. Bringing them back moves nothing.
   */
  async setJudgeAbsent(s: Session, judgeId: string, absent: boolean) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const [judges, absentNow, stages] = await Promise.all([this.store.getJudges(), this.store.getAbsent(), this.stages()])
    if (!judges.some((j) => j.id === judgeId)) throw new ApiError(404, 'not_found', 'Unknown judge')
    const live = stages.filter((st) => st.open && !st.locked)
    if (absent && live.length === 0) throw this.lockedError(cfg.stages[0], cfg)
    await this.store.setAbsent(judgeId, absent)
    const problems: AssignmentPlan['problems'] = []
    const assignments: Record<string, Assignments> = {}
    if (absent && !absentNow.includes(judgeId)) {
      for (const st of live) {
        const stage = this.stageOf(cfg, st.id).stage
        const entries = (await this.stageEntries(cfg, st.id)) ?? []
        const [cur, sheets] = await Promise.all([this.assignments(stage), this.sheets(st.id)])
        const done = new Set(sheets.filter((x) => x.status === 'submitted').map((x) => `${x.judgeId}#${x.entryId}`))
        const keep: Assignments = {}
        for (const e of entries) keep[e.id] = (cur.assignments[e.id] ?? []).filter((id) => id !== judgeId || done.has(`${id}#${e.id}`))
        // Entries are topped back up to the size they had, so a manual override keeps its width.
        const plan = planAssignments({
          rule: cfg.conflictRule, entries, judges: judges.filter((j) => j.id !== judgeId && !absentNow.includes(j.id)).map(publicJudge), k: cur.k, keep,
          movable: (entryId, jId) => !done.has(`${jId}#${entryId}`),
        })
        await this.store.putAssignments(st.id, { assignments: plan.assignments, k: cur.k })
        assignments[st.id] = plan.assignments
        problems.push(...plan.problems)
      }
    }
    await this.audit(absent ? 'absent' : 'present', { judgeId })
    return { absent: await this.store.getAbsent(), assignments, problems }
  }

  async setLocked(s: Session, stageId: string, locked: boolean) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { index } = this.stageOf(cfg, stageId)
    await this.open(cfg, stageId)
    const next = cfg.stages[index + 1]
    if (!locked && next && (await this.store.getOpened(next.id))) {
      throw new ApiError(409, 'next_stage_open', `${next.name} is already open, so this stage cannot be unlocked`)
    }
    await this.store.setLocked(stageId, locked)
    await this.audit(locked ? 'lock' : 'unlock', { stage: stageId })
    return { locked }
  }

  /**
   * The operator's pick among entries tied across a stage's cut line: exactly `slots` of the tied entries
   * go on. Refused once the next stage is open.
   */
  async resolveTie(s: Session, stageId: string, body: { keep?: unknown }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { index } = this.stageOf(cfg, stageId)
    const next = cfg.stages[index + 1]
    if (next && (await this.store.getOpened(next.id))) throw new ApiError(409, 'next_stage_open', `${next.name} is already open`)
    const r = await this.results(s, stageId)
    if (r.cutLine.tiedAcrossCut.length === 0) throw new ApiError(409, 'no_tie', 'No tie across the cut line')
    const keep = body.keep
    if (!Array.isArray(keep) || keep.length !== r.cutLine.slots || new Set(keep).size !== keep.length || keep.some((id) => !r.cutLine.tiedAcrossCut.includes(id as string))) {
      throw new ApiError(400, 'bad_resolution', `Pick exactly ${r.cutLine.slots} of: ${r.cutLine.tiedAcrossCut.join(', ')}`)
    }
    await this.store.putResolution(stageId, keep as string[])
    await this.audit('resolve_tie', { stage: stageId, tied: r.cutLine.tiedAcrossCut, keep })
    return this.results(s, stageId)
  }

  /**
   * Open a later stage: the previous stage must be locked and its cut line free of an unresolved tie.
   * The shortlist is frozen at this moment. Entries still incomplete in the previous stage need force.
   */
  async openStage(s: Session, stageId: string, body: { force?: unknown }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const { stage, index } = this.stageOf(cfg, stageId)
    if (index === 0) throw new ApiError(409, 'first_stage', 'The first stage is always open')
    if (await this.store.getOpened(stageId)) throw new ApiError(409, 'already_open', `${stage.name} is already open`)
    const prev = cfg.stages[index - 1]
    if (!(await this.store.getLocked(prev.id))) throw new ApiError(409, 'previous_not_locked', `Lock ${prev.name} first`)
    const r = await this.results(s, prev.id)
    if (r.shortlist === null) {
      throw new ApiError(409, 'tie_unresolved', `Entries are tied across the ${prev.name} cut line; resolve the tie first`, r.cutLine)
    }
    if (r.incomplete.length > 0 && body.force !== true) {
      throw new ApiError(409, 'incomplete_entries', `${r.incomplete.length} entries in ${prev.name} are incomplete and cannot be shortlisted. Send force: true to continue without them.`)
    }
    if (r.shortlist.length === 0) throw new ApiError(409, 'empty_shortlist', 'Nothing to shortlist yet')
    await this.store.putOpened(stageId, r.shortlist)
    await this.audit('open_stage', { stage: stageId, from: prev.id, shortlist: r.shortlist, incomplete: r.incomplete.length, force: body.force === true })
    return { stageId, shortlist: r.shortlist }
  }

  /** Operator correction, always with a reason in the audit log. Allowed after the lock. */
  async correctScore(s: Session, stageId: string, judgeId: string, entryId: string, input: Omit<Sheet, 'version'> & { reason?: unknown }) {
    requireAdmin(s)
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    if (!reason) throw new ApiError(400, 'reason_required', 'A reason is required')
    const cfg = await this.cfg()
    const { stage, entries } = await this.open(cfg, stageId)
    validate(cfg, { ...input, version: 0 })
    const [judges, { assignments }, epoch] = await Promise.all([this.store.getJudges(), this.assignments(stage), this.store.getEpoch()])
    if (!judges.some((j) => j.id === judgeId) || !entries.some((e) => e.id === entryId)) throw new ApiError(404, 'not_found', 'Unknown judge or entry')
    if (!(assignments[entryId] ?? []).includes(judgeId)) throw new ApiError(409, 'not_assigned', 'This entry is not assigned to that judge')
    const stored = await this.store.getSheet(stageId, judgeId, entryId)
    const prev: StoredSheet = stored && (stored.epoch === undefined || stored.epoch === epoch)
      ? stored
      : { stageId, judgeId, entryId, sheet: {}, note: '', status: 'draft', version: 0, updatedAt: '' }
    const next: StoredSheet = {
      ...prev, sheet: input.sheet, note: input.note, feedback: feedbackOf(cfg, input, prev), status: input.status,
      version: prev.version + CORRECTION_STEP, updatedAt: this.now().toISOString(), epoch,
    }
    await this.store.putSheet(next)
    await this.audit('correct_score', { stage: stageId, judgeId, entryId, reason, before: prev, after: next })
    return next
  }

  // ---- app feedback (judges about this app) ----

  /** A judge sends feedback about the app. Works while a stage is locked or after the deadline; never touches sheets. Idempotent by id. */
  async sendFeedback(s: Session, input: Record<string, unknown>): Promise<AppFeedback> {
    if (s.role !== 'judge') throw new ApiError(403, 'forbidden', 'Only judges send feedback')
    const cfg = await this.cfg()
    const f = cfg.appFeedback
    if (!f.enabled) throw new ApiError(403, 'feedback_off', 'Feedback is switched off')
    const judge = (await this.store.getJudges()).find((j) => j.id === s.sub)
    if (!judge) throw new ApiError(404, 'not_found', 'Unknown judge')
    const id = input.id, text = typeof input.text === 'string' ? input.text.trim() : ''
    if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(id)) throw new ApiError(400, 'bad_feedback', 'Invalid feedback id')
    if (typeof input.category !== 'string' || !f.categories.some((c) => c.id === input.category)) throw new ApiError(400, 'bad_feedback', 'Unknown category')
    if (!text || text.length > f.maxLen) throw new ApiError(400, 'bad_feedback', `Feedback must be 1 to ${f.maxLen} characters`)
    const screen = typeof input.screen === 'string' ? input.screen.slice(0, 200) : ''
    const device = typeof input.device === 'string' ? input.device.slice(0, 400) : ''
    const all = await this.store.listFeedback()
    const same = all.find((x) => x.id === id)
    if (same) return same.judgeId === judge.id ? same : (() => { throw new ApiError(409, 'duplicate', 'Feedback id already used') })()
    if (all.filter((x) => x.judgeId === judge.id).length >= MAX_FEEDBACK_PER_JUDGE) throw new ApiError(429, 'too_much', 'Too much feedback from this judge')
    const row: AppFeedback = { id, judgeId: judge.id, judgeName: judge.name, at: this.now().toISOString(), category: input.category, screen, text, device }
    await this.store.putFeedback(row)
    return row
  }

  /** A judge reads their own; the operator reads all. Newest first. */
  async listFeedback(s: Session): Promise<AppFeedback[]> {
    const all = await this.store.listFeedback()
    return all.filter((x) => s.role === 'admin' || x.judgeId === s.sub).sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
  }

  async feedbackCsv(s: Session) {
    requireAdmin(s)
    const cfg = await this.cfg()
    return { filename: 'round1-app-feedback.csv', body: feedbackCsv(await this.listFeedback(s), cfg.appFeedback.categories) }
  }

  /** After an import: notes of entries that stay, plus the notes the import carried. Notes of removed entries are dropped. */
  private async keepNotes(entries: Entry[], imported: Record<string, string>) {
    const ids = new Set(entries.map((e) => e.id))
    const cur = await this.store.getNotes()
    const next = Object.fromEntries(Object.entries({ ...cur, ...imported }).filter(([id]) => ids.has(id)))
    if (JSON.stringify(next) !== JSON.stringify(cur)) await this.store.putNotes(next)
  }

  async reset(s: Session, confirm: string) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const locked = (await Promise.all(cfg.stages.map((st) => this.store.getLocked(st.id)))).some(Boolean)
    const phrase = locked ? cfg.texts.resetLockedPhrase : cfg.texts.resetPhrase
    if (confirm !== phrase) throw new ApiError(400, 'confirm_required', `Type ${phrase} to confirm`)
    const stageRows = await Promise.all(cfg.stages.map(async (st) => ({
      stage: st.id, assignments: await this.assignments(st), locked: await this.store.getLocked(st.id),
      opened: (await this.store.getOpened(st.id)) ?? null, resolution: (await this.store.getResolution(st.id)) ?? null,
    })))
    const [sheets, absent, audit, oldEpoch] = await Promise.all([this.store.listSheets(), this.store.getAbsent(), this.store.listAudit(), this.store.getEpoch()])
    const epoch = this.now().toISOString()
    await this.store.archive(epoch, { archivedAt: epoch, epoch: oldEpoch, locked, stages: stageRows, absent, sheets, audit })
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

/** The feedback text to store: the sent one while the field is on, else what was there before. A client that does not send it keeps the old text. */
function feedbackOf(cfg: Round1Config, input: Pick<Sheet, 'feedback'>, prev: StoredSheet | undefined): string {
  if (!cfg.teamFeedback.enabled) return prev?.feedback ?? ''
  return input.feedback ?? prev?.feedback ?? ''
}

function validate(cfg: Round1Config, input: Sheet) {
  const keys = cfg.rubric.criteria.map((c) => c.key)
  if (typeof input?.sheet !== 'object' || input.sheet === null || Array.isArray(input.sheet)) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  const ok =
    Object.keys(input.sheet).every((k) => keys.includes(k)) &&
    Object.values(input.sheet).every(isLevel) &&
    typeof input.note === 'string' && input.note.length <= cfg.rubric.noteMaxLen &&
    (input.status === 'draft' || input.status === 'submitted') &&
    Number.isInteger(input.version) && input.version >= 0 && input.version <= MAX_VERSION
  if (!ok || (input.feedback !== undefined && (typeof input.feedback !== 'string' || input.feedback.length > cfg.teamFeedback.maxLen))) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  if (input.status === 'submitted' && cfg.teamFeedback.enabled && cfg.teamFeedback.required && !feedbackOf(cfg, input, undefined).trim()) {
    throw new ApiError(400, 'feedback_required', `${cfg.teamFeedback.label} is required to submit`)
  }
  if (input.status === 'submitted' && !isCompleteSheet(cfg.rubric, input.sheet)) {
    throw new ApiError(400, 'incomplete', `All ${keys.length} criteria are needed to submit`)
  }
}

const str = (v: unknown, what: string, max: number): string => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new ApiError(400, 'bad_import', `${what} must be a non-empty text of at most ${max} characters`)
  return v.trim()
}
const https = (cfg: Round1Config, v: unknown, what: string, optional = false): string => {
  if (optional && (v === undefined || v === '')) return ''
  const s = str(v, what, cfg.limits.maxUrl)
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
  const s = str(v, what, MAX_ID)
  if (!/^[A-Za-z0-9_-]+$/.test(s)) throw new ApiError(400, 'bad_import', `${what} may only hold letters, digits, - and _`)
  return s
}

const MAX_NOTE = 2000
const noteOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || v.length > MAX_NOTE) throw new ApiError(400, 'bad_notes', `${what} must be text of at most ${MAX_NOTE} characters`)
  return v.trim()
}

/** The entry as a judge may see it: facts only while the card is on. (Screening notes are not on the entry at all.) */
function forJudge(cfg: Round1Config, e: Entry): Entry {
  if (cfg.quickFacts.enabled || !e.facts) return e
  const { facts: _facts, ...rest } = e
  return rest
}

function validateFacts(cfg: Round1Config, raw: unknown, what: string): Fact[] | undefined {
  if (raw === undefined || raw === null) return undefined
  const { maxItems, maxLen } = cfg.quickFacts
  if (!Array.isArray(raw) || raw.length > maxItems) throw new ApiError(400, 'bad_import', `${what} must be a list of at most ${maxItems} facts`)
  const facts = raw.map((f, j) => {
    const o = (f ?? {}) as Record<string, unknown>
    return { label: str(o.label, `${what}[${j}].label`, maxLen), value: str(o.value, `${what}[${j}].value`, maxLen) }
  })
  return facts.length ? facts : undefined
}

function validateEntries(cfg: Round1Config, raw: unknown): { entries: Entry[]; notes: Record<string, string> } {
  const max = cfg.limits.maxEntries
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) throw new ApiError(400, 'bad_import', `entries must be a list of 1 to ${max} entries`)
  const ids = cfg.categories.map((c) => c.id)
  const seen = new Set<string>()
  const t = cfg.limits.maxText
  const notes: Record<string, string> = {}
  const entries = raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>
    const id = idOf(o.id, `entries[${i}].id`)
    if (seen.has(id)) throw new ApiError(400, 'bad_import', `Duplicate entry id ${id}`)
    seen.add(id)
    if (typeof o.category !== 'string' || !ids.includes(o.category)) throw new ApiError(400, 'bad_import', `entries[${i}].category must be one of ${ids.join(', ')}`)
    const facts = validateFacts(cfg, o.facts, `entries[${i}].facts`)
    if (o.screeningNote !== undefined) {
      const n = noteOf(o.screeningNote, `entries[${i}].screeningNote`)
      if (n) notes[id] = n
    }
    return {
      id, teamName: str(o.teamName, `entries[${i}].teamName`, t), appName: str(o.appName, `entries[${i}].appName`, t),
      university: str(o.university, `entries[${i}].university`, t), category: o.category,
      appUrl: https(cfg, o.appUrl, `entries[${i}].appUrl`, true), deckUrl: https(cfg, o.deckUrl, `entries[${i}].deckUrl`), videoUrl: https(cfg, o.videoUrl, `entries[${i}].videoUrl`),
      ...(facts ? { facts } : {}),
    }
  })
  return { entries, notes }
}

function validateJudges(cfg: Round1Config, raw: unknown): Judge[] {
  const max = cfg.limits.maxJudges
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) throw new ApiError(400, 'bad_import', `judges must be a list of 1 to ${max} judges`)
  const seen = new Set<string>()
  return raw.map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>
    const id = idOf(o.id, `judges[${i}].id`)
    if (seen.has(id)) throw new ApiError(400, 'bad_import', `Duplicate judge id ${id}`)
    seen.add(id)
    return {
      id, name: str(o.name, `judges[${i}].name`, MAX_NAME),
      title: typeof o.title === 'string' ? o.title.trim().slice(0, MAX_TITLE) : '',
      affiliation: str(o.affiliation, `judges[${i}].affiliation`, MAX_TITLE),
    }
  })
}
