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
  await store.putPresenterPinHash(hashPin('123456'))
  const cfg = withoutJudges(structuredClone(FINALE_UM_DEC_2026))
  cfg.teams[0].deckUrl = 'https://example.com/deck-0.pdf'
  cfg.teams[1].deckUrl = 'https://example.com/deck-1.pdf'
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
  return { store, call, login, judgeId: j[0].id, cfg }
}

describe('presenter (stage laptop)', () => {
  it('logs in with its own PIN and reads only the current team, with no scores or judges', async () => {
    const s = await setup()
    const [a, b] = s.cfg.teams
    const admin = await s.login('99999999')
    expect((await s.call('PUT', '/admin/runorder', { current: a.id }, admin)).status).toBe(200)
    const r = await s.call('POST', '/login', { pin: '123456' })
    expect(r.body.role).toBe('presenter')
    const state = await s.call('GET', '/state', undefined, r.body.token)
    expect(state.status).toBe(200)
    expect(state.body.team.id).toBe(a.id)
    expect(state.body.team.deckUrl).toBe('https://example.com/deck-0.pdf')
    expect(Object.keys(state.body).sort()).toEqual(['configVersion', 'qr', 'runOrder', 'serverTime', 'team'])
    const text = JSON.stringify(state.body)
    expect(text).not.toContain('deck-1')
    expect(text).not.toContain(b.id)
    expect(text).not.toContain(FINALE_UM_DEC_2026.judges[0].name)
    // It follows the operator: a new current team shows up on the next read.
    await s.call('PUT', '/admin/runorder', { current: b.id }, admin)
    expect((await s.call('GET', '/state', undefined, r.body.token)).body.team.id).toBe(b.id)
  })

  it('sends inputTextUrl only for the team that has one', async () => {
    const s = await setup()
    const [a, b] = s.cfg.teams
    const cur = (await s.store.getConfig())!
    cur.config.teams[0].inputTextUrl = 'https://gist.github.com/x/1'
    await s.store.putConfig(cur)
    const admin = await s.login('99999999')
    const tok = await s.login('123456')
    await s.call('PUT', '/admin/runorder', { current: a.id }, admin)
    expect((await s.call('GET', '/state', undefined, tok)).body.team.inputTextUrl).toBe('https://gist.github.com/x/1')
    await s.call('PUT', '/admin/runorder', { current: b.id }, admin)
    expect('inputTextUrl' in (await s.call('GET', '/state', undefined, tok)).body.team).toBe(false)
  })

  it('the operator shows a team QR; screens read it; only the operator can write it; the timer start hides it', async () => {
    const s = await setup()
    const [a, b] = s.cfg.teams
    const admin = await s.login('99999999')
    const pres = await s.login('123456')
    const judge = await s.login('222220')
    await s.call('PUT', '/admin/runorder', { current: a.id }, admin)
    expect((await s.call('PUT', '/admin/runorder', { qr: b.id }, pres)).status).toBe(403)
    expect((await s.call('PUT', '/admin/runorder', { qr: b.id }, judge)).status).toBe(403)
    expect((await s.call('PUT', '/admin/runorder', { qr: 'nope' }, admin)).status).toBe(400)
    expect((await s.call('GET', '/state', undefined, pres)).body.qr).toBeNull()
    expect((await s.call('PUT', '/admin/runorder', { qr: b.id }, admin)).body.qrTeam).toBe(b.id)
    const st = (await s.call('GET', '/state', undefined, pres)).body
    expect(st.qr).toEqual({ id: b.id, appName: b.appName, teamName: b.teamName })
    expect((await s.call('GET', '/stage')).body.runOrder.qrTeam).toBe(b.id)
    // Other updates keep it; starting the timer hides it.
    expect((await s.call('PUT', '/admin/runorder', { deliberation: false }, admin)).body.qrTeam).toBe(b.id)
    expect((await s.call('PUT', '/admin/runorder', { timer: 'start' }, admin)).body.qrTeam).toBeNull()
    expect((await s.call('GET', '/stage')).body.runOrder.qrTeam).toBeNull()
    await s.call('PUT', '/admin/runorder', { qr: a.id }, admin)
    expect((await s.call('PUT', '/admin/runorder', { qr: null }, admin)).body.qrTeam).toBeNull()
  })

  it('is refused (403) on every write and admin route', async () => {
    const s = await setup()
    const t = await s.login('123456')
    const teamId = s.cfg.teams[0].id
    const routes: [string, string, object][] = [
      ['PUT', `/scores/${teamId}`, { sheet: {}, note: '', status: 'draft', version: 1 }],
      ['PUT', '/ties/finale', { teamId }],
      ['PUT', `/admin/scores/${s.judgeId}/${teamId}`, { sheet: {}, note: '', status: 'draft', reason: 'x' }],
      ['POST', '/admin/groups/1', { closed: true }],
      ['PUT', `/admin/judges/${s.judgeId}`, { name: 'x' }],
      ['POST', `/admin/judges/${s.judgeId}/absent`, { absent: true }],
      ['PUT', '/admin/deliberation', {}],
      ['PUT', '/admin/runorder', { current: teamId }],
      ['POST', '/admin/reset', { confirm: 'x' }],
      ['GET', '/admin/config', {}],
      ['PUT', '/admin/config', { config: {} }],
      ['POST', '/admin/preset', { id: 'um-oct-2026' }],
      ['PUT', '/admin/awards/peoples-choice', { teamId }],
      ['GET', '/admin/audit', {}],
      ['GET', '/vote/admin', {}],
      ['POST', '/vote/admin/open', {}],
    ]
    for (const [m, p, b] of routes) expect(`${m} ${p} ${(await s.call(m, p, b, t)).status}`).toBe(`${m} ${p} 403`)
  })

  it('ends the session when the presenter PIN changes, and a judge PIN cannot equal it', async () => {
    const s = await setup()
    const t = await s.login('123456')
    const admin = await s.login('99999999')
    expect((await s.call('PUT', `/admin/judges/${s.judgeId}`, { pin: '123456' }, admin)).status).toBe(409)
    await s.store.putPresenterPinHash(hashPin('654321'))
    expect((await s.call('GET', '/state', undefined, t)).status).toBe(401)
  })
})
