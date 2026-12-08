import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { makeHandler } from '../handler'
import { ApiError, CORRECTION_STEP, JudgingService } from '../service'
import { memoryStore } from '../store'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const S1 = 'stage1'
const SECRET = 'test-secret-test-secret-test-secret'
const UNIS = ['UM', 'UPM', 'UKM', 'USM', 'UTM', 'UiTM']
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })

const entries = Array.from({ length: 90 }, (_, i) => ({
  id: `e${String(i + 1).padStart(2, '0')}`, teamName: `Team ${i + 1}`, appName: `App ${i + 1}`, university: UNIS[i % UNIS.length],
  category: (['education', 'health', 'environment', 'finance', 'govtech'] as const)[i % 5],
  appUrl: 'https://app.example/x', deckUrl: 'https://deck.example/x.pdf', videoUrl: 'https://video.example/x',
}))
const judges = Array.from({ length: 8 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: 'Dr', affiliation: i < 3 ? UNIS[i] : `Org ${i}` }))

async function setup() {
  const r1 = memoryR1Store()
  await r1.putAdminPinHash(hashPin('99999999'))
  let t = Date.parse('2026-12-07T02:00:00Z')
  const service = new Round1Service(r1, SECRET, () => new Date((t += 1000)))
  const admin = await service.login('99999999')
  return { r1, service, adminSession: { role: 'admin' as const, sub: 'admin', exp: 9e9 }, admin }
}

describe('Round 1 service: full flow', () => {
  it('imports, assigns, scores, ranks, reassigns an absent judge, locks, corrects and resets', async () => {
    const { service, r1 } = await setup()
    const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
    const asJudge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })

    // import: PINs come back once, links must be https
    await expect(service.importRoster(admin, { entries: [{ ...entries[0], deckUrl: 'http://x.example' }], judges })).rejects.toMatchObject({ code: 'bad_import' })
    const imported = await service.importRoster(admin, { entries, judges })
    expect(imported.entries).toBe(90)
    expect(imported.judges).toHaveLength(8)
    expect(new Set(imported.judges.map((j) => j.pin)).size).toBe(8)
    const login = await service.login(imported.judges[3].pin)
    expect(login).toMatchObject({ role: 'judge', judge: { id: 'j4' } })

    // assign k=5 (the default): 450 pairs, balanced, no conflicts
    const dry = await service.autoAssign(admin, S1, { dryRun: true })
    expect((await service.state(admin, S1) as { assignments: object }).assignments).toEqual({})
    const plan = await service.autoAssign(admin, S1, {})
    expect(plan.problems).toEqual([])
    expect(plan.assignments).toEqual(dry.assignments)
    const loads = judges.map((j) => Object.values(plan.assignments).filter((l) => l.includes(j.id)).length)
    expect(loads.reduce((a, b) => a + b, 0)).toBe(450)
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1)
    for (const e of entries) {
      expect(plan.assignments[e.id]).toHaveLength(5)
      for (const jid of plan.assignments[e.id]) expect(judges.find((j) => j.id === jid)!.affiliation).not.toBe(e.university)
    }

    // a judge only sees and scores assigned entries
    const j1 = (await service.state(asJudge('j1'), S1)) as { entries: { id: string }[] }
    expect(j1.entries.length).toBe(loads[0])
    const notMine = entries.find((e) => !plan.assignments[e.id].includes('j1'))!
    await expect(service.saveScore(asJudge('j1'), S1, notMine.id, { sheet: lv(3), note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ code: 'not_assigned' })
    await expect(service.saveScore(asJudge('j1'), S1, j1.entries[0].id, { sheet: { d1: 3 }, note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ code: 'incomplete' })

    // everyone submits everything: the level depends on the entry number so there is a spread
    const levelOf = (i: number) => ((i % 4) + 1) as 1 | 2 | 3 | 4
    const submitAll = async (only?: (jid: string, eid: string) => boolean) => {
      for (const [i, e] of entries.entries()) {
        for (const jid of plan.assignments[e.id]) {
          if (only && !only(jid, e.id)) continue
          await service.saveScore(asJudge(jid), S1, e.id, { sheet: lv(levelOf(i)), note: '', status: 'submitted', version: 1 })
        }
      }
    }
    // j2 is absent from the start of scoring: submit all except j2's sheets
    await submitAll((jid) => jid !== 'j2')
    let results = await service.results(admin, S1)
    expect(results.ranked.length).toBeLessThan(90)
    expect(results.incomplete.every((r) => r.judgesDone < r.judgesTotal)).toBe(true)

    // stale version is refused with the current sheet
    const first = j1.entries[0].id
    await expect(service.saveScore(asJudge('j1'), S1, first, { sheet: lv(1), note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ status: 409, code: 'stale' })

    // absent judge: unsubmitted entries move to others, then all complete
    const moved = await service.setJudgeAbsent(admin, 'j2', true)
    // Every other sheet is already submitted and cannot move, so with k=5 the greedy top-up may leave a
    // spread above 1; it must say so (never hide it) and never break the conflict or k rules.
    expect(moved.problems.every((p) => p.code === 'unbalanced')).toBe(true)
    expect(Object.values(moved.assignments[S1]).some((l) => l.includes('j2'))).toBe(false)
    await expect(service.saveScore(asJudge('j2'), S1, entries[0].id, { sheet: lv(1), note: '', status: 'draft', version: 9 })).rejects.toBeInstanceOf(ApiError)
    for (const [i, e] of entries.entries()) {
      for (const jid of moved.assignments[S1][e.id]) {
        const have = (await service.state(admin, S1) as { sheets: { judgeId: string; entryId: string; status: string }[] }).sheets
          .some((s) => s.judgeId === jid && s.entryId === e.id && s.status === 'submitted')
        if (!have) await service.saveScore(asJudge(jid), S1, e.id, { sheet: lv(levelOf(i)), note: '', status: 'submitted', version: 1 })
      }
    }
    results = await service.results(admin, S1)
    expect(results.ranked).toHaveLength(90)
    expect(results.incomplete).toEqual([])
    expect(results.ranked[0].rank).toBe(1)
    expect(results.ranked[0].final).toBe(100)
    // 90 entries over 4 levels: a big tie group at the top straddles the cut
    expect(results.cutLine.tiedAcrossCut.length).toBeGreaterThan(10)

    // lock: judges are frozen, the operator can still correct with a reason
    await service.setLocked(admin, S1, true)
    await expect(service.saveScore(asJudge('j1'), S1, first, { sheet: lv(1), note: '', status: 'submitted', version: 2 })).rejects.toMatchObject({ code: 'locked' })
    const target = results.ranked[0].entryId
    const judgeOfTarget = moved.assignments[S1][target][0]
    await expect(service.correctScore(admin, S1, judgeOfTarget, target, { sheet: lv(1), note: '', status: 'submitted', reason: '  ' })).rejects.toMatchObject({ code: 'reason_required' })
    const fixed = await service.correctScore(admin, S1, judgeOfTarget, target, { sheet: lv(1), note: 'typo', status: 'submitted', reason: 'Tablet mis-tap' })
    expect(fixed.version).toBeGreaterThanOrEqual(CORRECTION_STEP)
    const audit = await service.listAudit(admin)
    expect(audit.find((a) => a.action === 'correct_score')?.detail).toMatchObject({ reason: 'Tablet mis-tap', judgeId: judgeOfTarget, entryId: target })
    const after = await service.results(admin, S1)
    expect(after.ranked.find((r) => r.entryId === target)!.final).toBeLessThan(100)

    // csv: header + 90 rows
    expect((await service.exportCsv(admin, S1)).body.trim().split('\r\n')).toHaveLength(91)

    // reset: needs the stronger phrase while locked, keeps judges and PINs, clears the rest
    await expect(service.reset(admin, 'RESET')).rejects.toMatchObject({ code: 'confirm_required' })
    await service.reset(admin, 'RESET LOCKED ROUND')
    expect((await service.state(admin, S1) as { locked: boolean; sheets: unknown[] }).locked).toBe(false)
    expect((await service.state(admin, S1) as { sheets: unknown[] }).sheets).toEqual([])
    expect((await r1.getJudges()).length).toBe(8)
    expect(await service.login(imported.judges[0].pin)).toMatchObject({ role: 'judge' })
  })

  it('refuses manual assignments with a conflict and warns below k', async () => {
    const { service } = await setup()
    const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
    await service.importRoster(admin, { entries: entries.slice(0, 6), judges })
    await service.autoAssign(admin, S1, {})
    await expect(service.setAssignment(admin, S1, 'e01', { judgeIds: ['j1', 'j4', 'j5'] })).rejects.toMatchObject({ code: 'conflict' })
    const r = await service.setAssignment(admin, S1, 'e01', { judgeIds: ['j4', 'j5'] })
    expect(r.warnings).toHaveLength(1)
  })

  it('refuses a re-import over submitted sheets unless forced', async () => {
    const { service } = await setup()
    const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
    await service.importRoster(admin, { entries: entries.slice(0, 10), judges })
    const plan = await service.autoAssign(admin, S1, {})
    const [jid] = plan.assignments.e01
    await service.saveScore({ role: 'judge', sub: jid, exp: 9e9 }, S1, 'e01', { sheet: lv(3), note: '', status: 'submitted', version: 1 })
    await expect(service.importRoster(admin, { entries: entries.slice(0, 10), judges })).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    const again = await service.importRoster(admin, { entries: entries.slice(0, 10), judges, force: true })
    expect(again.judges).toHaveLength(judges.length)
    expect((await service.results(admin, S1)).incomplete.every((r) => r.judgesDone === 0)).toBe(true)
  })

  it('rejects judges calling admin routes and bad PINs, and serves /r1 through the handler', async () => {
    const { service, r1 } = await setup()
    const old = new JudgingService(memoryStore(), SECRET)
    const handler = makeHandler(old, SECRET, service)
    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const r = (await handler({
        requestContext: { http: { method } } as never, rawPath: path, headers: token ? { authorization: `Bearer ${token}` } : {},
        body: body === undefined ? undefined : JSON.stringify(body),
      })) as { statusCode: number; body: string }
      return { status: r.statusCode, body: r.body && r.body.startsWith('{') ? JSON.parse(r.body) : r.body }
    }
    expect((await call('POST', '/r1/login', { pin: '00000000' })).status).toBe(401)
    const admin = (await call('POST', '/r1/login', { pin: '99999999' })).body.token
    const imp = await call('PUT', '/r1/admin/import', { entries: entries.slice(0, 6), judges }, admin)
    expect(imp.status).toBe(200)
    const judge = (await call('POST', '/r1/login', { pin: imp.body.judges[4].pin })).body.token
    expect((await call('GET', '/r1/admin/stages/stage1/results', undefined, judge)).status).toBe(403)
    expect((await call('GET', '/r1/state/stage1')).status).toBe(401)
    expect((await call('GET', '/r1/admin/stages/stage1/export.csv', undefined, admin)).status).toBe(200)
    expect((await call('GET', '/r1/nope', undefined, admin)).status).toBe(404)
    await r1.getEntries()
  })
})

describe('Round 1 import keepJudges', () => {
  it('replaces teams, keeps judges and PINs, clears assignments, and survives a reset', async () => {
    const { service, adminSession } = await setup()
    await expect(service.importRoster(adminSession, { entries: entries.slice(0, 6), keepJudges: true })).rejects.toMatchObject({ code: 'no_judges' })
    const first = await service.importRoster(adminSession, { entries: entries.slice(0, 6), judges: judges.slice(0, 3) })
    await service.autoAssign(adminSession, S1, { k: 2 })
    await expect(service.importRoster(adminSession, { entries, judges, keepJudges: true })).rejects.toMatchObject({ code: 'bad_import' })
    const again = await service.importRoster(adminSession, { entries: entries.slice(10, 20), keepJudges: true })
    expect(again).toMatchObject({ entries: 10, keptJudges: 3, judges: [] })
    expect((await service.state(adminSession, S1) as { assignments: object }).assignments).toEqual({})
    for (const j of first.judges) expect(await service.login(j.pin)).toMatchObject({ role: 'judge', judge: { id: j.id } })
    await service.reset(adminSession, 'RESET')
    for (const j of first.judges) expect(await service.login(j.pin)).toMatchObject({ role: 'judge' })
  })

  it('keeps submitted scores of teams that stay, without force', async () => {
    const { service, adminSession } = await setup()
    await service.importRoster(adminSession, { entries: entries.slice(0, 6), judges: judges.slice(0, 3) })
    await service.autoAssign(adminSession, S1, { k: 2 })
    const st = (await service.state(adminSession, S1)) as { assignments: Record<string, string[]> }
    const jid = st.assignments.e01[0]
    await service.saveScore({ role: 'judge', sub: jid, exp: 9e9 }, S1, 'e01', { sheet: lv(3), note: '', status: 'submitted', version: 1 })
    await service.importRoster(adminSession, { entries: entries.slice(0, 8), keepJudges: true })
    await service.autoAssign(adminSession, S1, { k: 2 })
    const after = (await service.state(adminSession, S1)) as { assignments: Record<string, string[]> }
    expect(after.assignments.e01).toContain(jid)
    expect(Object.keys(after.assignments)).toHaveLength(8)
  })
})

// PIN hashing is slow on purpose, so these tests run many logins and need more time.
describe('Round 1 login lockout', { timeout: 60_000 }, () => {
  const A = '203.0.113.10'
  const B = '203.0.113.20'
  async function lockSetup() {
    const s = await setup()
    const imp = await s.service.importRoster(s.adminSession, { entries: entries.slice(0, 6), judges: judges.slice(0, 2) })
    return { ...s, pin: imp.judges[0].pin as string }
  }
  const wrong = async (service: Round1Service, ip: string, n: number, base = 200000) => {
    for (let i = 0; i < n; i++) await service.login(String(base + i), ip).catch(() => undefined)
  }

  it('a typo storm from IP A does not block IP B', async () => {
    const { service, pin } = await lockSetup()
    const max = (await service.getConfig()).config.limits.loginMaxFailures
    await wrong(service, A, max)
    await expect(service.login(pin, A)).rejects.toMatchObject({ status: 429, code: 'too_many_tries' })
    expect(await service.login(pin, B)).toMatchObject({ role: 'judge' })
  })

  it('brute force from one IP is still blocked, and the operator still gets in and clears it', async () => {
    const { service, pin } = await lockSetup()
    const max = (await service.getConfig()).config.limits.loginMaxFailures
    await wrong(service, A, max)
    for (let i = 0; i < 5; i++) await expect(service.login(String(300000 + i), A)).rejects.toMatchObject({ status: 429 })
    expect(await service.login('99999999', A)).toMatchObject({ role: 'admin' })
    expect(await service.login(pin, A)).toMatchObject({ role: 'judge' })
  })

  it('the global backstop pauses judges from every IP, but not the operator', async () => {
    const { service, pin } = await lockSetup()
    const cur = await service.getConfig()
    const config = { ...cur.config, limits: { ...cur.config.limits, loginMaxFailures: 3, loginGlobalMaxFailures: 10 } }
    await service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config })
    for (let k = 0; k < 4; k++) await wrong(service, `198.51.100.${k}`, 3, 400000 + k * 10)
    await expect(service.login(pin, '198.51.100.99')).rejects.toMatchObject({ status: 429 })
    expect(await service.login('99999999', '198.51.100.99')).toMatchObject({ role: 'admin' })
    expect(await service.login(pin, '198.51.100.99')).toMatchObject({ role: 'judge' })
  })

  it('a config saved without the new limit still validates, and the global limit cannot be below the per-IP one', async () => {
    const { service } = await lockSetup()
    const cur = (await service.getConfig()).config
    const { loginGlobalMaxFailures: _g, ...old } = cur.limits
    await service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config: { ...cur, limits: old } })
    await expect(service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config: { ...cur, limits: { ...cur.limits, loginGlobalMaxFailures: 5 } } }))
      .rejects.toMatchObject({ status: 400 })
  })

  it('the handler counts by the API Gateway source IP, not by a client header', async () => {
    const { service, pin } = await lockSetup()
    const cur = await service.getConfig()
    await service.putConfig({ role: 'admin', sub: 'admin', exp: 9e9 }, { config: { ...cur.config, limits: { ...cur.config.limits, loginMaxFailures: 3 } } })
    const handler = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET, service)
    const login = async (p: string, sourceIp: string, xff?: string) => (await handler({
      requestContext: { http: { method: 'POST', sourceIp } } as never, rawPath: '/r1/login',
      headers: xff ? { 'x-forwarded-for': xff } : {}, body: JSON.stringify({ pin: p }),
    }) as { statusCode: number }).statusCode
    for (let i = 0; i < 3; i++) expect(await login(String(500000 + i), A, `10.0.0.${i}`)).toBe(401)
    expect(await login(pin, A, '10.0.0.99')).toBe(429)
    expect(await login(pin, B)).toBe(200)
  })
})
