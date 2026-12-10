import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { makeHandler } from '../handler'
import { JudgingService } from '../service'
import { memoryStore } from '../store'
import { defaultConfig } from '../../../web/src/round1/domain/defaults'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const SECRET = 'test-secret-test-secret-test-secret'
const NOW = Date.parse('2026-12-09T10:00:00Z')
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })
const entries = Array.from({ length: 4 }, (_, i) => ({
  id: `e${i + 1}`, teamName: `T${i + 1}`, appName: `App ${i + 1}`, university: `Uni ${i + 1}`, category: 'education',
  appUrl: 'https://a.example/x', deckUrl: 'https://d.example/x.pdf', videoUrl: 'https://v.example/x',
}))
const judges = Array.from({ length: 3 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: '', affiliation: `Org ${i + 1}` }))

async function setup() {
  const r1 = memoryR1Store()
  await r1.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(r1, SECRET, () => new Date(NOW))
  const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
  const imp = await service.importRoster(admin, { entries, judges })
  await service.autoAssign(admin, 'stage1', { k: 2 })
  const handler = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET, service)
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const res = await handler({
      requestContext: { http: { method, sourceIp: '1.2.3.4' } }, rawPath: path, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body),
    } as never) as { statusCode: number; body: string }
    return { status: res.statusCode, text: res.body, body: res.body ? JSON.parse(res.body) : null }
  }
  return { service, admin, imp, call }
}

describe('status board', () => {
  it('is operator only: no token 401, judge token 403', async () => {
    const { call, imp } = await setup()
    const judgeToken = (await call('POST', '/r1/login', { pin: imp.judges[0].pin })).body.token
    expect((await call('GET', '/r1/admin/status/stage1')).status).toBe(401)
    expect((await call('GET', '/r1/admin/status/stage1', undefined, judgeToken)).status).toBe(403)
  })

  it('counts sheets, teams, judges, feedback and wrong PINs, and never shows a PIN or a screening note', async () => {
    const { service, call, admin, imp } = await setup()
    await service.putNotes(admin, { notes: { e1: 'SECRET-SCREENING-NOTE' } })
    const plan = (await service.state(admin, 'stage1')) as { assignments: Record<string, string[]> }
    const [a, b] = plan.assignments.e1
    const as = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
    await service.saveScore(as(a), 'stage1', 'e1', { sheet: lv(4), note: '', feedback: 'good', status: 'submitted', version: 1 })
    await service.saveScore(as(b), 'stage1', 'e1', { sheet: lv(2), note: '', status: 'submitted', version: 1 })
    await service.saveScore(as(a), 'stage1', 'e2', { sheet: lv(3), note: '', status: 'draft', version: 1 })
    await expect(service.login('00000000', 'ip-1')).rejects.toMatchObject({ code: 'bad_pin' })
    const token = (await call('POST', '/r1/login', { pin: '99999999' })).body.token
    const r = await call('GET', '/r1/admin/status/stage1', undefined, token)
    expect(r.status).toBe(200)
    expect(r.body.overall).toMatchObject({ expected: 8, submitted: 2, draft: 1, pct: 25, teams: 4, teamsFull: 1, teamsZero: 3 })
    const e1 = r.body.teams.find((t: { entryId: string }) => t.entryId === 'e1')
    expect(e1).toMatchObject({ judgesDone: 2, judgesTotal: 2, avg: 75, spread: 50 })
    expect(r.body.judges.find((j: { id: string }) => j.id === a)).toMatchObject({ submitted: 1, draft: 1 })
    expect(r.body.feedback.teamTimes).toHaveLength(1)
    expect(r.body.health.lockouts.sources[0]).toMatchObject({ count: 1, locked: false })
    expect(r.body.health.refusedSubmits).toBeNull()
    // secrets: no PIN of any judge or the operator, no hash, no screening note
    for (const j of imp.judges) expect(r.text).not.toContain(j.pin)
    expect(r.text).not.toContain('99999999')
    expect(r.text).not.toMatch(/pinHash|SECRET-SCREENING-NOTE/)
  })
})

describe('live leaderboard data', () => {
  it('gives the operator an exact sum per team, counts only submitted sheets, and leaks nothing to judges', async () => {
    const { service, call, admin, imp } = await setup()
    const plan = (await service.state(admin, 'stage1')) as { assignments: Record<string, string[]> }
    const [a, b] = plan.assignments.e1
    const as = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
    await service.saveScore(as(a), 'stage1', 'e1', { sheet: lv(4), note: '', status: 'submitted', version: 1 })
    await service.saveScore(as(b), 'stage1', 'e1', { sheet: lv(1), note: '', status: 'draft', version: 1 })
    const judgeToken = (await call('POST', '/r1/login', { pin: imp.judges.find((j) => j.id === a)!.pin })).body.token
    const adminToken = (await call('POST', '/r1/login', { pin: '99999999' })).body.token
    const t = (await call('GET', '/r1/admin/status/stage1', undefined, adminToken)).body.teams
    const e1 = t.find((x: { entryId: string }) => x.entryId === 'e1')
    expect(e1).toMatchObject({ judgesDone: 1, avg: 100 })
    expect(e1.sumScaled).toBeGreaterThan(0)
    expect(t.find((x: { entryId: string }) => x.entryId === 'e2')).toMatchObject({ judgesDone: 0, sumScaled: 0 })
    // judge: operator routes are 403, own payload has no averages or sums
    for (const p of ['/r1/admin/status/stage1', '/r1/admin/stages/stage1/results']) expect((await call('GET', p, undefined, judgeToken)).status).toBe(403)
    const own = await call('GET', '/r1/state/stage1', undefined, judgeToken)
    expect(own.status).toBe(200)
    expect(own.text).not.toMatch(/sumScaled|"avg"|avgScaled|judgesDone/)
  })
})

describe('PIN-only login', () => {
  it('has no Google login route', async () => {
    const { call } = await setup()
    expect((await call('POST', '/r1/login/google', { credential: 'x' })).status).not.toBe(200)
  })
  it('a judge token cannot reach operator routes; the operator PIN reaches them', async () => {
    const { call, imp } = await setup()
    const judgeToken = (await call('POST', '/r1/login', { pin: imp.judges[0].pin })).body.token
    expect((await call('GET', '/r1/admin/status/stage1', undefined, judgeToken)).status).toBe(403)
    const op = await call('POST', '/r1/login', { pin: '99999999' })
    expect(op.body.role).toBe('admin')
    expect((await call('GET', '/r1/admin/status/stage1', undefined, op.body.token)).status).toBe(200)
  })
  it('a saved configuration that still has the old sso section and Google texts loads, drops them and saves', async () => {
    const r1 = memoryR1Store()
    const service = new Round1Service(r1, SECRET, () => new Date(NOW))
    const old = { ...defaultConfig(), sso: { clientId: 'x.apps.googleusercontent.com', allowedDomain: 'eliteacademy.id', operatorPinEnabled: false } } as never as Record<string, unknown>
    ;(old.texts as Record<string, string>).loginGoogleOr = 'old'
    await r1.putConfig({ version: 1, updatedAt: '', config: old as never })
    const { config } = await service.getConfig()
    expect(config).not.toHaveProperty('sso')
    expect(config.texts).not.toHaveProperty('loginGoogleOr')
    await expect(service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config: config })).resolves.toBeTruthy()
    await expect(service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config: old })).resolves.toBeTruthy()
  })
})
