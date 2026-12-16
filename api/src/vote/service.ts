// Audience voting for the People's Choice award. Public voters have no login: they hold a signed random voter
// token. The operator uses the normal admin session. See docs/audience-vote.md for the rules and their limits.

import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Session } from '../auth'
import { ApiError } from '../service'
import { DEFAULT_VOTE_SETTINGS, type VoteConfig, type VoteSettings, type VoteStore } from './store'

export interface VoteTeam {
  id: string
  teamName: string
  appName: string
  university: string
  deckUrl: string
  videoUrl: string
  appUrl: string
}

export interface VoteDeps {
  teams: () => Promise<VoteTeam[]>
  /** Writes the People's Choice manual award (the existing deliberation award). */
  setAward: (s: Session, teamId: string, text: string) => Promise<unknown>
}

export const RESET_PHRASE = 'RESET VOTES'
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const MAX_CODES = 500
const newCode = (len: number) => Array.from({ length: len }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
const norm = (s: unknown) => String(s ?? '').trim().toUpperCase().replace(/[\s-]/g, '')
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** CSV cells that start with a formula character are prefixed so a spreadsheet does not run them. */
const cell = (v: string | number) => {
  const s = String(v)
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

export class VoteService {
  constructor(private store: VoteStore, private secret: string, private deps: VoteDeps, private now: () => Date = () => new Date()) {}

  // ---- voter token ----

  private sign(id: string) {
    return createHmac('sha256', this.secret).update(`vote:${id}`).digest('base64url')
  }

  /** A new random voter token. The page asks once and keeps it in a cookie and localStorage. */
  newToken() {
    const id = randomBytes(16).toString('base64url')
    return { token: `v1.${id}.${this.sign(id)}` }
  }

  private voterId(token: string | undefined): string | undefined {
    const [v, id, sig] = (token ?? '').split('.')
    if (v !== 'v1' || !id || !sig) return undefined
    const want = this.sign(id)
    return same(want, sig) ? id : undefined
  }

  // ---- state ----

  private async cfg(): Promise<VoteConfig> {
    const c = await this.store.getConfig()
    return c ? { ...c, settings: { ...DEFAULT_VOTE_SETTINGS, ...c.settings } } : { status: 'draft', settings: { ...DEFAULT_VOTE_SETTINGS }, teamCodes: {} }
  }

  private async tally(teams: VoteTeam[]) {
    const votes = await this.store.listVotes()
    const rows = teams.map((t) => ({ teamId: t.id, teamName: t.teamName, university: t.university, votes: votes.filter((v) => v.teamId === t.id).length }))
      .sort((a, b) => b.votes - a.votes)
    const top = rows[0]?.votes ?? 0
    const leaders = top > 0 ? rows.filter((r) => r.votes === top).map((r) => r.teamId) : []
    return { rows, total: votes.length, leaders, tie: leaders.length > 1 }
  }

  /** Public (no login). `token` is optional and only used to say whether this voter already voted. */
  async publicView(token?: string) {
    const [c, teams, total] = await Promise.all([this.cfg(), this.deps.teams(), this.store.countVotes()])
    const id = this.voterId(token)
    const mine = id ? await this.store.getVote(id) : undefined
    const out: Record<string, unknown> = {
      status: c.status,
      total,
      teams: teams.map(({ id: tid, teamName, appName, university, deckUrl, videoUrl, appUrl }) => ({ id: tid, teamName, appName, university, deckUrl, videoUrl, appUrl })),
      teamCodesOn: c.settings.teamCodesOn,
      voteCodesOn: c.settings.voteCodesOn,
      mine: mine ? { teamId: mine.teamId } : null,
      serverTime: this.now().toISOString(),
    }
    if (c.status === 'closed' && c.settings.publishResults) out.results = (await this.tally(teams)).rows
    return out
  }

  // ---- voting ----

  async cast(token: string | undefined, ip: string | undefined, body: { teamId?: unknown; affiliation?: unknown; joinCode?: unknown; voteCode?: unknown }) {
    const c = await this.cfg()
    if (c.status === 'draft') throw new ApiError(409, 'not_open', 'Voting has not opened yet.')
    if (c.status === 'closed') throw new ApiError(409, 'voting_closed', 'Voting is closed.')
    const voterId = this.voterId(token)
    if (!voterId) throw new ApiError(401, 'bad_token', 'Reload the page and try again.')
    // Every attempt counts, including refused ones, so guessing codes is bounded too.
    const win = Math.max(1, c.settings.ipWindowMin) * 60_000
    const bucket = Math.floor(this.now().getTime() / win)
    if (!(await this.store.hit(`${ip || 'unknown'}#${bucket}`, c.settings.ipCap))) {
      throw new ApiError(429, 'rate_limited', 'Too many votes from this network. Wait a few minutes and try again.')
    }
    const teams = await this.deps.teams()
    const teamId = String(body.teamId ?? '')
    const affiliation = String(body.affiliation ?? '')
    if (!teams.some((t) => t.id === teamId)) throw new ApiError(400, 'bad_team', 'Pick one of the finalist teams.')
    if (affiliation !== 'none' && !teams.some((t) => t.id === affiliation)) throw new ApiError(400, 'bad_affiliation', 'Say whether you are on a finalist team.')

    const before = await this.store.getVote(voterId)
    if (before) return this.already(before.teamId, teamId)

    if (affiliation !== 'none') {
      if (c.settings.teamCodesOn && !(c.teamCodes[affiliation] && same(norm(body.joinCode), c.teamCodes[affiliation]))) {
        throw new ApiError(403, 'bad_team_code', 'That team code is not right.')
      }
      if (affiliation === teamId) throw new ApiError(403, 'own_team', 'You cannot vote for your own team.')
    }
    const at = this.now().toISOString()
    const code = c.settings.voteCodesOn ? norm(body.voteCode) : undefined
    if (c.settings.voteCodesOn && !code) throw new ApiError(403, 'code_required', 'You need a vote code.')
    const r = await this.store.castVote({ voterId, teamId, affiliation, at, ...(code ? { code } : {}) }, code)
    if (r === 'bad_code') throw new ApiError(403, 'bad_code', 'That vote code is not valid or was already used.')
    if (r === 'voted') return this.already((await this.store.getVote(voterId))!.teamId, teamId)
    return { ok: true, already: false, teamId }
  }

  /** A second request from the same voter: the same team is a retry (counted once); another team is refused. */
  private already(first: string, asked: string) {
    if (first === asked) return { ok: true, already: true, teamId: first }
    throw new ApiError(409, 'already_voted', 'You have already voted. A vote cannot be changed.', { teamId: first })
  }

  // ---- operator ----

  private admin(s: Session) {
    if (s.role !== 'admin') throw new ApiError(403, 'forbidden', 'Operator only')
  }

  private async save(c: VoteConfig, action: string) {
    const history = [...(c.history ?? []), { at: this.now().toISOString(), action }].slice(-50)
    await this.store.putConfig({ ...c, history })
  }

  async adminView(s: Session) {
    this.admin(s)
    const [c, teams, codes] = await Promise.all([this.cfg(), this.deps.teams(), this.store.listCodes()])
    const t = await this.tally(teams)
    return {
      status: c.status, openedAt: c.openedAt, closedAt: c.closedAt, settings: c.settings, teamCodes: c.teamCodes, winner: c.winner ?? null,
      total: t.total,
      // Per-team numbers stay hidden until the vote is closed.
      results: c.status === 'closed' ? t.rows : null,
      leaders: c.status === 'closed' ? t.leaders : [],
      tie: c.status === 'closed' && t.tie,
      codes: codes.sort((a, b) => a.code.localeCompare(b.code)),
      history: c.history ?? [],
    }
  }

  async setSettings(s: Session, body: Partial<Record<keyof VoteSettings, unknown>>) {
    this.admin(s)
    const c = await this.cfg()
    const next = { ...c.settings }
    for (const k of ['teamCodesOn', 'voteCodesOn', 'publishResults'] as const) if (body[k] !== undefined) next[k] = body[k] === true
    for (const [k, lo, hi] of [['ipCap', 1, 100000], ['ipWindowMin', 1, 120]] as const) {
      if (body[k] === undefined) continue
      const n = Number(body[k])
      if (!Number.isInteger(n) || n < lo || n > hi) throw new ApiError(400, 'bad_setting', `${k} must be a whole number from ${lo} to ${hi}`)
      next[k] = n
    }
    if (c.status !== 'draft' && (next.teamCodesOn !== c.settings.teamCodesOn || next.voteCodesOn !== c.settings.voteCodesOn)) {
      throw new ApiError(409, 'locked', 'The code rules cannot change once voting has opened. Reset the votes first.')
    }
    const teamCodes = next.teamCodesOn ? await this.ensureTeamCodes(c.teamCodes) : c.teamCodes
    await this.save({ ...c, settings: next, teamCodes }, 'settings')
    return this.adminView(s)
  }

  private async ensureTeamCodes(have: Record<string, string>, regenerate = false) {
    const out: Record<string, string> = {}
    for (const t of await this.deps.teams()) out[t.id] = !regenerate && have[t.id] ? have[t.id] : newCode(6)
    return out
  }

  async regenerateTeamCodes(s: Session) {
    this.admin(s)
    const c = await this.cfg()
    if (c.status !== 'draft') throw new ApiError(409, 'locked', 'Team codes cannot change once voting has opened.')
    await this.save({ ...c, teamCodes: await this.ensureTeamCodes(c.teamCodes, true) }, 'team_codes')
    return this.adminView(s)
  }

  async createCodes(s: Session, count: unknown) {
    this.admin(s)
    const n = Number(count)
    if (!Number.isInteger(n) || n < 1 || n > MAX_CODES) throw new ApiError(400, 'bad_count', `Ask for 1 to ${MAX_CODES} codes`)
    const c = await this.cfg()
    if (c.status === 'closed') throw new ApiError(409, 'locked', 'Voting is closed.')
    await this.store.addCodes(Array.from({ length: n }, () => newCode(6)))
    await this.save(c, `codes+${n}`)
    return this.adminView(s)
  }

  async open(s: Session) {
    this.admin(s)
    const c = await this.cfg()
    if (c.status !== 'draft') throw new ApiError(409, 'bad_state', c.status === 'open' ? 'Voting is already open.' : 'Voting is closed. Reset the votes to start again.')
    if (c.settings.voteCodesOn && !(await this.store.listCodes()).length) throw new ApiError(400, 'no_codes', 'Vote codes are on but none exist. Create some first.')
    const teamCodes = c.settings.teamCodesOn ? await this.ensureTeamCodes(c.teamCodes) : c.teamCodes
    await this.save({ ...c, status: 'open', openedAt: this.now().toISOString(), teamCodes }, 'open')
    return this.adminView(s)
  }

  async close(s: Session) {
    this.admin(s)
    const c = await this.cfg()
    if (c.status !== 'open') throw new ApiError(409, 'bad_state', 'Voting is not open.')
    await this.save({ ...c, status: 'closed', closedAt: this.now().toISOString() }, 'close')
    return this.adminView(s)
  }

  /** Deletes all votes and codes (a copy is archived first) and goes back to "not open". Settings stay. */
  async reset(s: Session, confirm: unknown) {
    this.admin(s)
    if (confirm !== RESET_PHRASE) throw new ApiError(400, 'confirm_required', `Type ${RESET_PHRASE} to confirm`)
    const c = await this.cfg()
    const at = this.now().toISOString()
    await this.store.archive(at, { config: c, votes: await this.store.listVotes(), codes: await this.store.listCodes() })
    await this.store.clear()
    const { winner: _w, openedAt: _o, closedAt: _c, ...rest } = c
    await this.save({ ...rest, status: 'draft' }, 'reset')
    return this.adminView(s)
  }

  /**
   * After the close the operator confirms which team won. It must be a team with the most votes (on a tie the
   * operator picks one of the tied teams). The pick is written to the People's Choice award on the MC sheet.
   */
  async confirmWinner(s: Session, teamId: unknown) {
    this.admin(s)
    const c = await this.cfg()
    if (c.status !== 'closed') throw new ApiError(409, 'bad_state', 'Close the voting first.')
    const teams = await this.deps.teams()
    const t = await this.tally(teams)
    const id = String(teamId ?? '')
    if (!t.leaders.includes(id)) throw new ApiError(400, 'not_a_leader', t.leaders.length ? 'Pick one of the teams with the most votes.' : 'No votes were cast.')
    const name = teams.find((x) => x.id === id)!.teamName
    await this.deps.setAward(s, id, `${name} (${t.rows.find((r) => r.teamId === id)!.votes} audience votes)`)
    await this.save({ ...c, winner: { teamId: id, at: this.now().toISOString() } }, `winner ${id}`)
    return this.adminView(s)
  }

  async exportCsv(s: Session) {
    this.admin(s)
    const c = await this.cfg()
    if (c.status !== 'closed') throw new ApiError(409, 'bad_state', 'Results can be exported after the close.')
    const t = await this.tally(await this.deps.teams())
    const lines = ['rank,team_id,team,university,votes', ...t.rows.map((r, i) => [t.rows.findIndex((x) => x.votes === r.votes) + 1, r.teamId, r.teamName, r.university, r.votes].map(cell).join(',')), `,,,total,${t.total}`]
    return { filename: 'peoples-choice-votes.csv', body: `${lines.join('\n')}\n` }
  }
}
