// Server rules for the judging API. Pure apart from the Store, so it is tested
// without AWS.

import { randomInt } from 'node:crypto'
import { keepsScoreOrder, type Deliberation } from '../../web/src/domain/deliberation'
import { isComplete, type PartialSheet } from '../../web/src/event/rubric'
import { canPutOnStage, normalizeRunOrder, sameCategoryLayout, type RunOrder } from '../../web/src/domain/runOrder'
import { categoryTies, submittedSheets } from '../../web/src/domain/ties'
import { OVERALL, proposeRanks, rankCategory } from '../../web/src/domain/ranking'
import { changedSections, groupOf, structuralChange, validateConfig, withoutJudges } from '../../web/src/event/config'
import { DEFAULT_LIMITS } from '../../web/src/event/presets/common'
import { defaultConfig, presetConfig, PRESETS } from '../../web/src/event/presets'
import type { ConfigJudge, EventConfig, StoredConfig } from '../../web/src/event/types'
import { hashPin, pinKey, signToken, verifyPin, type Session } from './auth'
import type { JudgeAccount, Store, StoredScore } from './store'

export class ApiError extends Error {
  status: number
  code: string
  extra?: unknown
  constructor(status: number, code: string, message: string, extra?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}


/**
 * An operator correction jumps the sheet's version this far ahead, so taps a tablet
 * made offline before it (a sheet holds a few dozen taps at most) arrive as stale and
 * the tablet takes the correction instead of silently overwriting it.
 */
export const CORRECTION_STEP = 1000

/** Wrong PINs allowed per window before every login pauses until the window ends. */
export const LOGIN_MAX_FAILURES = DEFAULT_LIMITS.loginMaxFailures

/** Highest sheet version accepted: far above any tablet's tap count plus corrections. */
const MAX_VERSION = 1_000_000_000

/** Archive snapshot size limit, under DynamoDB's 400 KB item limit. */
const ARCHIVE_LIMIT = 350_000

export interface ScoreInput {
  sheet: PartialSheet
  note: string
  status: 'draft' | 'submitted'
  /** The tablet's version counter for this sheet; must increase. */
  version: number
  /**
   * The event data the tablet's sheet belongs to (its last seen epoch). Sent by tablets
   * since the 18 Oct UAT; older tablets leave it out and are not checked.
   */
  epoch?: string | null
}

export class JudgingService {
  private store: Store
  private secret: string
  private now: () => Date

  constructor(store: Store, secret: string, now: () => Date = () => new Date()) {
    this.store = store
    this.secret = secret
    this.now = now
  }

  /** The stored event configuration (without judges), or the seed preset while nothing is stored. */
  async stored(): Promise<StoredConfig> {
    return (await this.store.getConfig()) ?? { version: 0, updatedAt: '', config: withoutJudges(defaultConfig()) }
  }

  /** Configuration for the domain functions: judges are not needed there. */
  private async cfg(): Promise<StoredConfig['config']> {
    return (await this.stored()).config
  }

  /** Judge accounts with the owned category resolved (accounts saved before configs hold a group number). */
  private async judgeList(cfg?: StoredConfig['config']): Promise<JudgeAccount[]> {
    const c = cfg ?? (await this.cfg())
    return (await this.store.getJudges()).map((j) => ({ ...j, category: j.category ?? c.categories[(j.group ?? 0) - 1]?.id ?? '' }))
  }

  private pub(c: Pick<EventConfig, 'categories'>, j: JudgeAccount) {
    return { id: j.id, group: groupOf(c, j.category), category: j.category ?? '', name: j.name, title: j.title ?? '' }
  }

  /**
   * The judges who score: everyone the operator has not marked absent. An absent judge's
   * sheets leave the averages, the lock check and the ties, so every team is judged by the
   * same panel.
   */
  private async panel() {
    const [judges, absent, scores] = await Promise.all([this.judgeList(), this.store.getAbsent(), this.scores()])
    const present = judges.filter((j) => !absent.includes(j.id))
    return { judges, absent, present, scores: scores.filter((x) => !absent.includes(x.judgeId) && judges.some((j) => j.id === x.judgeId)) }
  }

  /**
   * Sheets of the current event data. A sheet written while a Reset was deleting (it passed
   * the epoch check just before the new epoch) carries the old epoch and is ignored.
   * Sheets saved before epochs were stamped on them have none and count.
   */
  private async scores(): Promise<StoredScore[]> {
    const [all, epoch] = await Promise.all([this.store.listScores(), this.store.getEpoch()])
    return all.filter((x) => x.epoch === undefined || x.epoch === epoch)
  }

  private async score(judgeId: string, teamId: string): Promise<StoredScore | undefined> {
    const [x, epoch] = await Promise.all([this.store.getScore(judgeId, teamId), this.store.getEpoch()])
    return x && (x.epoch === undefined || x.epoch === epoch) ? x : undefined
  }

  async login(pin: string) {
    // Too many wrong PINs anywhere pauses every judge login for a while. Tablets already
    // logged in are not affected, and guessing a 6-digit PIN becomes a matter of weeks.
    const now = this.now().getTime()
    const { limits } = await this.cfg()
    const windowMs = limits.loginWindowMinutes * 60_000
    const f = await this.store.getLoginFailures()
    const open = f && now - f.since < windowMs ? f : { since: now, count: 0 }
    if (open.count >= limits.loginMaxFailures) {
      // The operator can still log in (an 8-digit PIN, so guessing stays impractical even
      // unthrottled here), and doing so clears the pause for the judges.
      const admin = await this.store.getAdminPinHash()
      if (/^\d{4,8}$/.test(pin) && admin && verifyPin(pin, admin)) {
        await this.store.putLoginFailures({ since: now, count: 0 })
        return this.checkPin(pin)
      }
      const minutes = Math.ceil((open.since + windowMs - now) / 60000)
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
    const cfg = await this.cfg()
    const exp = Math.floor(this.now().getTime() / 1000) + cfg.limits.sessionDays * 86400
    const admin = await this.store.getAdminPinHash()
    if (admin && verifyPin(pin, admin)) {
      return { token: signToken({ role: 'admin', sub: 'admin', exp, key: pinKey(admin) }, this.secret), role: 'admin' as const }
    }
    const committee = await this.store.getCommitteePinHash()
    if (committee && verifyPin(pin, committee)) {
      return { token: signToken({ role: 'committee', sub: 'committee', exp, key: pinKey(committee) }, this.secret), role: 'committee' as const }
    }
    const presenter = await this.store.getPresenterPinHash()
    if (presenter && verifyPin(pin, presenter)) {
      return { token: signToken({ role: 'presenter', sub: 'presenter', exp, key: pinKey(presenter) }, this.secret), role: 'presenter' as const }
    }
    for (const j of await this.judgeList(cfg)) {
      if (verifyPin(pin, j.pinHash)) {
        await this.store.touchPresence(j.id, this.now().toISOString())
        return {
          token: signToken({ role: 'judge', sub: j.id, exp, key: pinKey(j.pinHash) }, this.secret),
          role: 'judge' as const,
          judge: this.pub(cfg, j),
        }
      }
    }
    throw new ApiError(401, 'bad_pin', 'Wrong PIN')
  }

  /** The session's PIN is still the current one; a rotated PIN logs that device out. */
  async checkSession(s: Session) {
    const stored = s.role === 'admin'
      ? await this.store.getAdminPinHash()
      : s.role === 'committee'
        ? await this.store.getCommitteePinHash()
        : s.role === 'presenter'
          ? await this.store.getPresenterPinHash()
          : (await this.store.getJudges()).find((j) => j.id === s.sub)?.pinHash
    if (!stored || !s.key || pinKey(stored) !== s.key) throw new ApiError(401, 'unauthorized', 'Please log in again')
  }

  /**
   * The public stage screen (shown on the venue LED, no login): the running order and
   * the pitch timer only. No judges, scores or ties.
   */
  async stage() {
    const cfg = await this.cfg()
    const r = normalizeRunOrder(cfg.teams, await this.store.getRunOrder(), cfg.categories.map((c) => c.id))
    return {
      runOrder: { order: r.order, current: r.current, startedAt: r.startedAt, pausedAt: r.pausedAt, pausedMs: r.pausedMs, reached: r.reached, qrTeam: r.qrTeam ?? null },
      serverTime: this.now().toISOString(),
    }
  }

  /**
   * Everything a screen needs in one call. Judges get their own sheets, the running
   * order, and any tie in the category they own (averages only, not other judges'
   * sheets); the admin gets everything.
   */
  async state(s: Session) {
    const [cfg, { judges, absent, present, scores }, closedGroups, runOrder, picks] = await Promise.all([
      this.stored(),
      this.panel(),
      this.store.getClosedGroups(),
      this.store.getRunOrder(),
      this.store.getTieBreaks(),
    ])
    const c = cfg.config
    const pub = (j: JudgeAccount) => this.pub(c, j)
    const publicJudges = judges.map(pub)
    const ties = categoryTies(c, scores, present.length, picks)
    const deliberation = (await this.store.getDeliberation()) ?? null
    const common = {
      closedGroups,
      // Tablets freeze every category once the result is locked.
      locked: !!deliberation?.lockedAt,
      runOrder: normalizeRunOrder(c.teams, runOrder, c.categories.map((x) => x.id)),
      serverTime: this.now().toISOString(),
      epoch: await this.store.getEpoch(),
      configVersion: cfg.version,
    }
    if (s.role === 'presenter') {
      // The stage laptop sees the team on stage, its timer and that team's three links. Nothing else.
      const r = common.runOrder
      const t = c.teams.find((x) => x.id === r.current)
      return {
        runOrder: { current: r.current, startedAt: r.startedAt, pausedAt: r.pausedAt ?? null, pausedMs: r.pausedMs ?? 0 },
        // Public data only: the name of the team whose QR the operator is showing.
        qr: (() => { const q = c.teams.find((x) => x.id === r.qrTeam); return q ? { id: q.id, appName: q.appName, teamName: q.teamName } : null })(),
        serverTime: common.serverTime,
        configVersion: common.configVersion,
        team: t ? { id: t.id, appName: t.appName, teamName: t.teamName, deckUrl: t.deckUrl, videoUrl: t.videoUrl, appUrl: t.appUrl, ...(t.inputTextUrl ? { inputTextUrl: t.inputTextUrl } : {}) } : null,
      }
    }
    if (s.role === 'judge') {
      await this.store.touchPresence(s.sub, this.now().toISOString())
      const me = publicJudges.find((j) => j.id === s.sub)
      return {
        ...common,
        judges: publicJudges.filter((j) => j.id === s.sub),
        absent: absent.includes(s.sub),
        // An absent judge's own sheets stay on their tablet; they just stop counting.
        scores: (await this.scores()).filter((x) => x.judgeId === s.sub),
        // An absent judge no longer breaks their category's tie; the operator does (ADR 0011).
        ties: absent.includes(s.sub) ? [] : ties.filter((t) => t.category !== OVERALL && !!me?.category && t.category === me.category),
      }
    }
    // The committee viewer gets the operator's read model (all sheets of all judges); it has no write route.
    // Screens count and average over `judges`, so they list the panel only; absent judges
    // come separately so the operator can bring them back.
    return {
      ...common,
      judges: present.map(pub),
      absentJudges: judges.filter((j) => absent.includes(j.id)).map(pub),
      scores,
      ties,
      tieBreaks: picks,
      presence: await this.store.getPresence(),
      deliberation,
    }
  }

  async saveScore(s: Session, teamId: string, input: ScoreInput): Promise<StoredScore> {
    if (s.role !== 'judge') throw new ApiError(403, 'forbidden', 'Only judges submit scores; use a correction')
    // Every judge scores every team (ADR 0003).
    const cfg = await this.cfg()
    const judge = (await this.store.getJudges()).find((j) => j.id === s.sub)
    const team = cfg.teams.find((t) => t.id === teamId)
    if (!judge || !team) throw new ApiError(404, 'not_found', 'Unknown judge or team')
    validate(cfg, input)
    await this.requireUnlocked()
    // A Reset landed between this tablet's /state and this upload: the sheet belongs to the
    // rehearsal. The tablet drops it on its next round instead of carrying it into the event.
    const epoch = await this.store.getEpoch()
    if (input.epoch !== undefined && input.epoch !== epoch) {
      throw new ApiError(409, 'epoch_changed', 'The event data was reset; this sheet belongs to the old data')
    }
    if ((await this.store.getAbsent()).includes(judge.id)) {
      throw new ApiError(423, 'absent', 'You are marked absent, so your scores do not count. Ask the operator.')
    }
    if ((await this.store.getClosedGroups()).includes(groupOf(cfg, team.category))) {
      throw new ApiError(423, 'group_closed', 'This category is closed. Ask the operator to change a score.')
    }
    const prev = await this.score(judge.id, teamId)
    if (prev && input.version <= prev.version) {
      throw new ApiError(409, 'stale', 'A newer version is already saved', prev)
    }
    // A submitted sheet is final until the judges' deliberation opens.
    if (prev?.status === 'submitted' && !normalizeRunOrder(cfg.teams, await this.store.getRunOrder(), cfg.categories.map((c) => c.id)).deliberation) {
      throw new ApiError(423, 'submitted', 'Submitted. Scores can be changed during the judges\' deliberation.', prev)
    }
    const next: StoredScore = {
      judgeId: judge.id,
      teamId,
      sheet: input.sheet,
      note: input.note,
      status: input.status,
      version: input.version,
      updatedAt: this.now().toISOString(),
      epoch,
    }
    await this.store.putScore(next)
    await this.undoIfLocked(prev)
    if (prev?.status === 'submitted') {
      // A judge changing a submitted sheet in the deliberation can move a winner: keep both versions.
      await this.audit('change_submitted', { judgeId: judge.id, teamId, before: prev.sheet, after: next.sheet, status: next.status }, judge.id)
    }
    await this.store.touchPresence(judge.id, next.updatedAt)
    return next
  }

  /**
   * The same checks the Lock button makes, on the server: every judge submitted every
   * team, no category tie is waiting for its judge, and the order holds exactly the
   * five current category winners.
   */
  private async requireLockable(d: Deliberation) {
    const [cfg, { present, scores }, picks] = await Promise.all([this.cfg(), this.panel(), this.store.getTieBreaks()])
    const sheets = submittedSheets(cfg, scores)
    const submitted = [...sheets.values()].reduce((a, x) => a + x.length, 0)
    if (submitted < cfg.teams.length * present.length) throw new ApiError(409, 'not_all_in', 'Every judge must submit every team before the result is locked')
    const standings = cfg.categories.map((c) => rankCategory(cfg, c.id, sheets, picks[c.id]))
    if (cfg.awards.mode === 'category-winners' && standings.some((s) => s.tiedAtTop)) throw new ApiError(409, 'tie_open', 'A category tie still needs its winner')
    if (cfg.awards.mode === 'overall-top-n' && categoryTies(cfg, scores, present.length, picks).some((t) => !t.pick)) throw new ApiError(409, 'tie_open', 'A tie across the cut line still needs its winner')
    const winners = proposeRanks(cfg, standings, picks[OVERALL]).map((r) => r.winner.team.id)
    const fits = d.order.length === winners.length && winners.every((id) => d.order.includes(id))
    if (!fits) throw new ApiError(409, 'stale', 'The category winners changed; reload before locking')
  }

  /** Once the result is locked the scores behind it are frozen too, or a late change could move a winner. */
  private async requireUnlocked() {
    if ((await this.store.getDeliberation())?.lockedAt) throw new ApiError(423, 'locked', 'The result is locked. Scores can no longer change.')
  }

  /**
   * Second look after a sheet is written: a Lock that landed between the first check and the
   * write would rest on a sheet it never saw, so the sheet goes back and the save is refused.
   * Lock does the mirror check after it writes, so one of the two always sees the other.
   */
  private async undoIfLocked(prev: StoredScore | undefined) {
    if (!(await this.store.getDeliberation())?.lockedAt) return
    // Without a previous sheet the Lock could not have passed (it needs every sheet submitted).
    if (prev) await this.store.putScore(prev)
    throw new ApiError(423, 'locked', 'The result is locked. Scores can no longer change.')
  }

  /** Operator change to a score after the fact, always with a reason in the audit log. */
  async correctScore(s: Session, judgeId: string, teamId: string, input: Omit<ScoreInput, 'version'>, reason: string) {
    requireAdmin(s)
    if (!reason.trim()) throw new ApiError(400, 'reason_required', 'A reason is required')
    const cfg = await this.cfg()
    validate(cfg, { ...input, version: 0 })
    await this.requireUnlocked()
    if (!(await this.store.getJudges()).some((j) => j.id === judgeId) || !cfg.teams.some((t) => t.id === teamId)) {
      throw new ApiError(404, 'not_found', 'Unknown judge or team')
    }
    if ((await this.store.getAbsent()).includes(judgeId)) throw new ApiError(409, 'absent', 'This judge is marked absent. Bring them back first.')
    // No sheet yet (a tablet failed before saving): the operator enters it from the paper backup.
    const stored = await this.score(judgeId, teamId)
    const prev = stored ?? { judgeId, teamId, sheet: {}, note: '', status: 'draft' as const, version: 0, updatedAt: '' }
    // Only the sheet, note and status come from the request: the body also carries the
    // reason, and nothing in it may name another judge's or team's sheet.
    const next: StoredScore = {
      ...prev, sheet: input.sheet, note: input.note, status: input.status, version: prev.version + CORRECTION_STEP, updatedAt: this.now().toISOString(),
      epoch: await this.store.getEpoch(),
    }
    await this.store.putScore(next)
    await this.undoIfLocked(stored)
    await this.audit('correct_score', { judgeId, teamId, reason: reason.trim(), before: prev, after: next })
    return next
  }

  async setGroupClosed(s: Session, group: number, closed: boolean) {
    requireAdmin(s)
    const n = (await this.cfg()).categories.length
    if (!Number.isInteger(group) || group < 1 || group > n) throw new ApiError(400, 'bad_group', `Group must be 1–${n}`)
    await this.store.setGroupClosed(group, closed)
    await this.audit(closed ? 'close_group' : 'open_group', { group })
    return { closedGroups: await this.store.getClosedGroups() }
  }

  /**
   * The operator edits a judge: name, role/organisation, the category they own (if another
   * judge owns it, the two swap) and, optionally, a new PIN. PINs stay unique across all
   * judges and the operator; only the hash is stored and the audit never holds the PIN.
   */
  async updateJudge(s: Session, judgeId: string, body: { name?: unknown; title?: unknown; group?: unknown; category?: unknown; pin?: unknown }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const judges = await this.judgeList(cfg)
    const j = judges.find((x) => x.id === judgeId)
    if (!j) throw new ApiError(404, 'not_found', 'Unknown judge')
    const before = { name: j.name, title: j.title ?? '', group: groupOf(cfg, j.category) }

    if (body.name !== undefined) {
      const clean = String(body.name).trim().slice(0, 60)
      if (!clean) throw new ApiError(400, 'bad_name', 'Name is required')
      j.name = clean
    }
    if (body.title !== undefined) j.title = String(body.title).trim().slice(0, 80)
    let swappedWith: string | undefined
    // The category is given by id (`category`, '' = none) or by its group number (`group`, 0 = none).
    const wanted = body.category !== undefined ? String(body.category)
      : body.group !== undefined ? (Number(body.group) === 0 ? '' : cfg.categories[Number(body.group) - 1]?.id ?? null) : undefined
    if (wanted === null || (wanted !== undefined && wanted !== '' && !cfg.categories.some((c) => c.id === wanted))) {
      throw new ApiError(400, 'bad_group', `Category must be one of the ${cfg.categories.length} categories`)
    }
    if (wanted !== undefined && wanted !== (j.category ?? '')) {
      const other = wanted ? judges.find((x) => x.id !== j.id && x.category === wanted) : undefined
      if (other) {
        other.category = j.category
        swappedWith = other.id
      }
      j.category = wanted
    }
    const pinChanged = body.pin !== undefined && body.pin !== ''
    if (pinChanged) {
      const pin = String(body.pin)
      if (!new RegExp(`^\\d{${cfg.limits.pinLength},8}$`).test(pin)) throw new ApiError(400, 'bad_pin', `PIN must be ${cfg.limits.pinLength} to 8 digits`)
      const admin = await this.store.getAdminPinHash()
      const committee = await this.store.getCommitteePinHash()
      const presenter = await this.store.getPresenterPinHash()
      const taken = judges.some((x) => x.id !== j.id && verifyPin(pin, x.pinHash)) || (admin !== undefined && verifyPin(pin, admin)) || (committee !== undefined && verifyPin(pin, committee)) || (presenter !== undefined && verifyPin(pin, presenter))
      if (taken) throw new ApiError(409, 'pin_taken', 'That PIN is already used by someone else')
      j.pinHash = hashPin(pin)
    }
    await this.store.putJudges(judges.map(({ group: _g, ...rest }) => { void _g; return rest }))
    const toGroup = groupOf(cfg, j.category)
    await this.audit('rename_judge', {
      judgeId, before: before.name, after: j.name, title: j.title ?? '',
      ...(before.group !== toGroup ? { fromGroup: before.group, toGroup, swappedWith } : {}),
      ...(pinChanged ? { pinChanged: true } : {}),
    })
    return this.pub(cfg, j)
  }

  /**
   * Mark a judge absent (did not come, or left mid-event) or bring them back. Their sheets
   * stay stored but leave the averages, the lock check and the ties until they are back.
   * Refused once the result is locked, and at least two judges stay on the panel.
   */
  async setJudgeAbsent(s: Session, judgeId: string, absent: boolean) {
    requireAdmin(s)
    await this.requireUnlocked()
    const [judges, current, cfg] = await Promise.all([this.store.getJudges(), this.store.getAbsent(), this.cfg()])
    if (!judges.some((j) => j.id === judgeId)) throw new ApiError(404, 'not_found', 'Unknown judge')
    if (absent && !current.includes(judgeId) && judges.length - current.length <= cfg.limits.minPanel) {
      throw new ApiError(409, 'panel_too_small', `At least ${cfg.limits.minPanel} judges must stay on the panel`)
    }
    await this.store.setAbsent(judgeId, absent)
    await this.audit(absent ? 'judge_absent' : 'judge_back', { judgeId })
    return { absent: await this.store.getAbsent() }
  }

  async putDeliberation(s: Session, d: Deliberation) {
    requireAdmin(s)
    const prev = await this.store.getDeliberation()
    if (prev?.lockedAt) throw new ApiError(423, 'locked', 'The result is locked')
    const prevLog = prev?.log.length ?? 0
    if (!Array.isArray(d?.order) || !Array.isArray(d?.log)) throw new ApiError(400, 'bad_deliberation', 'Invalid deliberation')
    if (d.log.length < prevLog) throw new ApiError(409, 'stale', 'Deliberation changed on another device', prev)
    if (d.log.slice(prevLog).some((c) => typeof c?.reason !== 'string' || !c.reason.trim())) throw new ApiError(400, 'reason_required', 'A reason is required to change the order')
    if (d.lockedAt) await this.requireLockable(d)
    if (d.order.length > 0) {
      const [cfg, { scores }, picks] = await Promise.all([this.cfg(), this.panel(), this.store.getTieBreaks()])
      const sheets = submittedSheets(cfg, scores)
      const proposed = proposeRanks(cfg, cfg.categories.map((c) => rankCategory(cfg, c.id, sheets, picks[c.id])), picks[OVERALL])
      if (!keepsScoreOrder(proposed, d.order)) throw new ApiError(409, 'not_tied', 'Only winners with exactly the same average can change places')
    }
    // No `manual: undefined`: DynamoDB's marshaller refuses undefined values.
    const manual = prev?.manual ?? d.manual
    const { manual: _m, ...rest } = d
    void _m
    await this.store.putDeliberation(manual ? { ...rest, manual } : rest)
    if (d.lockedAt) {
      // A sheet or tie pick written while this Lock was being checked: check again now the lock
      // is stored (the score save checks after its write too), and take the lock back if needed.
      try {
        await this.requireLockable(d)
      } catch (e) {
        await this.store.putDeliberation(prev ?? { order: [], log: [], lockedAt: null })
        throw e
      }
    }
    for (const change of d.log.slice(prevLog)) await this.audit('reorder_rank', { ...change })
    if (d.lockedAt) await this.audit('lock_result', { order: d.order })
    return d
  }

  /**
   * The operator sets the running order, the team on stage, the pitch timer and whether
   * the judges' deliberation is open. `timer: 'start'` stamps the server time, so every
   * tablet counts from the same moment; 'pause' and 'resume' hold it between the deck
   * and the video. Teams only move inside their category, and the show never goes back
   * to a category it has left.
   */
  async putRunOrder(s: Session, body: { order?: string[]; current?: string | null; timer?: 'start' | 'reset' | 'pause' | 'resume'; deliberation?: boolean; qr?: string | null }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    const cats = cfg.categories.map((c) => c.id)
    const teams = cfg.teams
    const prev = normalizeRunOrder(teams, await this.store.getRunOrder(), cats)
    if (body.order !== undefined && (!Array.isArray(body.order) || !body.order.every((id) => typeof id === 'string'))) {
      throw new ApiError(400, 'bad_order', 'The order must be a list of team ids')
    }
    const order = body.order === undefined ? prev.order : normalizeRunOrder(teams, { order: body.order }, cats).order
    if (!sameCategoryLayout(teams, order, prev.order)) throw new ApiError(400, 'bad_order', 'Teams can only move inside their own category')
    if (body.qr !== undefined && body.qr !== null && !teams.some((t) => t.id === body.qr)) throw new ApiError(400, 'bad_qr', 'Unknown team for the QR code')
    const current = body.current === undefined ? prev.current : body.current
    if (current && current !== prev.current && !canPutOnStage(teams, { ...prev, order }, current)) {
      throw new ApiError(409, 'no_going_back', 'That category has already presented; the show cannot go back to it')
    }
    const next: RunOrder = normalizeRunOrder(teams, { ...prev, order, current, deliberation: body.deliberation ?? prev.deliberation, qrTeam: body.qr === undefined ? prev.qrTeam : body.qr }, cats)
    const now = this.now()
    if (next.current !== prev.current) Object.assign(next, { startedAt: null, pausedAt: null, pausedMs: 0 })
    if (body.timer === 'start' && next.current) Object.assign(next, { startedAt: now.toISOString(), pausedAt: null, pausedMs: 0 })
    if (body.timer === 'start' && next.current) next.qrTeam = null
    if (body.timer === 'reset') Object.assign(next, { startedAt: null, pausedAt: null, pausedMs: 0 })
    if (body.timer === 'pause' && next.startedAt && !next.pausedAt) next.pausedAt = now.toISOString()
    if (body.timer === 'resume' && next.pausedAt) {
      next.pausedMs = (next.pausedMs ?? 0) + Math.max(0, now.getTime() - Date.parse(next.pausedAt))
      next.pausedAt = null
    }
    await this.store.putRunOrder(next)
    if (next.order.join() !== prev.order.join()) await this.audit('set_order', { order: next.order })
    if (next.current !== prev.current) await this.audit('now_presenting', { teamId: next.current })
    if (next.startedAt && next.startedAt !== prev.startedAt) await this.audit('start_timer', { teamId: next.current })
    if (next.deliberation !== prev.deliberation) await this.audit(next.deliberation ? 'open_deliberation' : 'close_deliberation', {})
    return next
  }

  /** The judge who owns a category (or the operator) picks the winner of a tie at its top. */
  async pickTieWinner(s: Session, category: string, teamId: string) {
    if (s.role === 'committee' || s.role === 'presenter') throw new ApiError(403, 'forbidden', 'This view is read-only')
    const cfg = await this.cfg()
    const overall = category === OVERALL && cfg.awards.mode === 'overall-top-n'
    const cat = overall ? { id: OVERALL } : cfg.categories.find((c) => c.id === category)
    if (!cat) throw new ApiError(404, 'not_found', 'Unknown category')
    const judges = await this.judgeList(cfg)
    if (s.role === 'judge' && (overall || judges.find((j) => j.id === s.sub)?.category !== cat.id)) {
      throw new ApiError(403, 'forbidden', overall ? 'Only the operator can break a tie across the cut line' : 'Only the judge who owns this category can break its tie')
    }
    if (s.role === 'judge' && (await this.store.getAbsent()).includes(s.sub)) {
      throw new ApiError(423, 'absent', 'You are marked absent, so the operator picks this tie. Ask the operator.')
    }
    if ((await this.store.getDeliberation())?.lockedAt) throw new ApiError(423, 'locked', 'The result is locked')
    const { present, scores } = await this.panel()
    const tie = categoryTies(cfg, scores, present.length, {}).find((t) => t.category === category)
    if (!tie) throw new ApiError(409, 'no_tie', 'There is no tie to break in this category (or scoring is not complete)')
    if (!tie.tied.some((t) => t.teamId === teamId)) throw new ApiError(400, 'not_tied', 'That team is not one of the tied teams')
    const tied = tie.tied.map((t) => t.teamId)
    const pick = { teamId, by: s.role === 'admin' ? 'admin' : s.sub, at: this.now().toISOString(), tied }
    const before = (await this.store.getTieBreaks())[category]
    await this.store.putTieBreak(category, pick)
    if ((await this.store.getDeliberation())?.lockedAt) {
      if (before) await this.store.putTieBreak(category, before)
      throw new ApiError(423, 'locked', 'The result is locked')
    }
    await this.audit('tie_pick', { category, teamId, tied }, pick.by)
    return pick
  }

  /**
   * Wipe the event data after a rehearsal (UAT): scores, ties, closed categories, running
   * order, deliberation and the change log. Judges, names and PINs stay. Tablets see the
   * new epoch on their next sync and clear their local copies.
   */
  async resetEventData(s: Session, confirm: string) {
    requireAdmin(s)
    const deliberation = await this.store.getDeliberation()
    // A locked result is the event's outcome: wiping it takes a deliberate, different phrase.
    const { texts } = await this.cfg()
    const phrase = deliberation?.lockedAt ? texts.resetLockedPhrase : texts.resetPhrase
    if (confirm !== phrase) throw new ApiError(400, 'confirm_required', `Type ${phrase} to confirm`)
    const [scores, judges, absent, closedGroups, runOrder, tieBreaks, audit, oldEpoch] = await Promise.all([
      this.store.listScores(), this.store.getJudges(), this.store.getAbsent(), this.store.getClosedGroups(),
      this.store.getRunOrder(), this.store.getTieBreaks(), this.store.listAudit(), this.store.getEpoch(),
    ])
    const counts = { scores: scores.length }
    const epoch = this.now().toISOString()
    // Keep everything that is about to be deleted, so a mistaken reset can be undone by hand.
    const snapshot: Record<string, unknown> = {
      archivedAt: epoch, epoch: oldEpoch, judges: judges.map(({ id, category, group, name, title }) => ({ id, category, group, name, title })),
      absent, closedGroups, runOrder: runOrder ?? null, tieBreaks, deliberation: deliberation ?? null, scores, audit,
    }
    // One DynamoDB item holds at most 400 KB; drop the oldest change-log entries if needed.
    while (JSON.stringify(snapshot).length > ARCHIVE_LIMIT && (snapshot.audit as unknown[]).length > 0) {
      snapshot.audit = (snapshot.audit as unknown[]).slice(Math.ceil((snapshot.audit as unknown[]).length / 4))
    }
    await this.store.archive(epoch, snapshot)
    await this.store.resetEventData(epoch)
    await this.audit('reset', counts)
    return { epoch, ...counts }
  }

  // ---- event configuration ----

  /** What every screen may read without a PIN (login, stage screen): the configuration without judges. */
  async publicConfig(): Promise<StoredConfig> {
    return this.stored()
  }

  /** The operator's view: the configuration with the judge roster (no PINs). */
  async adminConfig(s: Session) {
    requireAdmin(s)
    return this.withJudges(await this.stored())
  }

  private async withJudges(st: StoredConfig) {
    const [accounts, absent] = await Promise.all([this.judgeList(st.config), this.store.getAbsent()])
    const judges: ConfigJudge[] = accounts.map((j) => ({ id: j.id, name: j.name, title: j.title ?? '', category: j.category ?? '', absent: absent.includes(j.id) }))
    return { ...st, config: { ...st.config, judges } }
  }

  /**
   * Replace the configuration. Wording, names, links, texts, limits and timing can always change. Changing the rubric's
   * criteria (keys, order, points), the team ids or their categories, the categories or the award structure, or
   * removing a judge who has scored, is refused with 409 has_scores once scores exist unless `force` is true, and with 423
   * once the result is locked. New judges get a PIN, returned once in `issuedPins`.
   */
  async putConfig(s: Session, body: { config?: unknown; force?: unknown }) {
    requireAdmin(s)
    const { config, errors } = validateConfig(body.config)
    if (!config) throw new ApiError(400, 'bad_config', `${errors.length} problem${errors.length === 1 ? '' : 's'} in the configuration`, errors)
    return this.applyConfig(config, body.force === true, 'config_update', {})
  }

  /** Load a preset as the configuration (judges are replaced by the preset's; the operator PIN stays). */
  async loadPreset(s: Session, body: { id?: unknown; force?: unknown }) {
    requireAdmin(s)
    const config = presetConfig(String(body.id ?? ''))
    if (!config) throw new ApiError(404, 'not_found', `Unknown preset. Available: ${PRESETS.map((p) => p.id).join(', ')}`)
    return this.applyConfig(config, body.force === true, 'load_preset', { preset: String(body.id) })
  }

  private async applyConfig(next: EventConfig, force: boolean, action: string, extra: Record<string, unknown>) {
    const cur = await this.stored()
    const [scores, deliberation, accounts, absentNow] = await Promise.all([this.scores(), this.store.getDeliberation(), this.store.getJudges(), this.store.getAbsent()])
    const structural = structuralChange(cur.config, next)
    const removed = accounts.filter((a) => !next.judges.some((j) => j.id === a.id))
    const removedScored = removed.filter((r) => scores.some((x) => x.judgeId === r.id))
    if (structural.length || removedScored.length) {
      if (deliberation?.lockedAt) throw new ApiError(423, 'locked', 'The result is locked; reset it before changing the structure')
      if (scores.length > 0 && !force) {
        const what = [...structural, ...(removedScored.length ? ['judges'] : [])].join(', ')
        throw new ApiError(409, 'has_scores', `${scores.length} sheets exist; changing ${what} would change their meaning. Send force: true to continue.`, { structural, removedScored: removedScored.map((r) => r.id) })
      }
    }
    // Judge accounts: keep PINs of existing judges, issue a PIN to each new one.
    const admin = await this.store.getAdminPinHash()
    const lo = 10 ** (next.limits.pinLength - 1)
    const committee = await this.store.getCommitteePinHash()
    const presenter = await this.store.getPresenterPinHash()
    const taken = (p: string) => accounts.some((a) => verifyPin(p, a.pinHash)) || (admin !== undefined && verifyPin(p, admin)) || (committee !== undefined && verifyPin(p, committee)) || (presenter !== undefined && verifyPin(p, presenter))
    const issuedPins: { id: string; name: string; pin: string }[] = []
    const roster: JudgeAccount[] = next.judges.map((j) => {
      const had = accounts.find((a) => a.id === j.id)
      if (had) return { id: j.id, name: j.name, title: j.title, category: j.category, pinHash: had.pinHash }
      let pin = String(randomInt(lo, lo * 10))
      while (taken(pin) || issuedPins.some((p) => p.pin === pin)) pin = String(randomInt(lo, lo * 10))
      issuedPins.push({ id: j.id, name: j.name, pin })
      return { id: j.id, name: j.name, title: j.title, category: j.category, pinHash: hashPin(pin) }
    })
    const stored: StoredConfig = { version: cur.version + 1, updatedAt: this.now().toISOString(), config: withoutJudges(next) }
    await this.store.putConfig(stored)
    await this.store.putJudges(roster)
    for (const j of next.judges) {
      if (j.absent !== absentNow.includes(j.id)) await this.store.setAbsent(j.id, j.absent)
    }
    for (const r of removed) if (absentNow.includes(r.id)) await this.store.setAbsent(r.id, false)
    // A new team or category structure leaves the old running order, picks and closed categories meaningless.
    if (structural.length) await this.store.resetEventData(this.now().toISOString())
    const sections = changedSections({ ...cur.config, judges: [] }, { ...next, judges: [] })
    await this.audit(action, { version: stored.version, sections, structural, force, judges: next.judges.length, issued: issuedPins.map((p) => p.id), ...extra })
    return { ...(await this.withJudges(stored)), issuedPins }
  }

  /** The operator records an award decided by hand (People's Choice): a team and/or text. Allowed after the lock. */
  async setManualAward(s: Session, awardId: string, body: { teamId?: unknown; text?: unknown }) {
    requireAdmin(s)
    const cfg = await this.cfg()
    if (!cfg.awards.manual.some((a) => a.id === awardId)) throw new ApiError(404, 'not_found', 'Unknown award')
    const teamId = body.teamId === undefined || body.teamId === null ? '' : String(body.teamId)
    if (teamId && !cfg.teams.some((t) => t.id === teamId)) throw new ApiError(400, 'bad_team', 'Unknown team')
    const text = String(body.text ?? '').trim().slice(0, cfg.limits.maxText)
    const d = (await this.store.getDeliberation()) ?? { order: [], log: [], lockedAt: null }
    await this.store.putDeliberation({ ...d, manual: { ...d.manual, [awardId]: { teamId, text } } })
    await this.audit('manual_award', { awardId, teamId, text })
    return { awardId, teamId, text }
  }

  async listAudit(s: Session) {
    requireAdmin(s)
    return this.store.listAudit()
  }

  private audit(action: string, detail: Record<string, unknown>, actor = 'admin') {
    return this.store.appendAudit({ at: this.now().toISOString(), actor, action, detail })
  }
}

function requireAdmin(s: Session) {
  if (s.role !== 'admin') throw new ApiError(403, 'forbidden', 'Operator only')
}

function validate(cfg: Pick<EventConfig, 'rubric'>, input: ScoreInput) {
  const CRITERIA = cfg.rubric.criteria.map((c) => c.key)
  if (typeof input?.sheet !== 'object' || input.sheet === null || Array.isArray(input.sheet)) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  const keys = Object.keys(input.sheet)
  const ok =
    keys.every((k) => CRITERIA.includes(k)) &&
    Object.values(input.sheet).every((v) => v === 1 || v === 2 || v === 3 || v === 4) &&
    typeof input.note === 'string' &&
    input.note.length <= cfg.rubric.noteMaxLen &&
    (input.status === 'draft' || input.status === 'submitted') &&
    Number.isInteger(input.version) &&
    // Tablets count taps from 1; a huge version would lock the judge out of their own sheet.
    input.version >= 0 && input.version <= MAX_VERSION
  if (!ok) throw new ApiError(400, 'bad_score', 'Invalid score sheet')
  if (input.status === 'submitted' && !isComplete(cfg, input.sheet)) {
    throw new ApiError(400, 'incomplete', `All ${CRITERIA.length} criteria are needed to submit`)
  }
}
