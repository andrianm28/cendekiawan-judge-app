import { describe, expect, it } from 'vitest'
import { criteriaOf } from '../../../web/src/finale/domain/score'
import { emptySide, type EvidenceBody, type Level } from '../../../web/src/finale/domain/types'
import { hashPin, type Session } from '../auth'
import { makeHandler } from '../handler'
import { JudgingService } from '../service'
import { memoryStore } from '../store'
import { Round1Service } from '../round1/service'
import { memoryR1Store } from '../round1/store'
import { FinaleService } from './service'
import { seedFinale, type SeedInput } from './seed'
import { loadRound1Cards } from './cards'
import { memoryFinStore } from './store'

const SECRET = 'test-secret-test-secret-test-secret'
const finalists = Array.from({ length: 4 }, (_, i) => ({ id: `f${i + 1}`, teamName: `Team ${i + 1}`, appName: `App ${i + 1}`, university: 'U', order: i + 1 }))
const input: SeedInput = {
  finalists,
  judges: [
    { id: 'g1', name: 'General 1', group: 'general', pin: '111111' }, { id: 'g2', name: 'General 2', group: 'general', pin: '222222' },
    { id: 'ariel', name: 'Ariel Yip', group: 'technical', pin: '444444' }, { id: 'andrian', name: 'Andrian', group: 'technical', pin: '555555' },
  ],
}

async function setup(extra: Partial<SeedInput> = {}) {
  const store = memoryFinStore()
  let t = Date.parse('2026-12-18T08:00:00Z')
  const clock = { advance: (ms: number) => void (t += ms) }
  const service = new FinaleService(store, SECRET, () => new Date(t))
  await seedFinale(store, { ...input, ...extra }, { adminPin: '99999999' })
  const login = async (pin: string) => {
    const r = await service.login(pin)
    return { ...r, session: JSON.parse(Buffer.from(r.token.split('.')[0], 'base64url').toString()) as Session }
  }
  return { store, service, clock, login }
}
const levels = (service: FinaleService, group: 'general' | 'technical', n: Level, over: Record<string, Level> = {}) =>
  service.getConfig({ role: group === 'general' ? 'judge' : 'technical', sub: 'fin:x', exp: 9e9 }).then((c) =>
    ({ ...Object.fromEntries(c.config.criteria.map((x: { key: string }) => [x.key, n])), ...over }))

describe('finale login and roles', () => {
  it('logs in general judges, technical judges (their own role) and the operator; refuses others and Round 1 tokens', async () => {
    const { login, service } = await setup()
    expect((await login('111111')).role).toBe('judge')
    expect((await login('444444')).role).toBe('technical')
    expect((await login('99999999')).role).toBe('admin')
    await expect(service.login('123456')).rejects.toMatchObject({ code: 'bad_pin', status: 401 })
    await expect(service.checkSession({ role: 'judge', sub: 'g1', exp: 9e9, key: 'x' })).rejects.toMatchObject({ status: 401 })
    // a technical token cannot be used as a general judge and the other way round
    const a = await login('444444')
    await expect(service.checkSession({ ...a.session, role: 'judge' })).rejects.toMatchObject({ status: 401 })
  })
  it('pauses a source after too many wrong PINs, but the operator PIN still works', async () => {
    const { service } = await setup()
    for (let i = 0; i < 10; i++) await expect(service.login('000000', '1.2.3.4')).rejects.toMatchObject({ code: 'bad_pin' })
    await expect(service.login('111111', '1.2.3.4')).rejects.toMatchObject({ status: 429 })
    expect((await service.login('99999999', '1.2.3.4')).role).toBe('admin')
    expect((await service.login('111111', '5.6.7.8')).role).toBe('judge')
  })
  it('judge config: own subset only, no weights or rules', async () => {
    const { service, login } = await setup()
    const g = await service.getConfig((await login('111111')).session)
    const t = await service.getConfig((await login('444444')).session)
    expect(g.config.criteria).toHaveLength(8)
    expect(t.config.criteria.map((x: { key: string }) => x.key)).toEqual(['d2', 'live_demo', 'progress', 'responsible_ai', 'tech_depth'])
    expect(JSON.stringify([g, t])).not.toMatch(/weight|pooled|panel|combine|evidenceShare|tieBreak|backupVideoCap/)
    expect(JSON.stringify(await service.getConfig((await login('99999999')).session))).toMatch(/weight/)
  })
})

describe('finale scoring rules', () => {
  it('a technical judge scores only their subset and can submit it; a general judge needs all 7', async () => {
    const { service, login } = await setup()
    const tj = (await login('444444')).session
    const gj = (await login('111111')).session
    const five = await levels(service, 'technical', 3)
    const body = { sheet: five, note: 'n', backupVideo: false, status: 'submitted' as const, version: 1 }
    expect(await service.saveScore(tj, 'f1', body)).toMatchObject({ judgeId: 'ariel', status: 'submitted' })
    await expect(service.saveScore(gj, 'f1', body)).rejects.toMatchObject({ code: 'bad_sheet' }) // tech criteria are not theirs
    await expect(service.saveScore(gj, 'f1', { ...body, sheet: { d1: 3, d3: 3 } })).rejects.toMatchObject({ code: 'incomplete' }) // 2 of 7
    await expect(service.saveScore(tj, 'f2', { ...body, sheet: { ...five, d1: 3 } })).rejects.toMatchObject({ code: 'bad_sheet' }) // d1 is not theirs
    const all = await levels(service, 'general', 4)
    expect(await service.saveScore(gj, 'f1', { ...body, sheet: all })).toMatchObject({ judgeId: 'g1' })
    await expect(service.saveScore(gj, 'f2', { ...body, sheet: { ...all, d1: 5 as Level } })).rejects.toMatchObject({ code: 'bad_sheet' })
    await expect(service.saveScore(gj, 'zz', body)).rejects.toMatchObject({ status: 404 })
    await expect(service.saveScore(gj, 'f2', { ...body, backupVideo: undefined })).rejects.toMatchObject({ code: 'bad_sheet' })
    // drafts may be partial
    expect(await service.saveScore(gj, 'f3', { sheet: { d1: 2 }, note: '', backupVideo: true, status: 'draft', version: 1 })).toMatchObject({ backupVideo: true })
  })
  it('keeps only a newer version (stale writes get 409 with the stored copy)', async () => {
    const { service, login } = await setup()
    const gj = (await login('111111')).session
    const b = { sheet: { d1: 2 as Level }, note: '', backupVideo: false, status: 'draft' as const, version: 3 }
    await service.saveScore(gj, 'f1', b)
    await expect(service.saveScore(gj, 'f1', { ...b, version: 3 })).rejects.toMatchObject({ status: 409, extra: { version: 3 } })
    await expect(service.saveScore(gj, 'f1', { ...b, version: 2 })).rejects.toMatchObject({ status: 409 })
    expect(await service.saveScore(gj, 'f1', { ...b, version: 4 })).toMatchObject({ version: 4 })
  })
  it('refuses writes (423, never stored) when locked, after the deadline, or when absent', async () => {
    const { service, login, store, clock } = await setup()
    const gj = (await login('111111')).session
    const admin = (await login('99999999')).session
    const all = await levels(service, 'general', 3)
    const b = { sheet: all, note: '', backupVideo: false, status: 'submitted' as const, version: 1 }
    await service.setAbsent(admin, 'g1', true)
    await expect(service.saveScore(gj, 'f1', b)).rejects.toMatchObject({ status: 423, code: 'absent' })
    await service.setAbsent(admin, 'g1', false)
    await service.putConfig(admin, { config: { ...(await service.storedConfig()).config, deadline: '2026-12-18T09:00:00Z' } })
    clock.advance(2 * 3600_000)
    await expect(service.saveScore(gj, 'f1', b)).rejects.toMatchObject({ status: 423, code: 'deadline' })
    await service.putConfig(admin, { config: { ...(await service.storedConfig()).config, deadline: null } })
    await service.setLocked(admin, true, true)
    await expect(service.saveScore(gj, 'f1', b)).rejects.toMatchObject({ status: 423, code: 'locked' })
    expect(await store.getSheet('g1', 'f1')).toBeUndefined()
  })
})

describe('technical judges: Progress Evidence', () => {
  const rec = (version = 1, over: Record<string, unknown> = {}): EvidenceBody => ({
    baseline: { ...emptySide(), specDone: 1, specTotal: 10, mustDone: 0, mustTotal: 5, promptRatings: [1, 2, null, null, null] as (Level | null)[], guardrails: false, uses: ['a', '', ''] },
    final: { ...emptySide(), specDone: 8, specTotal: 10, mustDone: 5, mustTotal: 5, promptRatings: [3, 3, 4, 3, 4] as Level[], guardrails: true, uses: ['x', 'y', 'z'] },
    rating: 4 as Level, comment: 'Big jump', coachedClosely: true, version, ...over,
  })
  it('each technical judge keeps their own record; general judges cannot write one', async () => {
    const { service, login } = await setup()
    const a = (await login('444444')).session, b = (await login('555555')).session, g = (await login('111111')).session
    await expect(service.saveEvidence(g, 'f1', rec())).rejects.toMatchObject({ status: 403 })
    await service.saveEvidence(a, 'f1', rec(1))
    await service.saveEvidence(b, 'f1', rec(1, { rating: 2, comment: 'Mostly the same' }))
    await expect(service.saveEvidence(a, 'f1', rec(1))).rejects.toMatchObject({ status: 409 })
    await service.saveEvidence(a, 'f1', rec(2, { rating: 3 }))
    const sa = await service.state(a)
    expect((sa as { evidence: { judgeId: string }[] }).evidence.map((e) => e.judgeId)).toEqual(['ariel']) // not Andrian's
    const admin = await service.state((await login('99999999')).session)
    expect((admin as { evidence: unknown[] }).evidence).toHaveLength(2)
  })
  it('validates the record', async () => {
    const { service, login } = await setup()
    const a = (await login('444444')).session
    for (const bad of [
      rec(1, { rating: 5 }), rec(0), rec(1, { comment: 'x'.repeat(501) }),
      rec(1, { baseline: { ...emptySide(), specDone: 11, specTotal: 10 } }), rec(1, { final: { ...emptySide(), promptRatings: [1, 2] } }),
      rec(1, { final: { ...emptySide(), uses: ['a', 'b'] } }), rec(1, { final: { ...emptySide(), guardrails: 'yes' } }),
    ]) await expect(service.saveEvidence(a, 'f1', bad as never)).rejects.toMatchObject({ code: 'bad_evidence' })
    await expect(service.saveEvidence(a, 'nope', rec())).rejects.toMatchObject({ status: 404 })
  })
  it('general judges see neutral facts only: no rating, comment, coached flag or the technical judge name', async () => {
    const { service, login } = await setup()
    await service.saveEvidence((await login('444444')).session, 'f1', rec())
    const s = await service.state((await login('111111')).session)
    const text = JSON.stringify(s)
    expect((s as { facts: { teamId: string; final: { specDone: number } }[] }).facts[0]).toMatchObject({ teamId: 'f1', final: { specDone: 8 } })
    expect(text).not.toMatch(/Big jump|rating"|coached|comment|ariel|Ariel/)
    expect(JSON.stringify(await service.state((await login('555555')).session))).not.toMatch(/Big jump/) // another technical judge
  })
  it('weighted-share mode blends the technical ratings into Progress; evidence-only does not', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const a = (await login('444444')).session
    const gj = (await login('111111')).session
    const five = await levels(service, 'technical', 2)
    await service.saveScore(a, 'f1', { sheet: five, note: '', backupVideo: false, status: 'submitted', version: 1 })
    await service.saveScore(gj, 'f1', { sheet: await levels(service, 'general', 2), note: '', backupVideo: false, status: 'submitted', version: 1 })
    await service.saveEvidence(a, 'f1', rec(1, { rating: 4 }))
    expect((await service.results(admin)).rows.find((r) => r.teamId === 'f1')!.avg.progress).toBe(2)
    const cfg = (await service.storedConfig()).config
    await service.putConfig(admin, { config: { ...cfg, progress: { mode: 'weighted', evidenceShare: 0.5 } }, force: true })
    expect((await service.results(admin)).rows.find((r) => r.teamId === 'f1')!.avg.progress).toBe(3)
  })
})

describe('operator', () => {
  it('shows progress, both groups, provisional label, and locks only when complete unless forced', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const g1 = (await login('111111')).session, a = (await login('444444')).session
    await service.saveScore(g1, 'f1', { sheet: await levels(service, 'general', 4), note: 'great', backupVideo: false, status: 'submitted', version: 1 })
    await service.saveScore(a, 'f1', { sheet: await levels(service, 'technical', 2), note: '', backupVideo: true, status: 'submitted', version: 1 })
    const r = await service.results(admin)
    expect(r.provisional).toBe(true)
    expect(r.expected).toBe(16)
    expect(r.submitted).toBe(2)
    const f1 = r.rows.find((x) => x.teamId === 'f1')!
    expect(f1.groupTotal).toMatchObject({ general: 4, technical: 2 })
    expect(f1.demoCapNote).toMatch(/backup video/)
    await expect(service.setLocked(admin, true)).rejects.toMatchObject({ status: 409, code: 'incomplete' })
    await service.setLocked(admin, true, true)
    expect((await service.results(admin)).locked).toBe(true)
    await service.setLocked(admin, false)
    // only the operator
    await expect(service.results(g1)).rejects.toMatchObject({ status: 403 })
    await expect(service.setLocked(a, true)).rejects.toMatchObject({ status: 403 })
    await expect(service.listAudit(g1)).rejects.toMatchObject({ status: 403 })
  })
  it('corrects a sheet with a reason (audited), and refuses criteria outside the judge group', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const body = { sheet: await levels(service, 'technical', 4), note: '', backupVideo: true }
    await expect(service.correctScore(admin, 'ariel', 'f1', body)).rejects.toMatchObject({ code: 'reason_required' })
    const out = await service.correctScore(admin, 'ariel', 'f1', { ...body, sheet: { ...body.sheet, live_demo: 2 }, reason: 'Backup video cap' })
    expect(out).toMatchObject({ status: 'submitted', sheet: { live_demo: 2 } })
    await expect(service.correctScore(admin, 'ariel', 'f1', { ...body, sheet: { d1: 3 }, reason: 'x' })).rejects.toMatchObject({ code: 'bad_sheet' })
    expect((await service.listAudit(admin))[0].action).toBe('correct_score')
  })
  it('manual tie order must list finalists; the export has both CSVs', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    await expect(service.putManualOrder(admin, ['f1', 'nope'])).rejects.toMatchObject({ code: 'bad_order' })
    await expect(service.putManualOrder(admin, ['f1', 'f1'])).rejects.toMatchObject({ code: 'bad_order' })
    expect(await service.putManualOrder(admin, ['f2', 'f1'])).toEqual({ order: ['f2', 'f1'] })
    expect((await service.exportCsv(admin, 'leaderboard')).body).toMatch(/Rank,Status,Team/)
    expect((await service.exportCsv(admin, 'sheets')).body).toMatch(/Team,App,Judge,Group/)
    await expect(service.exportCsv(admin, 'x')).rejects.toMatchObject({ status: 404 })
  })
  it('config: validated and versioned; a scoring change needs force once sheets are submitted', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    await expect(service.putConfig(admin, { config: { criteria: [] } })).rejects.toMatchObject({ code: 'bad_config' })
    const cfg = (await service.storedConfig()).config
    const v = (await service.putConfig(admin, { config: { ...cfg, title: 'New title' } })).version
    await service.saveScore((await login('444444')).session, 'f1', { sheet: await levels(service, 'technical', 3), note: '', backupVideo: false, status: 'submitted', version: 1 })
    await service.putConfig(admin, { config: { ...cfg, title: 'Again' } }) // wording: fine
    await expect(service.putConfig(admin, { config: { ...cfg, combine: { ...cfg.combine, mode: 'panel' } } })).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    expect((await service.putConfig(admin, { config: { ...cfg, combine: { ...cfg.combine, mode: 'panel' } }, force: true })).version).toBeGreaterThan(v)
  })
  it('Round 1 card: a judge gets only the image and the line, never a score, rank or note; the operator edits it without force', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    await service.saveScore((await login('444444')).session, 'f1', { sheet: await levels(service, 'technical', 3), note: '', backupVideo: false, status: 'submitted', version: 1 })
    const cfg = (await service.storedConfig()).config
    const card = { image: 'https://example.org/r1/f1.png', line: 'The main step was a mock-up in Round 1.', score: 3, rank: 7, judge: 'J1', agentNotes: 'secret' }
    await service.putConfig(admin, { config: { ...cfg, finalists: cfg.finalists.map((f) => (f.id === 'f1' ? { ...f, round1Card: card } : f)) } })
    for (const pin of ['111111', '444444']) {
      const st = await service.state((await login(pin)).session) as { finalists: { id: string; round1Card?: unknown }[] }
      expect(st.finalists.find((f) => f.id === 'f1')?.round1Card).toEqual({ image: card.image, line: card.line })
      expect(st.finalists.find((f) => f.id === 'f2')?.round1Card).toBeUndefined()
      expect(JSON.stringify(st.finalists)).not.toMatch(/score|rank|secret|J1/)
    }
    const bad = { ...cfg, finalists: cfg.finalists.map((f) => (f.id === 'f1' ? { ...f, round1Card: { image: 'http://x/y.png', line: 'a\nb' } } : f)) }
    await expect(service.putConfig(admin, { config: bad })).rejects.toMatchObject({ code: 'bad_config' })
  })
})

describe('Round 1 cards loader', () => {
  it('sets, keeps and clears cards, is idempotent, and refuses unknown teams or bad links', async () => {
    const { store } = await setup()
    const a = await loadRound1Cards(store, [{ teamId: 'f1', image: 'https://example.org/f1.png', line: 'Slow answer in Round 1.' }, { teamId: 'f2', line: 'Only a mock-up.' }])
    expect(a).toMatchObject({ changed: true, set: ['f1', 'f2'], cleared: [] })
    expect((await loadRound1Cards(store, [{ teamId: 'f1', image: 'https://example.org/f1.png', line: 'Slow answer in Round 1.' }])).changed).toBe(false)
    const b = await loadRound1Cards(store, [{ teamId: 'f2', image: '', line: '' }])
    expect(b).toMatchObject({ changed: true, cleared: ['f2'] })
    const f = (await store.getConfig())!.config.finalists
    expect(f.find((x) => x.id === 'f1')?.round1Card).toEqual({ image: 'https://example.org/f1.png', line: 'Slow answer in Round 1.' })
    expect(f.find((x) => x.id === 'f2')?.round1Card).toBeUndefined()
    await expect(loadRound1Cards(store, [{ teamId: 'nope', line: 'x' }])).rejects.toThrow(/Unknown finalist/)
    await expect(loadRound1Cards(store, [{ teamId: 'f3', image: 'ftp://x' }])).rejects.toThrow(/https/)
  })
})

describe('HTTP routes', () => {
  it('serves /fin without touching Round 1 or the Grand Final routes', async () => {
    const store = memoryFinStore()
    await seedFinale(store, input, { adminPin: '99999999' })
    const r1 = memoryR1Store()
    await r1.putAdminPinHash(hashPin('88888888'))
    const h = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET, new Round1Service(r1, SECRET), new FinaleService(store, SECRET))
    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const r = (await h({ requestContext: { http: { method } } as never, rawPath: path, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined })) as { statusCode: number; body: string; headers: Record<string, string> }
      return { status: r.statusCode, json: r.headers['content-type']?.startsWith('application/json') && r.body ? JSON.parse(r.body) : r.body }
    }
    const tech = (await call('POST', '/fin/login', { pin: '444444' })).json
    expect(tech.role).toBe('technical')
    const cfg = (await call('GET', '/fin/config', undefined, tech.token)).json
    const sheet = Object.fromEntries(cfg.config.criteria.map((x: { key: string }) => [x.key, 4]))
    expect((await call('PUT', '/fin/scores/f1', { sheet, note: '', backupVideo: false, status: 'submitted', version: 1 }, tech.token)).status).toBe(200)
    expect((await call('GET', '/fin/admin/results', undefined, tech.token)).status).toBe(403)
    expect((await call('GET', '/fin/state')).status).toBe(401)
    const admin = (await call('POST', '/fin/login', { pin: '99999999' })).json
    const csv = await call('GET', '/fin/admin/export/leaderboard.csv', undefined, admin.token)
    expect(csv.status).toBe(200)
    expect(csv.json).toMatch(/Rank/)
    expect((await call('GET', '/fin/nope', undefined, admin.token)).status).toBe(404)
    // tokens do not cross over: a finale operator token is not valid on /r1, and an /r1 operator is not valid on /fin
    expect((await call('GET', '/r1/config', undefined, admin.token)).status).toBe(401)
    const r1admin = (await call('POST', '/r1/login', { pin: '88888888' })).json
    expect((await call('GET', '/fin/state', undefined, r1admin.token)).status).toBe(401)
    expect((await call('GET', '/r1/config', undefined, r1admin.token)).status).toBe(200)
    // the Finale is off when no finale service is mounted
    const off = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET)
    expect(((await off({ requestContext: { http: { method: 'GET' } } as never, rawPath: '/fin/state', headers: {}, body: undefined })) as { statusCode: number }).statusCode).toBe(404)
  })
})

describe('seed', () => {
  it('is idempotent: a second run changes nothing and issues no new PIN; new judges get PINs once', async () => {
    const store = memoryFinStore()
    const a = await seedFinale(store, { ...input, judges: input.judges.map(({ pin: _p, ...j }) => j) })
    expect(a.configChanged).toBe(true)
    expect(a.newPins).toHaveLength(4)
    expect(new Set(a.newPins.map((p) => p.pin)).size).toBe(4)
    expect(a.adminPin).toMatch(/^\d{8}$/)
    const before = JSON.stringify(await store.snapshot())
    const b = await seedFinale(store, { ...input, judges: input.judges.map(({ pin: _p, ...j }) => j) })
    expect(b).toMatchObject({ configChanged: false, newPins: [], adminPin: undefined, kept: ['g1', 'g2', 'ariel', 'andrian'] })
    expect(JSON.stringify(await store.snapshot())).toBe(before)
    // a new judge is added, existing PINs keep working
    const c = await seedFinale(store, { ...input, judges: [...input.judges.map(({ pin: _p, ...j }) => j), { id: 'g3', name: 'General 3', group: 'general' }] })
    expect(c.newPins.map((p) => p.id)).toEqual(['g3'])
    const svc = new FinaleService(store, SECRET)
    expect((await svc.login(a.newPins.find((p) => p.id === 'ariel')!.pin)).role).toBe('technical')
    expect((await svc.login(c.newPins[0].pin)).role).toBe('judge')
  })
  it('refuses bad input and guards a config change once sheets exist', async () => {
    const store = memoryFinStore()
    await expect(seedFinale(store, { ...input, finalists: [] })).rejects.toThrow(/finalists/)
    await expect(seedFinale(store, { ...input, judges: [{ id: 'a', name: 'A', group: 'x' as never }] })).rejects.toThrow(/group/)
    await expect(seedFinale(store, { ...input, judges: [{ id: 'a', name: 'A', group: 'general', pin: '12' }] })).rejects.toThrow(/pin/)
    await seedFinale(store, input, { adminPin: '99999999' })
    const svc = new FinaleService(store, SECRET)
    const tj = (await svc.login('444444')).token
    void tj
    const s = { role: 'technical' as const, sub: 'fin:ariel', exp: 9e9 }
    await store.putSheet({ judgeId: 'ariel', teamId: 'f1', sheet: Object.fromEntries(criteriaOf((await svc.storedConfig()).config, 'technical').map((x) => [x.key, 3])), note: '', backupVideo: false, status: 'submitted', version: 1, updatedAt: 'x' })
    void s
    await expect(seedFinale(store, { ...input, config: { title: 'changed' } })).rejects.toThrow(/force/)
    expect((await seedFinale(store, { ...input, config: { title: 'changed' } }, { force: true })).configChanged).toBe(true)
  })
  it('snapshot and restore undo a seed and touch only finale partitions', async () => {
    const store = memoryFinStore()
    await seedFinale(store, input, { adminPin: '99999999' })
    const backup = await store.snapshot()
    await store.restore([]) // undo to nothing
    expect(await store.snapshot()).toEqual([])
    await store.restore(backup)
    expect(await store.snapshot()).toEqual(backup)
    await expect(store.restore([{ pk: 'R1#META', sk: 'config', value: 1 }])).rejects.toThrow(/outside the finale/)
  })
})

describe('the AI technical judge (Kiro)', () => {
  const kiro = { id: 'kiro', name: 'Kiro', group: 'technical' as const, pin: '666666', ai: true }
  it('has its own login as a technical judge, marked AI; only it may send reasons, and it must give one per criterion to submit', async () => {
    const { service, login } = await setup({ judges: [...input.judges, kiro] })
    const k = await login('666666')
    expect(k.role).toBe('technical')
    expect(k.judge).toMatchObject({ id: 'kiro', ai: true })
    const a = (await login('444444')).session
    const all = await levels(service, 'technical', 3)
    const reasons = Object.fromEntries(Object.keys(all).map((key) => [key, `because ${key}`]))
    const body = { sheet: all, note: '', backupVideo: false, status: 'submitted' as const, version: 1 }
    await expect(service.saveScore(a, 'f1', { ...body, reasons })).rejects.toMatchObject({ code: 'bad_sheet' })
    await expect(service.saveScore(k.session, 'f1', body)).rejects.toMatchObject({ code: 'incomplete' })
    await expect(service.saveScore(k.session, 'f1', { ...body, reasons: { ...reasons, nope: 'x' } })).rejects.toMatchObject({ code: 'bad_sheet' })
    expect(await service.saveScore(k.session, 'f1', { ...body, reasons })).toMatchObject({ judgeId: 'kiro', reasons })
  })
  it('human judges never see Kiro sheets; the operator does, with reasons; an AI judge must be technical', async () => {
    const { service, login } = await setup({ judges: [...input.judges, kiro] })
    const k = (await login('666666')).session, a = (await login('444444')).session, admin = (await login('99999999')).session
    const all = await levels(service, 'technical', 2)
    const reasons = Object.fromEntries(Object.keys(all).map((key) => [key, 'r']))
    await service.saveScore(k, 'f1', { sheet: all, note: '', backupVideo: false, status: 'submitted', version: 1, reasons })
    expect(((await service.state(a)) as { sheets: unknown[] }).sheets).toHaveLength(0)
    const st = (await service.state(admin)) as { sheets: { judgeId: string; reasons?: unknown }[]; judges: { id: string; ai?: boolean }[] }
    expect(st.sheets.find((s) => s.judgeId === 'kiro')?.reasons).toBeTruthy()
    expect(st.judges.find((j) => j.id === 'kiro')?.ai).toBe(true)
    await expect(setup({ judges: [...input.judges, { ...kiro, id: 'bad', pin: '777777', group: 'general' }] })).rejects.toThrow(/AI judge must be in the technical group/)
  })
})
