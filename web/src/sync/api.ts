// Thin client for the judging API. Without VITE_API_URL the app runs fully local
// (one tablet, IndexedDB only), which is also the fallback plan for the event.

import type { Deliberation } from '../domain/deliberation'
import type { RunOrder } from '../domain/runOrder'
import { DEFAULT_TEXTS } from '../event/texts'
import type { EventConfig, ManualAwardValue, StoredConfig } from '../event/types'
import type { TieBreak, TieBreaks, TieSummary } from '../domain/ties'
import type { Judge } from '../judges'
import type { ScoreRecord } from '../storage/scoreStore'

export const API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined

/**
 * A request that gets no answer in this time counts as offline. On a saturated or
 * captive Wi-Fi a request can hang for minutes; without a limit the tablet would keep
 * showing "Synced" while nothing moves.
 */
export const TIMEOUT_MS = 8000 // default; Api takes the configured timing.requestTimeoutMs

export type ServerScore = Omit<ScoreRecord, 'synced'>

export interface Session {
  token: string
  role: 'judge' | 'admin' | 'committee' | 'presenter'
  judge?: Judge
  /** The judge confirmed on this tablet that the name shown is theirs. */
  confirmed?: boolean
}

export interface AuditEntry {
  at: string
  actor: string
  action: string
  detail: Record<string, unknown>
}

export interface ServerState {
  judges: Judge[]
  closedGroups: number[]
  scores: ServerScore[]
  runOrder: RunOrder
  serverTime: string
  /** Version of the stored event configuration; a tablet reloads GET /config when it changes. */
  configVersion?: number
  /** Changes when the operator resets the event data. */
  epoch: string | null
  /** Ties at the top of a fully scored category; a judge only gets their own category's. */
  ties: TieSummary[]
  tieBreaks?: TieBreaks
  presence?: Record<string, string>
  deliberation?: Deliberation | null
  /** The result is locked: every score is frozen. */
  locked?: boolean
  /** Judge view: the operator marked this judge absent, so their scores do not count. */
  absent?: boolean
  /** Operator view: judges marked absent (not in `judges`, their sheets not in `scores`). */
  absentJudges?: Judge[]
}

/** What the stage laptop gets: the team on stage, its timer and its links. No scores, judges or other teams. */
export interface PresenterState {
  runOrder: { current: string | null; startedAt: string | null; pausedAt: string | null; pausedMs: number }
  serverTime: string
  configVersion?: number
  /** Team whose public-page QR the operator is showing, or null / absent. */
  qr?: { id: string; appName: string; teamName: string } | null
  team: { id: string; appName: string; teamName: string; deckUrl: string; videoUrl: string; appUrl: string; inputTextUrl?: string } | null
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

export class Api {
  readonly base: string
  readonly token: string | undefined
  readonly timeoutMs: number
  constructor(base: string, token?: string, timeoutMs = TIMEOUT_MS) {
    this.base = base.replace(/\/$/, '')
    this.token = token
    this.timeoutMs = timeoutMs
  }

  withToken(token: string) {
    return new Api(this.base, token, this.timeoutMs)
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(new Error('No answer from the server')), this.timeoutMs)
    try {
      const res = await fetch(this.base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      })
      const data = res.status === 204 ? null : await res.json().catch(() => null)
      if (!res.ok) throw new ApiError(res.status, data?.code ?? 'error', data?.message ?? res.statusText, data?.current)
      return data as T
    } finally {
      clearTimeout(timer)
    }
  }

  login = (pin: string) => this.call<Session>('POST', '/login', { pin })
  state = () => this.call<ServerState>('GET', '/state')
  presenterState = () => this.call<PresenterState>('GET', '/state')
  /** Public: what the stage screen shows, no login needed. */
  stage = () => this.call<Pick<ServerState, 'runOrder' | 'serverTime'>>('GET', '/stage')
  /** `epoch`: the event data this sheet belongs to; the server refuses it after a Reset. */
  saveScore = (r: Pick<ScoreRecord, 'teamId' | 'sheet' | 'note' | 'status' | 'version'>, epoch?: string | null) =>
    this.call<ServerScore>('PUT', `/scores/${r.teamId}`, { sheet: r.sheet, note: r.note, status: r.status, version: r.version, ...(epoch === undefined ? {} : { epoch }) })
  correctScore = (judgeId: string, teamId: string, r: Pick<ScoreRecord, 'sheet' | 'note' | 'status'>, reason: string) =>
    this.call<ServerScore>('PUT', `/admin/scores/${judgeId}/${teamId}`, { ...r, reason })
  setGroupClosed = (group: number, closed: boolean) =>
    this.call<{ closedGroups: number[] }>('POST', `/admin/groups/${group}`, { closed })
  updateJudge = (id: string, change: { name?: string; title?: string; group?: number; category?: string; pin?: string }) => this.call<Judge>('PUT', `/admin/judges/${id}`, change)
  pickTieWinner = (category: string, teamId: string) => this.call<TieBreak>('PUT', `/ties/${category}`, { teamId })
  putRunOrder = (body: { order?: string[]; current?: string | null; timer?: 'start' | 'reset' | 'pause' | 'resume'; deliberation?: boolean; qr?: string | null }) =>
    this.call<RunOrder>('PUT', '/admin/runorder', body)
  /** `confirm`: the configured reset phrase (texts.resetPhrase, or texts.resetLockedPhrase after the lock). */
  resetEventData = (confirm: string = DEFAULT_TEXTS.resetPhrase) => this.call<{ epoch: string; scores: number }>('POST', '/admin/reset', { confirm })
  setJudgeAbsent = (id: string, absent: boolean) => this.call<{ absent: string[] }>('POST', `/admin/judges/${id}/absent`, { absent })
  putDeliberation = (d: Deliberation) => this.call<Deliberation>('PUT', '/admin/deliberation', d)
  /** Public: the event configuration without judges. */
  config = () => this.call<StoredConfig>('GET', '/config')
  /** Operator: the configuration with the judge roster (no PINs). */
  adminConfig = () => this.call<StoredConfig & { config: EventConfig }>('GET', '/admin/config')
  /** `force` accepts a change that alters the meaning of existing scores (409 has_scores otherwise). New judges' PINs come back once. */
  putConfig = (config: EventConfig, force = false) =>
    this.call<StoredConfig & { config: EventConfig; issuedPins: { id: string; name: string; pin: string }[] }>('PUT', '/admin/config', { config, force })
  loadPreset = (id: string, force = false) =>
    this.call<StoredConfig & { config: EventConfig; issuedPins: { id: string; name: string; pin: string }[] }>('POST', '/admin/preset', { id, force })
  setManualAward = (awardId: string, v: Partial<ManualAwardValue>) => this.call<ManualAwardValue & { awardId: string }>('PUT', `/admin/awards/${awardId}`, v)
  audit = () => this.call<AuditEntry[]>('GET', '/admin/audit')
}
