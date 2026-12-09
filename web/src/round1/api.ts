// Round 1 API: one interface, two implementations (real fetch client here, in-memory mock in mockApi.ts).
import { createMockApi } from './mockApi'
import { DEFAULT_CONFIG } from './domain/defaults'
import {
  ApiError, type AdminState, type AssignmentSaved, type AssignResult, type AuditEntry, type Entry, type ImportResult, type JudgeState, type LoginResult,
  type Status, type AppFeedback, type PublicConfig, type R1Judge, type Results, type SheetBody, type SheetRecord, type StageStatus, type StoredConfig,
} from './types'

export const R1_API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined

/** Request timeout in ms. Starts from the default configuration; the app sets it from timing.requestTimeoutMs once the config is loaded. */
let timeoutMs = DEFAULT_CONFIG.timing.requestTimeoutMs
export const setRequestTimeout = (ms: number) => { timeoutMs = ms }

export interface Round1Api {
  login(pin: string): Promise<LoginResult>
  /** POST /r1/login/google with a Google ID token: operator session for an allowed-domain account. 401 sso_failed, 403 sso_off. */
  loginGoogle(credential: string): Promise<LoginResult>
  /** GET /r1/public-config: no PIN needed (login screen). */
  publicConfig(): Promise<PublicConfig>
  /** GET /r1/config. */
  config(): Promise<StoredConfig>
  /** PUT /r1/admin/config. 400 bad_config (errors in `current`), 409 has_scores unless force. */
  saveConfig(config: unknown, force?: boolean): Promise<StoredConfig>
  /** GET /r1/stages. */
  stages(): Promise<StageStatus[]>
  /** Judge: GET /r1/state/{stage}. 409 stage_not_open. */
  judgeState(stageId: string): Promise<JudgeState>
  /** Admin: GET /r1/state/{stage}. */
  adminState(stageId: string): Promise<AdminState>
  /** Stale version -> ApiError 409 with `current`; locked stage -> 423 code 'locked'; absent judge -> 423 code 'absent'. */
  saveScore(stageId: string, entryId: string, body: SheetBody): Promise<SheetRecord>
  results(stageId: string): Promise<Results>
  /** 409 has_scores when submitted sheets exist, unless force. */
  importData(data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }): Promise<ImportResult>
  assign(stageId: string, opts: { k?: number; dryRun?: boolean }): Promise<AssignResult>
  /** 409 conflict | has_sheet. */
  setAssignment(stageId: string, entryId: string, judgeIds: string[]): Promise<AssignmentSaved>
  setAbsent(judgeId: string, absent: boolean): Promise<unknown>
  correctScore(stageId: string, judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'feedback' | 'status'> & { reason: string }): Promise<SheetRecord>
  setLocked(stageId: string, locked: boolean): Promise<unknown>
  /** Pick the entries that go on from a tie across the cut line (exactly cutLine.slots of the tied ones). */
  resolveTie(stageId: string, keep: string[]): Promise<Results>
  /** Open a later stage from the previous stage's shortlist. 409 previous_not_locked | tie_unresolved | incomplete_entries (unless force). */
  openStage(stageId: string, force?: boolean): Promise<{ stageId: string; shortlist: string[] }>
  exportCsv(stageId: string): Promise<string>
  audit(): Promise<AuditEntry[]>
  /** Admin: GET /r1/admin/status/{stage}, the numbers of the Status tab. 403 for a judge. */
  status(stageId: string): Promise<Status>
  /** Judge: send feedback about the app (idempotent by id). 403 feedback_off, 400 bad_feedback. */
  sendFeedback(body: { id: string; category: string; text: string; screen: string; device: string }): Promise<AppFeedback>
  /** Judge: own app feedback. Admin: all of it. Newest first. */
  listFeedback(): Promise<AppFeedback[]>
  /** Admin: app feedback as CSV. */
  feedbackCsv(): Promise<string>
  /** The reset phrase from the configuration's texts (the locked one once any stage is locked). */
  reset(confirm: string): Promise<unknown>
  /** A copy of this client carrying the session token. */
  withToken(token: string): Round1Api
}

/** Accept the sheets as an array or as an object keyed by entry id. */
const asList = <T>(v: T[] | Record<string, T> | undefined): T[] => (Array.isArray(v) ? v : Object.values(v ?? {}))

export class HttpRound1Api implements Round1Api {
  private readonly base: string
  private readonly token?: string
  constructor(base: string, token?: string) {
    this.base = base.replace(/\/$/, '') + '/r1'
    this.token = token
  }
  withToken(token: string) { return new HttpRound1Api(this.base.slice(0, -3), token) }

  private async raw(method: string, path: string, body?: unknown): Promise<Response> {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(new Error('No answer from the server')), timeoutMs)
    try {
      return await fetch(this.base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }
  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.raw(method, path, body)
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, data?.code ?? 'error', data?.message ?? res.statusText, data?.current)
    return data as T
  }

  login = (pin: string) => this.call<LoginResult>('POST', '/login', { pin })
  loginGoogle = (credential: string) => this.call<LoginResult>('POST', '/login/google', { credential })
  publicConfig = () => this.call<PublicConfig>('GET', '/public-config')
  config = () => this.call<StoredConfig>('GET', '/config')
  saveConfig = (config: unknown, force?: boolean) => this.call<StoredConfig>('PUT', '/admin/config', { config, force })
  stages = () => this.call<StageStatus[]>('GET', '/stages')
  judgeState = async (stageId: string) => {
    const s = await this.call<JudgeState>('GET', `/state/${encodeURIComponent(stageId)}`)
    return { ...s, sheets: asList(s.sheets) }
  }
  adminState = async (stageId: string) => {
    const s = await this.call<AdminState>('GET', `/state/${encodeURIComponent(stageId)}`)
    return { ...s, sheets: asList(s.sheets), absent: s.absent ?? [], assignments: s.assignments ?? {} }
  }
  private stage = (stageId: string) => `/admin/stages/${encodeURIComponent(stageId)}`
  saveScore = (stageId: string, entryId: string, body: SheetBody) =>
    this.call<SheetRecord>('PUT', `/scores/${encodeURIComponent(stageId)}/${encodeURIComponent(entryId)}`, body)
  results = (stageId: string) => this.call<Results>('GET', `${this.stage(stageId)}/results`)
  importData = (data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }) => this.call<ImportResult>('PUT', '/admin/import', data)
  assign = (stageId: string, opts: { k?: number; dryRun?: boolean }) => this.call<AssignResult>('POST', `${this.stage(stageId)}/assign`, opts)
  setAssignment = (stageId: string, entryId: string, judgeIds: string[]) =>
    this.call<AssignmentSaved>('PUT', `${this.stage(stageId)}/assignments/${encodeURIComponent(entryId)}`, { judgeIds })
  setAbsent = (judgeId: string, absent: boolean) => this.call('POST', `/admin/judges/${encodeURIComponent(judgeId)}/absent`, { absent })
  correctScore = (stageId: string, judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'feedback' | 'status'> & { reason: string }) =>
    this.call<SheetRecord>('PUT', `${this.stage(stageId)}/scores/${encodeURIComponent(judgeId)}/${encodeURIComponent(entryId)}`, body)
  setLocked = (stageId: string, locked: boolean) => this.call('POST', `${this.stage(stageId)}/lock`, { locked })
  resolveTie = (stageId: string, keep: string[]) => this.call<Results>('POST', `${this.stage(stageId)}/resolve`, { keep })
  openStage = (stageId: string, force?: boolean) => this.call<{ stageId: string; shortlist: string[] }>('POST', `${this.stage(stageId)}/open`, { force })
  exportCsv = async (stageId: string) => {
    const res = await this.raw('GET', `${this.stage(stageId)}/export.csv`)
    if (!res.ok) throw new ApiError(res.status, 'error', res.statusText)
    return res.text()
  }
  audit = () => this.call<AuditEntry[]>('GET', '/admin/audit')
  status = (stageId: string) => this.call<Status>('GET', `/admin/status/${encodeURIComponent(stageId)}`)
  reset = (confirm: string) => this.call('POST', '/admin/reset', { confirm })
  sendFeedback = (body: { id: string; category: string; text: string; screen: string; device: string }) => this.call<AppFeedback>('POST', '/feedback', body)
  listFeedback = () => this.call<AppFeedback[]>('GET', '/feedback')
  feedbackCsv = async () => {
    const res = await this.raw('GET', '/admin/feedback.csv')
    if (!res.ok) throw new ApiError(res.status, 'error', res.statusText)
    return res.text()
  }
}

/** The real client when VITE_API_URL is set, else the in-memory mock (demo PINs: see ./demo.ts). */
export const createApi = (): Round1Api => (R1_API_URL ? new HttpRound1Api(R1_API_URL) : createMockApi())
