// Finale API: one interface, two implementations (the real fetch client here, an in-memory mock in mockApi.ts).
import type { FinaleResults } from './domain/score'
import {
  FinaleApiError, type EvidenceBody, type EvidenceFacts, type Finalist, type FinaleJudge, type JudgeFinaleConfig, type LoginResult, type ProgressEvidence,
  type SheetBody, type SheetRecord, type StoredFinaleConfig,
} from './domain/types'
import type { FinaleConfig } from './domain/types'
import { createMockApi } from './mockApi'

export const FIN_API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined
const TIMEOUT_MS = 10_000

export interface JudgeState {
  configVersion: number
  serverTime: string
  locked: boolean
  deadline: string | null
  judge: FinaleJudge
  absent: boolean
  finalists: Finalist[]
  sheets: SheetRecord[]
  /** Technical judges: their own evidence records. */
  evidence?: ProgressEvidence[]
  /** General judges: neutral facts only. */
  facts?: EvidenceFacts[]
}
export interface AdminState {
  configVersion: number
  serverTime: string
  locked: boolean
  deadline: string | null
  finalists: Finalist[]
  judges: FinaleJudge[]
  absent: string[]
  sheets: SheetRecord[]
  evidence: ProgressEvidence[]
  manualOrder: string[]
}
export type Results = FinaleResults & { locked: boolean }
export type JudgeConfigReply = { version: number; updatedAt: string; config: JudgeFinaleConfig }
export type ConfigReply = JudgeConfigReply | StoredFinaleConfig
export interface AuditRow { at: string; actor: string; action: string; detail: Record<string, unknown> }

export interface FinaleApi {
  login(pin: string): Promise<LoginResult>
  publicConfig(): Promise<{ eventName: string; title: string }>
  /** Judges get their group's criteria without weights; the operator gets the whole configuration. */
  config(): Promise<ConfigReply>
  /** Judge or technical judge. 401 logs out. */
  state(): Promise<JudgeState>
  /** 409 stale (current = stored copy); 423 locked | deadline | absent. */
  saveScore(teamId: string, body: SheetBody): Promise<SheetRecord>
  saveEvidence(teamId: string, body: EvidenceBody): Promise<ProgressEvidence>
  adminState(): Promise<AdminState>
  results(): Promise<Results>
  setLocked(locked: boolean, force?: boolean): Promise<{ locked: boolean }>
  setAbsent(judgeId: string, absent: boolean): Promise<unknown>
  putManualOrder(order: string[]): Promise<unknown>
  correctScore(judgeId: string, teamId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'backupVideo'> & { reason: string }): Promise<SheetRecord>
  saveConfig(config: FinaleConfig, force?: boolean): Promise<StoredFinaleConfig>
  exportCsv(kind: 'leaderboard' | 'sheets'): Promise<string>
  audit(): Promise<AuditRow[]>
  withToken(token: string): FinaleApi
}

export class HttpFinaleApi implements FinaleApi {
  private readonly root: string
  private readonly token?: string
  constructor(root: string, token?: string) {
    this.root = root.replace(/\/$/, '')
    this.token = token
  }
  withToken(token: string) { return new HttpFinaleApi(this.root, token) }
  private async raw(method: string, path: string, body?: unknown): Promise<Response> {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(new Error('No answer from the server')), TIMEOUT_MS)
    try {
      return await fetch(`${this.root}/fin${path}`, {
        method,
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
      })
    } finally { clearTimeout(timer) }
  }
  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.raw(method, path, body)
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    if (!res.ok) throw new FinaleApiError(res.status, data?.code ?? 'error', data?.message ?? res.statusText, data?.current)
    return data as T
  }
  private async text(path: string) {
    const res = await this.raw('GET', path)
    if (!res.ok) throw new FinaleApiError(res.status, 'error', res.statusText)
    return res.text()
  }
  login = (pin: string) => this.call<LoginResult>('POST', '/login', { pin })
  publicConfig = () => this.call<{ eventName: string; title: string }>('GET', '/public-config')
  config = () => this.call<ConfigReply>('GET', '/config')
  state = () => this.call<JudgeState>('GET', '/state')
  saveScore = (teamId: string, body: SheetBody) => this.call<SheetRecord>('PUT', `/scores/${encodeURIComponent(teamId)}`, body)
  saveEvidence = (teamId: string, body: EvidenceBody) => this.call<ProgressEvidence>('PUT', `/evidence/${encodeURIComponent(teamId)}`, body)
  adminState = () => this.call<AdminState>('GET', '/state')
  results = () => this.call<Results>('GET', '/admin/results')
  setLocked = (locked: boolean, force?: boolean) => this.call<{ locked: boolean }>('POST', '/admin/lock', { locked, force })
  setAbsent = (judgeId: string, absent: boolean) => this.call('POST', `/admin/judges/${encodeURIComponent(judgeId)}/absent`, { absent })
  putManualOrder = (order: string[]) => this.call('PUT', '/admin/manual-order', { order })
  correctScore = (judgeId: string, teamId: string, body: Pick<SheetBody, 'sheet' | 'note' | 'backupVideo'> & { reason: string }) =>
    this.call<SheetRecord>('PUT', `/admin/scores/${encodeURIComponent(judgeId)}/${encodeURIComponent(teamId)}`, body)
  saveConfig = (config: FinaleConfig, force?: boolean) => this.call<StoredFinaleConfig>('PUT', '/admin/config', { config, force })
  exportCsv = (kind: 'leaderboard' | 'sheets') => this.text(`/admin/export/${kind}.csv`)
  audit = () => this.call<AuditRow[]>('GET', '/admin/audit')
}

/** The real client when VITE_API_URL is set, else the in-memory mock (demo PINs: see mockApi.ts). */
export const createFinaleApi = (): FinaleApi => (FIN_API_URL ? new HttpFinaleApi(FIN_API_URL) : createMockApi())
