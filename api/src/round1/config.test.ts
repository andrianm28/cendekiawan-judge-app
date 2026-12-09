import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { makeHandler } from '../handler'
import { JudgingService } from '../service'
import { memoryStore } from '../store'
import { defaultConfig, type Round1Config } from '../../../web/src/round1/domain/defaults'
import { validateConfig } from '../../../web/src/round1/domain/config'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const SECRET = 'test-secret-test-secret-test-secret'
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const judge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })

async function setup() {
  const r1 = memoryR1Store()
  await r1.putAdminPinHash(hashPin('99999999'))
  let t = Date.parse('2026-12-07T02:00:00Z')
  return { r1, service: new Round1Service(r1, SECRET, () => new Date((t += 1000))) }
}

const entries = Array.from({ length: 8 }, (_, i) => ({
  id: `e${i + 1}`, teamName: `Team ${i + 1}`, appName: `App ${i + 1}`, university: `Uni ${i + 1}`, category: 'health',
  appUrl: '', deckUrl: 'https://x.example/d.pdf', videoUrl: 'https://x.example/v',
}))
const judges = Array.from({ length: 4 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: '', affiliation: `Org ${i + 1}` }))

/** Five criteria with different points, two stages with small cuts, other wording. */
function custom(): Round1Config {
  const c = defaultConfig()
  c.eventName = 'Demo Cup'
  c.rubric.criteria = [10, 10, 20, 30, 30].map((points, i) => ({
    key: `c${i + 1}`, name: `Criterion ${i + 1}`, segment: i < 2 ? 'A' : 'B', question: `Question ${i + 1}?`, points,
    levels: { '1': 'one', '2': 'two', '3': 'three', '4': 'four' },
  }))
  c.stages = [
    { id: 's1', name: 'Heats', cutN: 3, kPerEntry: 2, source: 'all' },
    { id: 's2', name: 'Final', cutN: 2, kPerEntry: 2, source: 'shortlist-of-previous' },
  ]
  return c
}
const level = (n: 1 | 2 | 3 | 4) => ({ c1: n, c2: n, c3: n, c4: n, c5: n })

describe('configuration validation', () => {
  it('accepts the defaults and a JSON round trip', () => {
    expect(validateConfig(defaultConfig()).errors).toEqual([])
    expect(validateConfig(JSON.parse(JSON.stringify(defaultConfig()))).config).toEqual(defaultConfig())
  })
  it('lists every problem with its path', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    const bad = {
      ...c, eventName: '', deadlineAt: 'soon', extra: 1,
      stages: [{ id: 'A b', name: 'x', cutN: 0, kPerEntry: 5, source: 'shortlist-of-previous' }],
      limits: { ...defaultConfig().limits, pinLength: 3 },
      rubric: { ...defaultConfig().rubric, criteria: [{ ...defaultConfig().rubric.criteria[0], key: 'D 1', points: 0 }] },
    }
    const paths = validateConfig(bad).errors.map((e) => e.path)
    for (const p of ['eventName', 'deadlineAt', 'extra', 'stages[0].id', 'stages[0].cutN', 'stages[0].source', 'limits.pinLength', 'rubric.criteria[0].key', 'rubric.criteria[0].points']) {
      expect(paths).toContain(p)
    }
  })
  it('rejects a later stage that cuts more than the previous one', () => {
    const c = custom()
    c.stages[1].cutN = 5
    expect(validateConfig(c).errors.map((e) => e.path)).toContain('stages[1].cutN')
  })
})

describe('configuration over the service', () => {
  it('serves defaults first, then the stored version; public config is small', async () => {
    const { service } = await setup()
    expect((await service.getConfig()).version).toBe(0)
    const c = custom()
    const saved = await service.putConfig(admin, { config: c })
    expect(saved.version).toBe(1)
    expect((await service.getConfig()).config.eventName).toBe('Demo Cup')
    const pub = await service.publicConfig()
    expect(pub.eventName).toBe('Demo Cup')
    expect(Object.keys(pub).sort()).toEqual(['eventName', 'googleClientId', 'pinLength', 'roundTitle', 'subtitle', 'texts'])
    await expect(service.putConfig(judge('j1'), { config: c })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(service.putConfig(admin, { config: { ...c, eventName: '' } })).rejects.toMatchObject({ code: 'bad_config', extra: [{ path: 'eventName' }] })
    const audit = (await service.listAudit(admin)).find((a) => a.action === 'config_update')
    expect(audit?.detail).toMatchObject({ version: 1 })
  })

  it('judge PIN length, limits and categories come from the configuration', async () => {
    const { service } = await setup()
    const c = custom()
    c.limits.pinLength = 8
    c.limits.maxEntries = 3
    c.categories = [{ id: 'health', name: 'Health' }]
    await service.putConfig(admin, { config: c })
    await expect(service.importRoster(admin, { entries, judges })).rejects.toMatchObject({ code: 'bad_import' })
    const r = await service.importRoster(admin, { entries: entries.slice(0, 3), judges })
    expect(r.judges.every((j) => /^\d{8}$/.test(j.pin))).toBe(true)
    await expect(service.importRoster(admin, { entries: [{ ...entries[0], category: 'finance' }], judges })).rejects.toMatchObject({ code: 'bad_import' })
    c.categories = [{ id: 'other', name: 'Other' }]
    await expect(service.putConfig(admin, { config: c })).rejects.toMatchObject({ code: 'category_in_use' })
  })

  it('refuses to change the rubric, k or stages once sheets are submitted, unless forced; wording is free', async () => {
    const { service } = await setup()
    const c = custom()
    await service.putConfig(admin, { config: c })
    await service.importRoster(admin, { entries, judges })
    await service.autoAssign(admin, 's1', {})
    const [jid] = (await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments.e1
    await service.saveScore(judge(jid), 's1', 'e1', { sheet: level(3), note: '', status: 'submitted', version: 1 })

    const wording = custom()
    wording.eventName = 'Renamed'
    wording.rubric.criteria[0].question = 'New question?'
    wording.texts.queueTitle = 'Mine'
    expect((await service.putConfig(admin, { config: wording })).version).toBe(2)

    const points = custom()
    points.rubric.criteria[0].points = 11
    await expect(service.putConfig(admin, { config: points })).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    const k = custom()
    k.stages[0].kPerEntry = 3
    await expect(service.putConfig(admin, { config: k })).rejects.toMatchObject({ code: 'has_scores' })
    const forced = await service.putConfig(admin, { config: points, force: true })
    expect(forced.version).toBe(3)
    expect((await service.listAudit(admin)).filter((a) => a.action === 'config_update').pop()?.detail).toMatchObject({ force: true })
  })

  it('scores a custom five-criterion rubric end to end (final = 100 x sum(points x level) / (4 x sum points))', async () => {
    const { service } = await setup()
    await service.putConfig(admin, { config: custom() })
    await service.importRoster(admin, { entries: entries.slice(0, 2), judges })
    await service.autoAssign(admin, 's1', { k: 2 })
    const asg = (await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments
    // old keys are refused
    await expect(service.saveScore(judge(asg.e1[0]), 's1', 'e1', { sheet: { d1: 3 } as never, note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ code: 'bad_score' })
    await expect(service.saveScore(judge(asg.e1[0]), 's1', 'e1', { sheet: { c1: 4 }, note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ code: 'incomplete' })
    // points 10,10,20,30,30; levels 4,3,2,1,4 -> 40+30+40+30+120 = 260 of 400 -> 65
    const sheet = { c1: 4, c2: 3, c3: 2, c4: 1, c5: 4 } as const
    for (const j of asg.e1) await service.saveScore(judge(j), 's1', 'e1', { sheet, note: '', status: 'submitted', version: 1 })
    const r = await service.results(admin, 's1')
    expect(r.ranked[0]).toMatchObject({ entryId: 'e1', final: 65, avgScaled: 260 })
    // note length comes from the rubric
    await expect(service.saveScore(judge(asg.e2[0]), 's1', 'e2', { sheet: {}, note: 'x'.repeat(201), status: 'draft', version: 1 })).rejects.toMatchObject({ code: 'bad_score' })
  })

  it('locked message and CSV names come from the configuration', async () => {
    const { service } = await setup()
    const c = custom()
    c.csv.filename = 'heats.csv'
    c.csv.headers.final = 'Score'
    c.csv.headers.criterionAvg = 'Mean {name}'
    c.texts.lockedBanner = '{stage} is closed.'
    await service.putConfig(admin, { config: c })
    await service.importRoster(admin, { entries: entries.slice(0, 2), judges })
    await service.autoAssign(admin, 's1', {})
    const csv = await service.exportCsv(admin, 's1')
    expect(csv.filename).toBe('heats.csv')
    expect(csv.body.split('\r\n')[0]).toContain('Score')
    expect(csv.body.split('\r\n')[0]).toContain('Mean Criterion 1')
    await service.setLocked(admin, 's1', true)
    const asg = (await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments
    await expect(service.saveScore(judge(asg.e1[0]), 's1', 'e1', { sheet: {}, note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ code: 'locked', message: 'Heats is closed.' })
  })

  it('conflict rule can be switched off or pointed at another field', async () => {
    const { service } = await setup()
    const c = custom()
    c.conflictRule = { enabled: true, entryField: 'teamName', judgeField: 'name' }
    await service.putConfig(admin, { config: c })
    await service.importRoster(admin, { entries: [{ ...entries[0], teamName: 'Judge 1' }], judges })
    await service.autoAssign(admin, 's1', { k: 3 })
    expect((await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments.e1).not.toContain('j1')
    c.conflictRule.enabled = false
    await service.putConfig(admin, { config: c })
    await service.setAssignment(admin, 's1', 'e1', { judgeIds: ['j1'] })
  })
})

describe('stage 2: shortlist and Top N', () => {
  it('stage 1 lock -> tie at the cut blocks -> resolve -> open stage 2 -> score -> final list', async () => {
    const { service } = await setup()
    await service.putConfig(admin, { config: custom() })
    await service.importRoster(admin, { entries, judges })
    // stage 2 is closed before anything happens
    await expect(service.state(admin, 's2')).rejects.toMatchObject({ code: 'stage_not_open' })
    await service.autoAssign(admin, 's1', {})
    const asg = (await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments
    // e1=4, e2=3, e3=e4=e5=2, e6..e8=1: Top 3 cuts through the three-way tie for place 3
    const lv: Record<string, 1 | 2 | 3 | 4> = { e1: 4, e2: 3, e3: 2, e4: 2, e5: 2, e6: 1, e7: 1, e8: 1 }
    for (const e of entries) for (const j of asg[e.id]) await service.saveScore(judge(j), 's1', e.id, { sheet: level(lv[e.id]), note: '', status: 'submitted', version: 1 })
    await expect(service.openStage(admin, 's2', {})).rejects.toMatchObject({ code: 'previous_not_locked' })
    await service.setLocked(admin, 's1', true)
    const r1 = await service.results(admin, 's1')
    expect(r1.cutLine).toMatchObject({ n: 3, tiedAcrossCut: ['e3', 'e4', 'e5'], slots: 1, resolved: null })
    expect(r1.shortlist).toBeNull()
    await expect(service.openStage(admin, 's2', {})).rejects.toMatchObject({ code: 'tie_unresolved' })
    await expect(service.resolveTie(admin, 's1', { keep: ['e3', 'e4'] })).rejects.toMatchObject({ code: 'bad_resolution' })
    await expect(service.resolveTie(admin, 's1', { keep: ['e1'] })).rejects.toMatchObject({ code: 'bad_resolution' })
    await service.resolveTie(admin, 's1', { keep: ['e4'] })
    expect((await service.results(admin, 's1')).shortlist).toEqual(['e1', 'e2', 'e4'])
    const opened = await service.openStage(admin, 's2', {})
    expect(opened.shortlist).toEqual(['e1', 'e2', 'e4'])
    await expect(service.setLocked(admin, 's1', false)).rejects.toMatchObject({ code: 'next_stage_open' })
    await expect(service.resolveTie(admin, 's1', { keep: ['e3'] })).rejects.toMatchObject({ code: 'next_stage_open' })

    // stage 2 holds only the shortlist, with its own assignments and sheets
    expect((await service.stages()).map((s) => [s.id, s.open, s.locked])).toEqual([['s1', true, true], ['s2', true, false]])
    const st2 = await service.state(admin, 's2') as { entries: { id: string }[] }
    expect(st2.entries.map((e) => e.id)).toEqual(['e1', 'e2', 'e4'])
    await service.autoAssign(admin, 's2', {})
    const asg2 = (await service.state(admin, 's2') as { assignments: Record<string, string[]> }).assignments
    expect(Object.values(asg2).every((l) => l.length === 2)).toBe(true)
    const [j] = asg2.e1
    await expect(service.saveScore(judge(j), 's2', 'e3', { sheet: {}, note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ code: 'not_found' })
    // stage 1 stays locked, stage 2 takes writes
    await expect(service.saveScore(judge(asg[('e1')][0]), 's1', 'e1', { sheet: level(1), note: '', status: 'draft', version: 5 })).rejects.toMatchObject({ code: 'locked' })
    const lv2: Record<string, 1 | 2 | 3 | 4> = { e1: 3, e2: 4, e4: 1 }
    for (const id of ['e1', 'e2', 'e4']) for (const jj of asg2[id]) await service.saveScore(judge(jj), 's2', id, { sheet: level(lv2[id]), note: '', status: 'submitted', version: 1 })
    // the same judge keeps a separate sheet per stage
    const mine1 = (await service.state(judge(j), 's1') as { sheets: { entryId: string }[] }).sheets
    const mine2 = (await service.state(judge(j), 's2') as { sheets: { entryId: string }[] }).sheets
    expect(mine2.every((x) => ['e1', 'e2', 'e4'].includes(x.entryId))).toBe(true)
    expect(mine1.length).not.toBe(0)
    const r2 = await service.results(admin, 's2')
    expect(r2.ranked.map((r) => r.entryId)).toEqual(['e2', 'e1', 'e4'])
    expect(r2.shortlist).toEqual(['e2', 'e1'])
    expect((await service.exportCsv(admin, 's2')).body.trim().split('\r\n')).toHaveLength(4)
    // every stage action is in the audit log with its stage
    const audit = await service.listAudit(admin)
    expect(audit.filter((a) => ['resolve_tie', 'open_stage'].includes(a.action)).map((a) => a.action)).toEqual(['resolve_tie', 'open_stage'])
    expect(audit.find((a) => a.action === 'resolve_tie')?.detail).toMatchObject({ stage: 's1', keep: ['e4'] })
  })

  it('refuses to open stage 2 with incomplete entries unless forced, and routes work through HTTP', async () => {
    const { service } = await setup()
    await service.putConfig(admin, { config: custom() })
    await service.importRoster(admin, { entries: entries.slice(0, 4), judges })
    await service.autoAssign(admin, 's1', {})
    const asg = (await service.state(admin, 's1') as { assignments: Record<string, string[]> }).assignments
    for (const e of entries.slice(0, 3)) for (const j of asg[e.id]) await service.saveScore(judge(j), 's1', e.id, { sheet: level(4), note: '', status: 'submitted', version: 1 })
    await service.setLocked(admin, 's1', true)
    // 3 entries tie on the average and 1 is incomplete: cut 3 over 3 ranked is clean
    await expect(service.openStage(admin, 's2', {})).rejects.toMatchObject({ code: 'incomplete_entries' })
    const handler = makeHandler(new JudgingService(memoryStore(), SECRET), SECRET, service)
    const call = async (method: string, path: string, body?: unknown, token?: string) => {
      const r = (await handler({
        requestContext: { http: { method } } as never, rawPath: path, headers: token ? { authorization: `Bearer ${token}` } : {},
        body: body === undefined ? undefined : JSON.stringify(body),
      })) as { statusCode: number; body: string }
      return { status: r.statusCode, body: r.body.startsWith('{') || r.body.startsWith('[') ? JSON.parse(r.body) : r.body }
    }
    expect((await call('GET', '/r1/public-config')).body.eventName).toBeTruthy()
    const token = (await call('POST', '/r1/login', { pin: '99999999' })).body.token
    expect((await call('GET', '/r1/stages', undefined, token)).body).toHaveLength(2)
    expect((await call('POST', '/r1/admin/stages/s2/open', { force: true }, token)).status).toBe(200)
    expect((await call('GET', '/r1/state/s2', undefined, token)).body.entries).toHaveLength(3)
    expect((await call('PUT', '/r1/admin/config', { config: { eventName: '' } }, token)).status).toBe(400)
    expect((await call('GET', '/r1/config', undefined, token)).body.config.stages[1].id).toBe('s2')
    expect((await call('GET', '/r1/state/nope', undefined, token)).status).toBe(404)
  })
})

describe('old stored configuration', () => {
  it('getConfig fills texts and home keys that the stored configuration lacks', async () => {
    const { r1, service } = await setup()
    const old = JSON.parse(JSON.stringify(defaultConfig())) as Record<string, any>
    delete old.texts.countdownTitle; delete old.texts.tourTake
    old.home = { showGuide: true, showStatus: true }
    delete old.viewer; delete old.tour
    await r1.putConfig({ version: 1, updatedAt: '2026-12-01T00:00:00Z', config: old as never })
    const got = (await service.getConfig()).config
    expect(got.texts.countdownTitle).toBe(defaultConfig().texts.countdownTitle)
    expect(got.texts.tourTake).toBe(defaultConfig().texts.tourTake)
    expect(got.home.guideVideoUrl).toBe('')
    expect(got.viewer.enabled).toBe(true)
    expect(got.tour.steps.length).toBeGreaterThan(0)
  })
})
