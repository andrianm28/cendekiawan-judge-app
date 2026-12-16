// Storage seam for audience voting (People's Choice): an in-memory store for tests, DynamoDB in AWS.
// A vote holds a random voter id, the team and the voter's declared affiliation. No name, email or IP.

export type VoteStatus = 'draft' | 'open' | 'closed'

export interface VoteSettings {
  /** Finalist-team voters must type their team's join code to declare that team. Default off. */
  teamCodesOn: boolean
  /** Every vote needs one operator-issued one-time code. Default off. */
  voteCodesOn: boolean
  /** Vote attempts allowed per network address per window. Generous: a venue Wi-Fi shares one address. */
  ipCap: number
  ipWindowMin: number
  /** After the close, the public page may show the per-team result. Default off (the MC announces it). */
  publishResults: boolean
}

export const DEFAULT_VOTE_SETTINGS: VoteSettings = { teamCodesOn: false, voteCodesOn: false, ipCap: 300, ipWindowMin: 10, publishResults: false }

export interface VoteConfig {
  status: VoteStatus
  openedAt?: string
  closedAt?: string
  settings: VoteSettings
  /** teamId -> join code (shown to the operator only). */
  teamCodes: Record<string, string>
  /** The operator's confirmed winner, once fed into the People's Choice award. */
  winner?: { teamId: string; at: string }
  /** The last 50 operator actions (open, close, reset...). */
  history?: { at: string; action: string }[]
}

export interface VoteRecord {
  voterId: string
  teamId: string
  /** Team id the voter declared, or 'none'. */
  affiliation: string
  at: string
  /** One-time code used, when codes are on. */
  code?: string
}

export interface VoteCodeRow { code: string; usedAt?: string }

/** 'ok' stored; 'voted' this voter id already has a vote; 'bad_code' the code is unknown or already used. */
export type CastResult = 'ok' | 'voted' | 'bad_code'

export interface VoteStore {
  getConfig(): Promise<VoteConfig | undefined>
  putConfig(c: VoteConfig): Promise<void>
  /** Atomic: stores the vote only if this voter id has none and (when `code` is given) the code is unused, marking it used. */
  castVote(v: VoteRecord, code?: string): Promise<CastResult>
  getVote(voterId: string): Promise<VoteRecord | undefined>
  listVotes(): Promise<VoteRecord[]>
  countVotes(): Promise<number>
  addCodes(codes: string[]): Promise<void>
  listCodes(): Promise<VoteCodeRow[]>
  /** Atomically counts one attempt in `key`; false (and no count) once `cap` is reached. */
  hit(key: string, cap: number): Promise<boolean>
  /** Deletes votes, vote codes and rate counters. The configuration is kept by the caller. */
  clear(): Promise<void>
  archive(id: string, snapshot: unknown): Promise<void>
}

export function memoryVoteStore(): VoteStore {
  let config: VoteConfig | undefined
  const votes = new Map<string, VoteRecord>()
  const codes = new Map<string, string | undefined>()
  const hits = new Map<string, number>()
  const archives = new Map<string, unknown>()
  const clone = <T>(x: T): T => structuredClone(x)
  return {
    getConfig: async () => clone(config),
    putConfig: async (c) => void (config = clone(c)),
    castVote: async (v, code) => {
      if (votes.has(v.voterId)) return 'voted'
      if (code !== undefined && (!codes.has(code) || codes.get(code) !== undefined)) return 'bad_code'
      if (code !== undefined) codes.set(code, v.at)
      votes.set(v.voterId, clone(v))
      return 'ok'
    },
    getVote: async (id) => clone(votes.get(id)),
    listVotes: async () => [...votes.values()].map(clone),
    countVotes: async () => votes.size,
    addCodes: async (list) => list.forEach((c) => { if (!codes.has(c)) codes.set(c, undefined) }),
    listCodes: async () => [...codes].map(([code, usedAt]) => ({ code, usedAt })),
    hit: async (key, cap) => {
      const n = hits.get(key) ?? 0
      if (n >= cap) return false
      hits.set(key, n + 1)
      return true
    },
    clear: async () => { votes.clear(); codes.clear(); hits.clear() },
    archive: async (id, s) => void archives.set(id, clone(s)),
  }
}
