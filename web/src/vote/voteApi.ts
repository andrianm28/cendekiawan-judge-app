// Client for audience voting (/vote on the judging API). The voter token lives in a cookie and in localStorage,
// so clearing one of them does not give a second vote on the same device.
import { API_URL } from '../sync/api'

export interface PublicTeam { id: string; teamName: string; appName: string; university: string; deckUrl: string; videoUrl: string; appUrl: string }
export interface PublicVote {
  status: 'draft' | 'open' | 'closed'
  total: number
  teams: PublicTeam[]
  teamCodesOn: boolean
  voteCodesOn: boolean
  mine: { teamId: string } | null
  results?: { teamId: string; teamName: string; university: string; votes: number }[]
}
export interface VoteSettings { teamCodesOn: boolean; voteCodesOn: boolean; ipCap: number; ipWindowMin: number; publishResults: boolean }
export interface AdminVote {
  status: 'draft' | 'open' | 'closed'
  settings: VoteSettings
  teamCodes: Record<string, string>
  winner: { teamId: string; at: string } | null
  total: number
  results: { teamId: string; teamName: string; university: string; votes: number }[] | null
  leaders: string[]
  tie: boolean
  codes: { code: string; usedAt?: string }[]
  history: { at: string; action: string }[]
}

export class VoteError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const KEY = 'cv_voter'
const readCookie = () => document.cookie.split('; ').find((c) => c.startsWith(`${KEY}=`))?.slice(KEY.length + 1)
const read = () => { try { return localStorage.getItem(KEY) ?? undefined } catch { return undefined } }

export function storedVoterToken(): string | undefined {
  return read() ?? readCookie()
}
export function keepVoterToken(token: string) {
  try { localStorage.setItem(KEY, token) } catch { /* blocked: the cookie still holds it */ }
  document.cookie = `${KEY}=${token}; max-age=${60 * 60 * 24 * 30}; path=/; SameSite=Lax`
}

export class VoteApi {
  private base = (API_URL ?? '').replace(/\/$/, '')
  private token: string | undefined
  constructor(token?: string) {
    this.token = token
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(new Error('No answer from the server')), 10000)
    try {
      const res = await fetch(`${this.base}/vote${path}`, {
        method,
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: abort.signal,
        cache: 'no-store',
      })
      const text = await res.text()
      let data: { code?: string; message?: string } | null = null
      try { data = text ? JSON.parse(text) : null } catch { /* csv */ }
      if (!res.ok) throw new VoteError(res.status, data?.code ?? 'error', data?.message ?? res.statusText)
      return (data ?? text) as T
    } finally {
      clearTimeout(timer)
    }
  }

  /** The stored token, or a new one from the server (kept on this device). */
  async ensureToken(): Promise<string> {
    const have = storedVoterToken()
    if (have) { this.token = have; keepVoterToken(have); return have }
    const { token } = await this.call<{ token: string }>('POST', '/session')
    keepVoterToken(token)
    this.token = token
    return token
  }

  public = () => this.call<PublicVote>('GET', '/public')
  cast = (b: { teamId: string; affiliation: string; joinCode?: string; voteCode?: string }) => this.call<{ ok: true; already: boolean; teamId: string }>('POST', '/cast', b)

  admin = () => this.call<AdminVote>('GET', '/admin')
  settings = (s: Partial<VoteSettings>) => this.call<AdminVote>('PUT', '/admin/settings', s)
  open = () => this.call<AdminVote>('POST', '/admin/open', {})
  close = () => this.call<AdminVote>('POST', '/admin/close', {})
  reset = (confirm: string) => this.call<AdminVote>('POST', '/admin/reset', { confirm })
  codes = (count: number) => this.call<AdminVote>('POST', '/admin/codes', { count })
  teamCodes = () => this.call<AdminVote>('POST', '/admin/team-codes', {})
  winner = (teamId: string) => this.call<AdminVote>('POST', '/admin/winner', { teamId })
  exportCsv = () => this.call<string>('GET', '/admin/export.csv')
}

/** The page the QR code opens. */
export const voteUrl = () => `${window.location.origin}${window.location.pathname}?vote=1`
