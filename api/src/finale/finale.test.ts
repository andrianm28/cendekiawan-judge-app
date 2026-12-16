import { describe, expect, it } from 'vitest'
import type { Level, ValidatorBody } from '../../../web/src/finale/domain/types'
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
    { id: 'g3', name: 'General 3', group: 'general', pin: '333333' }, { id: 'g4', name: 'General 4', group: 'general', pin: '444444' },
    { id: 'ariel', name: 'Ariel Yip', group: 'validator', pin: '555555' }, { id: 'andrian', name: 'Andrian', group: 'validator', pin: '666666' },
  ],
}
const KEYS = ['a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'c1', 'c2']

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
const levels = (n: Level, over: Record<string, Level> = {}): Record<string, Level> => ({ ...Object.fromEntries(KEYS.map((k) => [k, n])), ...over })
const sub = (sheet: Record<string, Level>, version = 1) => ({ sheet, note: '', backupVideo: false, status: 'submitted' as const, version })
const lines: [string, string] = ['Day-1 note matches the demo.', 'Commit at lock shows the change.']
const nb = (label: ValidatorBody['label'], version = 1): ValidatorBody => ({ label, lines, version })

describe('finale login and roles', () => {
  it('logs in general judges, validators (their own role) and the operator; refuses others', async () => {
    const { login, service } = await setup()
    expect((await login('111111')).role).toBe('judge')
    expect((await login('555555')).role).toBe('validator')
    expect((await login('99999999')).role).toBe('admin')
    await expect(service.login('123456')).rejects.toMatchObject({ code: 'bad_pin', status: 401 })
    await expect(service.checkSession({ role: 'judge', sub: 'g1', exp: 9e9, key: 'x' })).rejects.toMatchObject({ status: 401 })
    const a = await login('555555')
    await expect(service.checkSession({ ...a.session, role: 'judge' })).rejects.toMatchObject({ status: 401 })
  })
  it('pauses a source after too many wrong PINs, but the operator PIN still works', async () => {
    const { service } = await setup()
    for (let i = 0; i < 10; i++) await expect(service.login('000000', '1.2.3.4')).rejects.toMatchObject({ code: 'bad_pin' })
    await expect(service.login('111111', '1.2.3.4')).rejects.toMatchObject({ status: 429 })
    expect((await service.login('99999999', '1.2.3.4')).role).toBe('admin')
  }, 30_000)
  it('judge config: the 8 criteria, no weights or tie rules', async () => {
    const { service, login } = await setup()
    const g = await service.getConfig((await login('111111')).session)
    expect(g.config.criteria.map((x: { key: string }) => x.key)).toEqual(KEYS)
    expect(JSON.stringify(g)).not.toMatch(/weight|tieBreak|backupVideoCap/)
    expect(JSON.stringify(await service.getConfig((await login('99999999')).session))).toMatch(/weight/)
  })
})

describe('finale scoring rules', () => {
  it('a general judge scores all 8 criteria; a validator cannot score', async () => {
    const { service, login } = await setup()
    const gj = (await login('111111')).session
    const vj = (await login('555555')).session
    expect(await service.saveScore(gj, 'f1', sub(levels(4)))).toMatchObject({ judgeId: 'g1', status: 'submitted' })
    await expect(service.saveScore(vj, 'f1', sub(levels(4)))).rejects.toMatchObject({ status: 403 })
    await expect(service.saveScore(gj, 'f2', sub({ a1: 3, a2: 3 }))).rejects.toMatchObject({ code: 'incomplete' })
    await expect(service.saveScore(gj, 'f2', sub(levels(3, { d1: 3 })))).rejects.toMatchObject({ code: 'bad_sheet' })
    await expect(service.saveScore(gj, 'f2', sub(levels(3, { a1: 5 as Level })))).rejects.toMatchObject({ code: 'bad_sheet' })
    await expect(service.saveScore(gj, 'zz', sub(levels(3)))).rejects.toMatchObject({ status: 404 })
    expect(await service.saveScore(gj, 'f3', { sheet: { a1: 2 }, note: '', backupVideo: true, status: 'draft', version: 1 })).toMatchObject({ backupVideo: true })
  })
  it('keeps only a newer version (stale writes get 409 with the stored copy)', async () => {
    const { service, login } = await setup()
    const gj = (await login('111111')).session
    const b = { sheet: { a1: 2 as Level }, note: '', backupVideo: false, status: 'draft' as const, version: 3 }
    await service.saveScore(gj, 'f1', b)
    await expect(service.saveScore(gj, 'f1', b)).rejects.toMatchObject({ status: 409, extra: { version: 3 } })
    expect(await service.saveScore(gj, 'f1', { ...b, version: 4 })).toMatchObject({ version: 4 })
  })
  it('refuses writes (423, never stored) when locked, after the deadline, or when absent', async () => {
    const { service, login, store, clock } = await setup()
    const gj = (await login('111111')).session
    const admin = (await login('99999999')).session
    const b = sub(levels(3))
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

describe('validator notes', () => {
  it('each validator keeps their own note; general judges cannot write one', async () => {
    const { service, login } = await setup()
    const a = (await login('555555')).session, b = (await login('666666')).session, g = (await login('111111')).session
    await expect(service.saveNote(g, 'f1', nb('verified'))).rejects.toMatchObject({ status: 403 })
    await service.saveNote(a, 'f1', nb('verified'))
    await service.saveNote(b, 'f1', nb('partly'))
    await expect(service.saveNote(a, 'f1', nb('verified'))).rejects.toMatchObject({ status: 409 })
    await service.saveNote(a, 'f1', nb('partly', 2))
    expect(((await service.state(a)) as { notes: { judgeId: string }[] }).notes.map((e) => e.judgeId)).toEqual(['ariel'])
    expect(((await service.state((await login('99999999')).session)) as { notes: unknown[] }).notes).toHaveLength(2)
  })
  it('validates the note', async () => {
    const { service, login } = await setup()
    const a = (await login('555555')).session
    for (const bad of [
      { ...nb('verified'), label: 'great' }, nb('verified', 0), { ...nb('verified'), lines: ['only one'] }, { ...nb('verified'), lines: ['a', 'x'.repeat(201)] }, { ...nb('verified'), lines: ['a', 5] },
    ]) await expect(service.saveNote(a, 'f1', bad as never)).rejects.toMatchObject({ code: 'bad_note' })
    await expect(service.saveNote(a, 'nope', nb('verified'))).rejects.toMatchObject({ status: 404 })
    expect(await service.saveNote(a, 'f2', nb(null))).toMatchObject({ label: null }) // a draft without a label is allowed
  })
  it('general judges see only label and two lines of a complete note: no number, no validator name, no draft', async () => {
    const { service, login } = await setup()
    await service.saveNote((await login('555555')).session, 'f1', nb('not_verified'))
    await service.saveNote((await login('555555')).session, 'f2', nb(null))
    const s = (await service.state((await login('111111')).session)) as { facts: unknown[] }
    expect(s.facts).toEqual([{ teamId: 'f1', label: 'not_verified', lines }])
    expect(JSON.stringify(s)).not.toMatch(/ariel|Ariel|judgeId/)
    expect(JSON.stringify(await service.state((await login('666666')).session))).not.toMatch(/not_verified/) // another validator sees only their own
  })
  it('a Partly or Not verified label caps B1 and B2 in the results; Verified does not', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    for (const j of ['111111', '222222', '333333', '444444']) await service.saveScore((await login(j)).session, 'f1', sub(levels(4)))
    const total = async () => (await service.results(admin)).rows.find((r) => r.teamId === 'f1')!
    expect((await total()).total).toBeCloseTo(4)
    const v = (await login('555555')).session
    await service.saveNote(v, 'f1', nb('partly', 1))
    expect((await total()).total).toBeCloseTo(3.75)
    await service.saveNote(v, 'f1', nb('not_verified', 2))
    expect((await total()).total).toBeCloseTo(3.5)
    expect((await total()).capNote).toMatch(/Not verified: B1 max 2, B2 max 2/)
    await service.saveNote(v, 'f1', nb('verified', 3))
    expect((await total()).total).toBeCloseTo(4)
  })
})

describe('operator', () => {
  it('expects 4 judges x teams, never validators; locks only with all sheets and notes unless forced', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const g1 = (await login('111111')).session, a = (await login('555555')).session
    await service.saveScore(g1, 'f1', { ...sub(levels(4)), backupVideo: true })
    const r = await service.results(admin)
    expect(r.provisional).toBe(true)
    expect(r.expected).toBe(16)
    expect(r.submitted).toBe(1)
    expect(r.notesMissing).toHaveLength(4)
    expect(r.rows.find((x) => x.teamId === 'f1')!.demoCapNote).toMatch(/backup video/)
    await expect(service.setLocked(admin, true)).rejects.toMatchObject({ status: 409, code: 'incomplete' })
    // all sheets in, notes still missing: still refused
    for (const j of ['111111', '222222', '333333', '444444']) { const js = (await login(j)).session; for (const t of ['f1', 'f2', 'f3', 'f4']) await service.saveScore(js, t, sub(levels(3), 5)) }
    await expect(service.setLocked(admin, true)).rejects.toMatchObject({ code: 'incomplete', message: expect.stringMatching(/4 validator notes/) })
    for (const t of ['f1', 'f2', 'f3', 'f4']) await service.saveNote(a, t, nb('verified'))
    expect(await service.setLocked(admin, true)).toEqual({ locked: true })
    await service.setLocked(admin, false)
    await expect(service.results(g1)).rejects.toMatchObject({ status: 403 })
    await expect(service.setLocked(a, true)).rejects.toMatchObject({ status: 403 })
    await expect(service.listAudit(g1)).rejects.toMatchObject({ status: 403 })
  }, 30_000)
  it('excludes a judge from one team: lock needs no force, the team is flagged, judges see nothing, it is audited', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const a = (await login('555555')).session, g1 = (await login('111111')).session
    await expect(service.setExcluded(g1, 'g1', 'f1', true, 'x')).rejects.toMatchObject({ status: 403 })
    await expect(service.setExcluded(admin, 'g1', 'f1', true, '')).rejects.toMatchObject({ code: 'reason_required' })
    await expect(service.setExcluded(admin, 'ariel', 'f1', true, 'x')).rejects.toMatchObject({ status: 404 })
    expect(await service.setExcluded(admin, 'g1', 'f1', true, 'Conflict of interest')).toMatchObject({ excluded: true })
    for (const j of ['111111', '222222', '333333', '444444']) {
      const js = (await login(j)).session
      for (const t of ['f1', 'f2', 'f3', 'f4']) if (!(j === '111111' && t === 'f1')) await service.saveScore(js, t, sub(levels(3), 5))
    }
    for (const t of ['f1', 'f2', 'f3', 'f4']) await service.saveNote(a, t, nb('verified'))
    const r = await service.results(admin)
    expect(r.expected).toBe(15)
    expect(r.provisional).toBe(false)
    expect(r.rows.find((x) => x.teamId === 'f1')).toMatchObject({ judgeFlag: '3 judges', judgesExpected: 3 })
    expect(r.rows.find((x) => x.teamId === 'f2')).toMatchObject({ judgeFlag: '', judgesExpected: 4 })
    expect(await service.setLocked(admin, true)).toEqual({ locked: true })
    await expect(service.setExcluded(admin, 'g1', 'f2', true, 'late')).rejects.toMatchObject({ status: 423 })
    await service.setLocked(admin, false)
    expect(JSON.stringify(await service.getConfig(g1))).not.toMatch(/excluded/)
    expect(JSON.stringify(await service.state(g1))).not.toMatch(/excluded/)
    expect((await service.state(admin) as { excluded: unknown[] }).excluded).toEqual([{ judgeId: 'g1', teamId: 'f1' }])
    expect((await service.listAudit(admin)).some((x) => x.action === 'exclude_judge')).toBe(true)
    await service.setExcluded(admin, 'g1', 'f1', false, '')
    expect((await service.results(admin)).expected).toBe(16)
  }, 30_000)
  it('corrects a sheet with a reason (audited); validators have no sheets', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const body = { sheet: levels(4), note: '', backupVideo: true }
    await expect(service.correctScore(admin, 'g1', 'f1', body)).rejects.toMatchObject({ code: 'reason_required' })
    expect(await service.correctScore(admin, 'g1', 'f1', { ...body, sheet: levels(4, { a1: 2 }), reason: 'Backup video cap' })).toMatchObject({ status: 'submitted', sheet: { a1: 2 } })
    await expect(service.correctScore(admin, 'ariel', 'f1', { ...body, reason: 'x' })).rejects.toMatchObject({ code: 'bad_judge' })
    expect((await service.listAudit(admin))[0].action).toBe('correct_score')
  })
  it('manual tie order must list finalists; both CSVs export', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    await expect(service.putManualOrder(admin, ['f1', 'nope'])).rejects.toMatchObject({ code: 'bad_order' })
    expect(await service.putManualOrder(admin, ['f2', 'f1'])).toEqual({ order: ['f2', 'f1'] })
    expect((await service.exportCsv(admin, 'leaderboard')).body).toMatch(/Rank,Status,Team/)
    expect((await service.exportCsv(admin, 'sheets')).body).toMatch(/Team,App,Judge,Status/)
    await expect(service.exportCsv(admin, 'x')).rejects.toMatchObject({ status: 404 })
  })
  it('config: validated and versioned; a scoring change needs force once sheets are submitted', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    await expect(service.putConfig(admin, { config: { criteria: [] } })).rejects.toMatchObject({ code: 'bad_config' })
    const cfg = (await service.storedConfig()).config
    const v = (await service.putConfig(admin, { config: { ...cfg, title: 'New title' } })).version
    await service.saveScore((await login('111111')).session, 'f1', sub(levels(3)))
    await service.putConfig(admin, { config: { ...cfg, title: 'Again' } })
    const changed = { ...cfg, validation: { ...cfg.validation, caps: { partly: 2 as Level, not_verified: 2 as Level } } }
    await expect(service.putConfig(admin, { config: changed })).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    expect((await service.putConfig(admin, { config: changed, force: true })).version).toBeGreaterThan(v)
  })
  it('Round 1 card: judges and validators get only the image and the line', async () => {
    const { service, login } = await setup()
    const admin = (await login('99999999')).session
    const cfg = (await service.storedConfig()).config
    const card = { image: 'https://example.org/r1/f1.png', line: 'The main step was a mock-up in Round 1.', score: 3, rank: 7, judge: 'J1', agentNotes: 'secret' }
    await service.putConfig(admin, { config: { ...cfg, finalists: cfg.finalists.map((f) => (f.id === 'f1' ? { ...f, round1Card: card } : f)) } })
    for (const pin of ['111111', '555555']) {
      const st = await service.state((await login(pin)).session) as { finalists: { id: string; round1Card?: unknown }[] }
      expect(st.finalists.find((f) => f.id === 'f1')?.round1Card).toEqual({ image: card.image, line: card.line })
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
    expect(await loadRound1Cards(store, [{ teamId: 'f2', image: '', line: '' }])).toMatchObject({ changed: true, cleared: ['f2'] })
    await expect(loadRound1Cards(store, [{ teamId: 'nope', line: 'x' }])).rejects.toThrow(/Unknown finalist/)
    await expect(loadRound1Cards(store, [{ teamId: 'f3', image: 'ftp://x' }])).rejects.toThrow(/https/)
    // links: set without touching the card; '' removes a link; non-https is refused
    const l = await loadRound1Cards(store, [{ teamId: 'f1', deckUrl: 'https://example.org/d', appUrl: 'https://example.org/a' }])
    expect(l).toMatchObject({ changed: true, set: [], cleared: [] })
    const f1 = (await store.getConfig())!.config.finalists[0]
    expect(f1).toMatchObject({ deckUrl: 'https://example.org/d', appUrl: 'https://example.org/a', round1Card: { image: 'https://example.org/f1.png' } })
    await loadRound1Cards(store, [{ teamId: 'f1', deckUrl: '' }])
    expect((await store.getConfig())!.config.finalists[0].deckUrl).toBeUndefined()
    await expect(loadRound1Cards(store, [{ teamId: 'f3', videoUrl: 'http://x.org/v' }])).rejects.toThrow(/https/)
  })
})

describe('HTTP routes', () => {
  it('serves /fin without touching Round 1 routes', async () => {
    const store = memoryFinStore()
    await seedFinale(store, input, { adminPin: '99999999' })
    const r1 = memoryR1Store()
    await r1.putAdminPinHash(hashPin('88888888'))
    const h = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET, new Round1Service(r1, SECRET), new FinaleService(store, SECRET))
    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const r = (await h({ requestContext: { http: { method } } as never, rawPath: path, headers: token ? { authorization: `Bearer ${token}` } : {}, body: body ? JSON.stringify(body) : undefined })) as { statusCode: number; body: string; headers: Record<string, string> }
      return { status: r.statusCode, json: r.headers['content-type']?.startsWith('application/json') && r.body ? JSON.parse(r.body) : r.body }
    }
    const val = (await call('POST', '/fin/login', { pin: '555555' })).json
    expect(val.role).toBe('validator')
    expect((await call('PUT', '/fin/validator-notes/f1', nb('verified'), val.token)).status).toBe(200)
    expect((await call('PUT', '/fin/scores/f1', sub(levels(4)), val.token)).status).toBe(403)
    expect((await call('GET', '/fin/admin/results', undefined, val.token)).status).toBe(403)
    const g = (await call('POST', '/fin/login', { pin: '111111' })).json
    expect((await call('PUT', '/fin/scores/f1', sub(levels(4)), g.token)).status).toBe(200)
    expect((await call('GET', '/fin/state')).status).toBe(401)
    const admin = (await call('POST', '/fin/login', { pin: '99999999' })).json
    const csv = await call('GET', '/fin/admin/export/leaderboard.csv', undefined, admin.token)
    expect(csv.status).toBe(200)
    expect(csv.json).toMatch(/Rank/)
    expect((await call('GET', '/fin/nope', undefined, admin.token)).status).toBe(404)
    expect((await call('GET', '/r1/config', undefined, admin.token)).status).toBe(401)
    const off = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET)
    expect(((await off({ requestContext: { http: { method: 'GET' } } as never, rawPath: '/fin/state', headers: {}, body: undefined })) as { statusCode: number }).statusCode).toBe(404)
  })
})

describe('seed', () => {
  it('is idempotent: a second run changes nothing and issues no new PIN; new judges get PINs once', async () => {
    const store = memoryFinStore()
    const bare = input.judges.map(({ pin: _p, ...j }) => j)
    const a = await seedFinale(store, { ...input, judges: bare })
    expect(a.configChanged).toBe(true)
    expect(a.newPins).toHaveLength(6)
    expect(new Set(a.newPins.map((p) => p.pin)).size).toBe(6)
    const before = JSON.stringify(await store.snapshot())
    const b = await seedFinale(store, { ...input, judges: bare })
    expect(b).toMatchObject({ configChanged: false, newPins: [], adminPin: undefined })
    expect(JSON.stringify(await store.snapshot())).toBe(before)
    const svc = new FinaleService(store, SECRET)
    expect((await svc.login(a.newPins.find((p) => p.id === 'ariel')!.pin)).role).toBe('validator')
  })
  it('refuses bad input and guards a config change once sheets exist', async () => {
    const store = memoryFinStore()
    await expect(seedFinale(store, { ...input, finalists: [] })).rejects.toThrow(/finalists/)
    await expect(seedFinale(store, { ...input, judges: [{ id: 'a', name: 'A', group: 'technical' as never }] })).rejects.toThrow(/group/)
    await expect(seedFinale(store, { ...input, judges: [{ id: 'a', name: 'A', group: 'general', pin: '12' }] })).rejects.toThrow(/pin/)
    await seedFinale(store, input, { adminPin: '99999999' })
    await store.putSheet({ judgeId: 'g1', teamId: 'f1', sheet: levels(3), note: '', backupVideo: false, status: 'submitted', version: 1, updatedAt: 'x' })
    await expect(seedFinale(store, { ...input, config: { title: 'changed' } })).rejects.toThrow(/force/)
    expect((await seedFinale(store, { ...input, config: { title: 'changed' } }, { force: true })).configChanged).toBe(true)
  })
  it('snapshot and restore undo a seed and touch only finale partitions', async () => {
    const store = memoryFinStore()
    await seedFinale(store, input, { adminPin: '99999999' })
    const backup = await store.snapshot()
    await store.restore([])
    expect(await store.snapshot()).toEqual([])
    await store.restore(backup)
    expect(await store.snapshot()).toEqual(backup)
    await expect(store.restore([{ pk: 'R1#META', sk: 'config', value: 1 }])).rejects.toThrow(/outside the finale/)
  })
})
