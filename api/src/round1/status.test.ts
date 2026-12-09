import { generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { makeHandler } from '../handler'
import { JudgingService } from '../service'
import { memoryStore } from '../store'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const SECRET = 'test-secret-test-secret-test-secret'
const CLIENT = '123-abc.apps.googleusercontent.com'
const NOW = Date.parse('2026-12-09T10:00:00Z')
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })
const entries = Array.from({ length: 4 }, (_, i) => ({
  id: `e${i + 1}`, teamName: `T${i + 1}`, appName: `App ${i + 1}`, university: `Uni ${i + 1}`, category: 'education',
  appUrl: 'https://a.example/x', deckUrl: 'https://d.example/x.pdf', videoUrl: 'https://v.example/x',
}))
const judges = Array.from({ length: 3 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: '', affiliation: `Org ${i + 1}` }))

// A throwaway key pair stands in for Google's signing key.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...(publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'k1' }
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const idToken = (claims: Record<string, unknown> = {}, kid = 'k1') => {
  const payload = {
    iss: 'https://accounts.google.com', aud: CLIENT, exp: NOW / 1000 + 600, email: 'op@eliteacademy.id', email_verified: true, hd: 'eliteacademy.id', ...claims,
  }
  const data = `${b64({ alg: 'RS256', kid })}.${b64(payload)}`
  return `${data}.${sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')}`
}

async function setup(google: { clientId?: string } = { clientId: CLIENT }) {
  const r1 = memoryR1Store()
  await r1.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(r1, SECRET, () => new Date(NOW), { ...google, domain: 'eliteacademy.id', keys: async () => [jwk] })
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

describe('Google sign-in', () => {
  const login = async (token: unknown, opts?: { clientId?: string }) => {
    const { call } = await setup(opts)
    return call('POST', '/r1/login/google', { credential: token })
  }

  it('gives the operator session to a verified eliteacademy.id account, usable on operator routes', async () => {
    const { call } = await setup()
    const r = await call('POST', '/r1/login/google', { credential: idToken() })
    expect(r.status).toBe(200)
    expect(r.body.role).toBe('admin')
    expect((await call('GET', '/r1/admin/status/stage1', undefined, r.body.token)).status).toBe(200)
  })
  it('rejects a wrong domain, wrong audience, expired token, unverified email, wrong issuer and a bad signature', async () => {
    for (const claims of [
      { email: 'x@gmail.com', hd: undefined }, { email: 'x@evil.eliteacademy.id.example.com', hd: 'eliteacademy.id' }, { hd: 'other.id' },
      { aud: 'someone-else.apps.googleusercontent.com' }, { exp: NOW / 1000 - 1 }, { email_verified: false }, { iss: 'https://evil.example' },
    ]) {
      const r = await login(idToken(claims))
      expect([r.status, JSON.stringify(claims)]).toEqual([401, JSON.stringify(claims)])
    }
    expect((await login(idToken({}, 'unknown-kid'))).status).toBe(401)
    expect((await login(idToken().slice(0, -4) + 'AAAA')).status).toBe(401)
    expect((await login('not-a-token')).status).toBe(401)
    expect((await login(undefined)).status).toBe(401)
  })
  it('is off (403) while no client id is set', async () => {
    expect((await login(idToken(), { clientId: '' })).status).toBe(403)
  })
  it('a judge token cannot reach operator routes, and a judge cannot sign in through Google', async () => {
    const { call, imp } = await setup()
    const judgeToken = (await call('POST', '/r1/login', { pin: imp.judges[0].pin })).body.token
    expect((await call('GET', '/r1/admin/status/stage1', undefined, judgeToken)).status).toBe(403)
    const r = await call('POST', '/r1/login/google', { credential: idToken({ email: 'j1@gmail.com', hd: undefined }) })
    expect(r.status).toBe(401)
  })
  it('the operator PIN can be switched off without touching judge PINs, but only once a client id is set', async () => {
    const { service, admin, imp } = await setup()
    const cfg = (await service.getConfig()).config
    await expect(service.putConfig(admin, { config: { ...cfg, sso: { ...cfg.sso, operatorPinEnabled: false } } })).rejects.toMatchObject({ code: 'bad_config' })
    await service.putConfig(admin, { config: { ...cfg, sso: { ...cfg.sso, clientId: CLIENT, operatorPinEnabled: false } } })
    await expect(service.login('99999999')).rejects.toMatchObject({ code: 'bad_pin' })
    await expect(service.login(imp.judges[0].pin)).resolves.toMatchObject({ role: 'judge' })
    expect((await service.publicConfig()).googleClientId).toBe(CLIENT)
  })
})
