// Round 1 API: one interface, two implementations (real fetch client here, in-memory mock in mockApi.ts).
import { createMockApi } from './mockApi'
import {
  ApiError, type AdminState, type AssignmentSaved, type AssignResult, type AuditEntry, type Entry, type ImportResult, type JudgeState, type LoginResult,
  type R1Judge, type Results, type SheetBody, type SheetRecord,
} from './types'

export const R1_API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined
export const TIMEOUT_MS = 8000

export interface Round1Api {
  login(pin: string): Promise<LoginResult>
  /** Judge: GET /r1/state. */
  judgeState(): Promise<JudgeState>
  /** Admin: GET /r1/state. */
  adminState(): Promise<AdminState>
  /** Stale version -> ApiError 409 with `current`; locked round -> 423 code 'locked'; absent judge -> 423 code 'absent'. */
  saveScore(entryId: string, body: SheetBody): Promise<SheetRecord>
  results(): Promise<Results>
  /** 409 has_scores when submitted sheets exist, unless force. */
  importData(data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }): Promise<ImportResult>
  assign(opts: { k?: number; dryRun?: boolean }): Promise<AssignResult>
  /** 409 conflict | has_sheet. */
  setAssignment(entryId: string, judgeIds: string[]): Promise<AssignmentSaved>
  setAbsent(judgeId: string, absent: boolean): Promise<unknown>
  correctScore(judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'status'> & { reason: string }): Promise<SheetRecord>
  setLocked(locked: boolean): Promise<unknown>
  exportCsv(): Promise<string>
  audit(): Promise<AuditEntry[]>
  /** RESET_PHRASE, or RESET_LOCKED_PHRASE once the round is locked (domain/defaults). */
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
    const timer = setTimeout(() => abort.abort(new Error('No answer from the server')), TIMEOUT_MS)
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
  judgeState = async () => {
    const s = await this.call<JudgeState>('GET', '/state')
    return { ...s, sheets: asList(s.sheets) }
  }
  adminState = async () => {
    const s = await this.call<AdminState>('GET', '/state')
    return { ...s, sheets: asList(s.sheets), absent: s.absent ?? [], assignments: s.assignments ?? {} }
  }
  saveScore = (entryId: string, body: SheetBody) => this.call<SheetRecord>('PUT', `/scores/${encodeURIComponent(entryId)}`, body)
  results = () => this.call<Results>('GET', '/admin/results')
  importData = (data: { entries: Entry[]; judges: R1Judge[]; force?: boolean }) => this.call<ImportResult>('PUT', '/admin/import', data)
  assign = (opts: { k?: number; dryRun?: boolean }) => this.call<AssignResult>('POST', '/admin/assign', opts)
  setAssignment = (entryId: string, judgeIds: string[]) => this.call<AssignmentSaved>('PUT', `/admin/assignments/${encodeURIComponent(entryId)}`, { judgeIds })
  setAbsent = (judgeId: string, absent: boolean) => this.call('POST', `/admin/judges/${encodeURIComponent(judgeId)}/absent`, { absent })
  correctScore = (judgeId: string, entryId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'status'> & { reason: string }) =>
    this.call<SheetRecord>('PUT', `/admin/scores/${encodeURIComponent(judgeId)}/${encodeURIComponent(entryId)}`, body)
  setLocked = (locked: boolean) => this.call('POST', '/admin/lock', { locked })
  exportCsv = async () => {
    const res = await this.raw('GET', '/admin/export.csv')
    if (!res.ok) throw new ApiError(res.status, 'error', res.statusText)
    return res.text()
  }
  audit = () => this.call<AuditEntry[]>('GET', '/admin/audit')
  reset = (confirm: string) => this.call('POST', '/admin/reset', { confirm })
}

/** The real client when VITE_API_URL is set, else the in-memory mock (demo PINs 111111..777777, operator 99999999). */
export const createApi = (): Round1Api => (R1_API_URL ? new HttpRound1Api(R1_API_URL) : createMockApi())
