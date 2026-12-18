import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { makeHandler, makeVoteService } from '../handler'
import { JudgingService } from '../service'
import { memoryStore } from '../store'
import { withoutJudges } from '../../../web/src/event/config'
import { FINALE_UM_DEC_2026 } from '../../../web/src/event/presets/finale-um-dec-2026'
import { memoryVoteStore } from './store'

const SECRET = 'test-secret-test-secret-test-secret'

async function setup() {
  const store = memoryStore()
  await store.putAdminPinHash(hashPin('999999'))
  await store.putConfig({ version: 1, updatedAt: '', config: withoutJudges(structuredClone(FINALE_UM_DEC_2026)) })
  let t = Date.parse('2026-12-18T09:00:00Z')
  const now = () => new Date(t)
  const judging = new JudgingService(store, SECRET, now)
  const handler = makeHandler(judging, SECRET, undefined, undefined, makeVoteService(judging, memoryVoteStore(), SECRET, now))
  const call = async (method: string, path: string, body?: unknown, token?: string, ip = '10.0.0.1') => {
    const r = (await handler({
      requestContext: { http: { method, sourceIp: ip } } as never, rawPath: path,
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body),
    })) as { statusCode: number; body: string }
    let parsed: unknown = r.body
    try { parsed = r.body ? JSON.parse(r.body) : null } catch { /* csv */ }
    return { status: r.statusCode, body: parsed as any }
  }
  const admin = (await call('POST', '/login', { pin: '999999' })).body.token as string
  const voter = async () => (await call('POST', '/vote/session')).body.token as string
  const cast = async (token: string, teamId: string, extra: object = {}, ip?: string) =>
    call('POST', '/vote/cast', { teamId, affiliation: 'none', ...extra }, token, ip)
  const open = () => call('POST', '/vote/admin/open', {}, admin)
  const close = () => call('POST', '/vote/admin/close', {}, admin)
  return { store, call, admin, voter, cast, open, close, tick: (ms: number) => void (t += ms) }
}

describe('audience vote', () => {
  it('lists the 10 finalists without login and hides per-team counts while open', async () => {
    const s = await setup()
    await s.open()
    const a = await s.voter()
    await s.cast(a, 'f2')
    const pub = (await s.call('GET', '/vote/public')).body
    expect(pub.status).toBe('open')
    expect(pub.teams).toHaveLength(10)
    expect(pub.total).toBe(1)
    expect(JSON.stringify(pub)).not.toMatch(/votes|results/)
    const adm = (await s.call('GET', '/vote/admin', undefined, s.admin)).body
    expect(adm.results).toBeNull()
  })

  it('counts a double tap and a retry once, and refuses to change the vote', async () => {
    const s = await setup()
    await s.open()
    const a = await s.voter()
    const both = await Promise.all([s.cast(a, 'f2'), s.cast(a, 'f2')])
    expect(both.every((r) => r.status === 200)).toBe(true)
    expect(both.filter((r) => r.body.already === false)).toHaveLength(1)
    expect((await s.call('GET', '/vote/public')).body.total).toBe(1)
    const change = await s.cast(a, 'f3')
    expect(change.status).toBe(409)
    expect(change.body.code).toBe('already_voted')
    expect((await s.call('GET', '/vote/public', undefined, a)).body.mine).toEqual({ teamId: 'f2' })
    expect((await s.call('GET', '/vote/public')).body.total).toBe(1)
  })

  it('rejects a forged voter token', async () => {
    const s = await setup()
    await s.open()
    expect((await s.cast('v1.abc.def', 'f2')).status).toBe(401)
  })

  it('blocks voting for the own team on the server', async () => {
    const s = await setup()
    await s.open()
    const a = await s.voter()
    const r = await s.cast(a, 'f4', { affiliation: 'f4' })
    expect(r.status).toBe(403)
    expect(r.body.code).toBe('own_team')
    expect((await s.call('GET', '/vote/public')).body.total).toBe(0)
    // The same voter may still vote for another team.
    expect((await s.cast(a, 'f5', { affiliation: 'f4' })).status).toBe(200)
  })

  it('needs the right team join code to declare a team when join codes are on', async () => {
    const s = await setup()
    await s.call('PUT', '/vote/admin/settings', { teamCodesOn: true }, s.admin)
    await s.open()
    const code = (await s.call('GET', '/vote/admin', undefined, s.admin)).body.teamCodes.f4 as string
    expect(code).toMatch(/^[A-Z2-9]{6}$/)
    const a = await s.voter()
    expect((await s.cast(a, 'f5', { affiliation: 'f4' })).body.code).toBe('bad_team_code')
    expect((await s.cast(a, 'f4', { affiliation: 'f4', joinCode: code })).body.code).toBe('own_team')
    expect((await s.cast(a, 'f5', { affiliation: 'f4', joinCode: code.toLowerCase() })).status).toBe(200)
  })

  it('rejects votes before opening and after closing, and results show only after the close', async () => {
    const s = await setup()
    const a = await s.voter()
    expect((await s.cast(a, 'f2')).body.code).toBe('not_open')
    await s.open()
    expect((await s.cast(a, 'f2')).status).toBe(200)
    await s.close()
    const b = await s.voter()
    const late = await s.cast(b, 'f2')
    expect(late.status).toBe(409)
    expect(late.body.code).toBe('voting_closed')
    const adm = (await s.call('GET', '/vote/admin', undefined, s.admin)).body
    expect(adm.results[0]).toMatchObject({ teamId: 'f2', votes: 1 })
    // Not public unless the operator publishes it.
    expect((await s.call('GET', '/vote/public')).body.results).toBeUndefined()
    await s.call('PUT', '/vote/admin/settings', { publishResults: true }, s.admin)
    expect((await s.call('GET', '/vote/public')).body.results).toHaveLength(10)
  })

  it('public view carries no per-team counts while open, or closed and unpublished', async () => {
    const s = await setup()
    await s.open()
    await s.cast(await s.voter(), 'f2')
    let body = (await s.call('GET', '/vote/public')).body
    expect(body.results).toBeUndefined()
    await s.call('PUT', '/vote/admin/settings', { publishResults: true }, s.admin)
    body = (await s.call('GET', '/vote/public')).body
    expect(body.results).toBeUndefined() // the publish flag alone is not enough while voting is open
    expect(JSON.stringify(body)).not.toMatch(/"votes"/)
    await s.close()
    body = (await s.call('GET', '/vote/public')).body
    expect(body.results).toHaveLength(10)
    expect(Object.keys(body.results[0]).sort()).toEqual(['teamId', 'teamName', 'university', 'votes'])
  })

  it('shows a tie to the operator and lets only a tied team become the winner', async () => {
    const s = await setup()
    await s.open()
    for (const team of ['f2', 'f2', 'f3', 'f3', 'f4']) await s.cast(await s.voter(), team)
    await s.close()
    const adm = (await s.call('GET', '/vote/admin', undefined, s.admin)).body
    expect(adm.tie).toBe(true)
    expect(adm.leaders.sort()).toEqual(['f2', 'f3'])
    expect((await s.call('POST', '/vote/admin/winner', { teamId: 'f4' }, s.admin)).body.code).toBe('not_a_leader')
    const ok = await s.call('POST', '/vote/admin/winner', { teamId: 'f3' }, s.admin)
    expect(ok.status).toBe(200)
    expect(ok.body.winner.teamId).toBe('f3')
    // It reached the People's Choice award on the MC sheet.
    const state = (await s.call('GET', '/state', undefined, s.admin)).body
    expect(state.deliberation.manual['peoples-choice']).toMatchObject({ teamId: 'f3' })
  })

  it('limits attempts per network address per window and frees them in the next window', async () => {
    const s = await setup()
    await s.call('PUT', '/vote/admin/settings', { ipCap: 3, ipWindowMin: 10 }, s.admin)
    await s.open()
    const ok = await Promise.all([1, 2, 3].map(async () => s.cast(await s.voter(), 'f2')))
    expect(ok.map((r) => r.status)).toEqual([200, 200, 200])
    const over = await s.cast(await s.voter(), 'f2')
    expect(over.status).toBe(429)
    expect(over.body.code).toBe('rate_limited')
    // Another address is not affected.
    expect((await s.cast(await s.voter(), 'f2', {}, '10.0.0.2')).status).toBe(200)
    s.tick(11 * 60_000)
    expect((await s.cast(await s.voter(), 'f2')).status).toBe(200)
  })

  it('with vote codes on, each code works once and a missing code is refused', async () => {
    const s = await setup()
    await s.call('PUT', '/vote/admin/settings', { voteCodesOn: true }, s.admin)
    expect((await s.open()).body.code).toBe('no_codes')
    await s.call('POST', '/vote/admin/codes', { count: 2 }, s.admin)
    await s.open()
    const [c1, c2] = ((await s.call('GET', '/vote/admin', undefined, s.admin)).body.codes as { code: string }[]).map((c) => c.code)
    const a = await s.voter()
    expect((await s.cast(a, 'f2')).body.code).toBe('code_required')
    expect((await s.cast(a, 'f2', { voteCode: 'NOPE00' })).body.code).toBe('bad_code')
    expect((await s.cast(a, 'f2', { voteCode: c1 })).status).toBe(200)
    // A second device with the same code is refused; a new code works.
    expect((await s.cast(await s.voter(), 'f3', { voteCode: c1 })).body.code).toBe('bad_code')
    expect((await s.cast(await s.voter(), 'f3', { voteCode: c2 })).status).toBe(200)
  })

  it('locks the code rules once open, protects the operator routes, resets only with the phrase, exports CSV', async () => {
    const s = await setup()
    expect((await s.call('GET', '/vote/admin')).status).toBe(401)
    await s.open()
    expect((await s.call('PUT', '/vote/admin/settings', { voteCodesOn: true }, s.admin)).body.code).toBe('locked')
    await s.cast(await s.voter(), 'f2')
    expect((await s.call('GET', '/vote/admin/export.csv', undefined, s.admin)).status).toBe(409)
    await s.close()
    const csv = await s.call('GET', '/vote/admin/export.csv', undefined, s.admin)
    expect(csv.body).toContain('1,f2,')
    expect((await s.call('POST', '/vote/admin/reset', { confirm: 'no' }, s.admin)).status).toBe(400)
    const r = await s.call('POST', '/vote/admin/reset', { confirm: 'RESET VOTES' }, s.admin)
    expect(r.body.status).toBe('draft')
    expect(r.body.total).toBe(0)
  })

  it('stores no address or name with a vote', async () => {
    const s = await setup()
    await s.open()
    await s.cast(await s.voter(), 'f2')
    const rows = await (async () => {
      const csv = await s.close().then(() => s.call('GET', '/vote/admin', undefined, s.admin))
      return JSON.stringify(csv.body)
    })()
    expect(rows).not.toContain('10.0.0.1')
  })
})
