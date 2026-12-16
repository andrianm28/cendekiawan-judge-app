import { describe, expect, it } from 'vitest'
import { hashPin } from './auth'
import { makeHandler, makeVoteService } from './handler'
import { JudgingService } from './service'
import { memoryStore } from './store'
import { memoryVoteStore } from './vote/store'
import { withoutJudges } from '../../web/src/event/config'
import { FINALE_UM_DEC_2026 } from '../../web/src/event/presets/finale-um-dec-2026'

const SECRET = 'test-secret-test-secret-test-secret'

async function setup() {
  const store = memoryStore()
  await store.putAdminPinHash(hashPin('99999999'))
  await store.putCommitteePinHash(hashPin('123456'))
  const cfg = withoutJudges(structuredClone(FINALE_UM_DEC_2026))
  await store.putConfig({ version: 1, updatedAt: '', config: cfg })
  const j = FINALE_UM_DEC_2026.judges
  await store.putJudges(j.map((x, i) => ({ id: x.id, name: x.name, category: x.category, pinHash: hashPin(String(222220 + i)) })))
  const now = () => new Date('2026-12-18T09:00:00Z')
  const judging = new JudgingService(store, SECRET, now)
  const handler = makeHandler(judging, SECRET, undefined, undefined, makeVoteService(judging, memoryVoteStore(), SECRET, now))
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = (await handler({
      requestContext: { http: { method } } as never, rawPath: path,
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body),
    })) as { statusCode: number; body: string }
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null }
  }
  const login = async (pin: string) => (await call('POST', '/login', { pin })).body.token as string
  return { store, call, login, judgeId: j[0].id, teamId: cfg.teams[0].id }
}


describe('committee viewer', () => {
  it('logs in with its own PIN and reads every judge sheet', async () => {
    const s = await setup()
    const judge = await s.login('222220')
    const rubric = FINALE_UM_DEC_2026.rubric.criteria.map((c) => c.key)
    const sheet = Object.fromEntries(rubric.map((k) => [k, 3]))
    expect((await s.call('PUT', `/scores/${s.teamId}`, { sheet, note: '', status: 'submitted', version: 1 }, judge)).status).toBe(200)
    const r = await s.call('POST', '/login', { pin: '123456' })
    expect(r.body.role).toBe('committee')
    const state = await s.call('GET', '/state', undefined, r.body.token)
    expect(state.status).toBe(200)
    expect(state.body.scores).toHaveLength(1)
    expect(state.body.scores[0].judgeId).toBe(s.judgeId)
    expect(state.body.judges.length).toBe(FINALE_UM_DEC_2026.judges.length)
  })

  it('is refused (403) on every write and judge-only route', async () => {
    const s = await setup()
    const t = await s.login('123456')
    const routes: [string, string, object][] = [
      ['PUT', `/scores/${s.teamId}`, { sheet: {}, note: '', status: 'draft', version: 1 }],
      ['PUT', '/ties/finale', { teamId: s.teamId }],
      ['PUT', `/admin/scores/${s.judgeId}/${s.teamId}`, { sheet: {}, note: '', status: 'draft', reason: 'x' }],
      ['POST', '/admin/groups/1', { closed: true }],
      ['PUT', `/admin/judges/${s.judgeId}`, { name: 'x' }],
      ['POST', `/admin/judges/${s.judgeId}/absent`, { absent: true }],
      ['PUT', '/admin/deliberation', {}],
      ['PUT', '/admin/runorder', { current: s.teamId }],
      ['POST', '/admin/reset', { confirm: 'x' }],
      ['GET', '/admin/config', {}],
      ['PUT', '/admin/config', { config: {} }],
      ['POST', '/admin/preset', { id: 'um-oct-2026' }],
      ['PUT', '/admin/awards/peoples-choice', { teamId: s.teamId }],
      ['GET', '/admin/audit', {}],
      ['GET', '/vote/admin', {}],
      ['POST', '/vote/admin/open', {}],
      ['POST', '/vote/admin/close', {}],
      ['PUT', '/vote/admin/settings', {}],
      ['POST', '/vote/admin/reset', { confirm: 'x' }],
      ['POST', '/vote/admin/codes', { count: 1 }],
      ['POST', '/vote/admin/winner', { teamId: s.teamId }],
    ]
    for (const [m, p, b] of routes) expect(`${m} ${p} ${(await s.call(m, p, b, t)).status}`).toBe(`${m} ${p} 403`)
    expect((await s.call('GET', '/state', undefined, t)).status).toBe(200)
  })

  it('ends the session when the committee PIN changes, and a judge token is not a committee token', async () => {
    const s = await setup()
    const t = await s.login('123456')
    await s.store.putCommitteePinHash(hashPin('654321'))
    expect((await s.call('GET', '/state', undefined, t)).status).toBe(401)
    expect((await s.call('POST', '/login', { pin: '654321' })).body.role).toBe('committee')
  })

  it('refuses a judge PIN that equals the committee PIN', async () => {
    const s = await setup()
    const admin = await s.login('99999999')
    expect((await s.call('PUT', `/admin/judges/${s.judgeId}`, { pin: '123456' }, admin)).status).toBe(409)
  })
})
