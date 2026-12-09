import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { handleRound1 } from './routes'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const S1 = 'stage1'
const SECRET = 'test-secret-test-secret-test-secret'
const base = (i: number) => ({
  id: `e${i}`, teamName: `Team ${i}`, appName: `App ${i}`, university: `Uni ${i}`, category: 'education',
  appUrl: 'https://app.example/x', deckUrl: 'https://deck.example/x.pdf', videoUrl: 'https://video.example/x',
})
const judges = [1, 2].map((i) => ({ id: `j${i}`, name: `Judge ${i}`, title: 'Dr', affiliation: `Org ${i}` }))
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const asJudge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
const SECRET_NOTE = 'SCREEN-ONLY-xyzzy: weak on Real problem'

async function setup(entries: unknown[]) {
  const store = memoryR1Store()
  await store.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(store, SECRET)
  const imp = await service.importRoster(admin, { entries, judges })
  await service.autoAssign(admin, S1, { k: 2 })
  return { store, service, pins: imp.judges }
}

describe('quick facts', () => {
  const entries: Record<string, unknown>[] = [
    { ...base(1), facts: [{ label: 'Deck pages', value: '12' }, { label: 'Video', value: '4:10' }] },
    base(2),
  ]
  it('reaches the judge, is optional, and entries without facts still import', async () => {
    const { service } = await setup(entries)
    const s = (await service.state(asJudge('j1'), S1)) as { entries: { id: string; facts?: unknown }[] }
    expect(s.entries.find((e) => e.id === 'e1')?.facts).toEqual(entries[0].facts)
    expect(s.entries.find((e) => e.id === 'e2')).not.toHaveProperty('facts')
  })
  it('is hidden from judges when switched off', async () => {
    const { service } = await setup(entries)
    const c = (await service.getConfig()).config
    c.quickFacts.enabled = false
    await service.putConfig(admin, { config: c })
    expect(JSON.stringify(await service.state(asJudge('j1'), S1))).not.toContain('Deck pages')
  })
  it('is validated against the configured limits', async () => {
    const store = memoryR1Store()
    const service = new Round1Service(store, SECRET)
    const bad = (facts: unknown) => service.importRoster(admin, { entries: [{ ...base(1), facts }], judges })
    await expect(bad('x')).rejects.toMatchObject({ code: 'bad_import' })
    await expect(bad([{ label: 'a', value: '' }])).rejects.toMatchObject({ code: 'bad_import' })
    await expect(bad([{ label: 'a', value: 'x'.repeat(81) }])).rejects.toMatchObject({ code: 'bad_import' })
    await expect(bad(Array.from({ length: 9 }, (_, i) => ({ label: `l${i}`, value: 'v' })))).rejects.toMatchObject({ code: 'bad_import' })
    const c = (await service.getConfig()).config
    c.quickFacts.maxItems = 9
    await service.putConfig(admin, { config: c })
    await expect(bad(Array.from({ length: 9 }, (_, i) => ({ label: `l${i}`, value: 'v' })))).resolves.toBeTruthy()
  })
  it('PUT facts sets and clears facts without touching PINs, assignments or entries otherwise', async () => {
    const { store, service } = await setup([base(1), base(2)])
    const keep = async () => JSON.stringify([await store.getJudges(), await store.getAssignments(S1)])
    const before = await keep()
    await service.putFacts(admin, { facts: { e2: [{ label: 'Video', value: '3:00' }] } })
    expect(await keep()).toBe(before)
    expect((await store.getEntries()).find((e) => e.id === 'e2')?.facts).toEqual([{ label: 'Video', value: '3:00' }])
    await service.putFacts(admin, { facts: { e2: [] } })
    expect((await store.getEntries()).find((e) => e.id === 'e2')).not.toHaveProperty('facts')
    await expect(service.putFacts(admin, { facts: { nope: [] } })).rejects.toMatchObject({ code: 'bad_facts' })
    await expect(service.putFacts(asJudge('j1'), { facts: {} })).rejects.toMatchObject({ status: 403 })
  })
  it('an old stored configuration without quickFacts gets the defaults', async () => {
    const store = memoryR1Store()
    const service = new Round1Service(store, SECRET)
    const c = (await service.getConfig()).config as unknown as Record<string, unknown>
    delete c.quickFacts
    await store.putConfig({ version: 1, updatedAt: 'x', config: c as never })
    expect((await service.getConfig()).config.quickFacts).toEqual({ enabled: true, title: 'Quick facts', maxItems: 8, maxLen: 80 })
  })
})

describe('operator-only screening notes', () => {
  const entries = [{ ...base(1), screeningNote: SECRET_NOTE }, base(2)]

  it('never appears in any judge-readable API, but the operator sees it in state and CSV', async () => {
    const { store, service, pins } = await setup(entries)
    const login = async (pin: string) => ({ authorization: `Bearer ${(await service.login(pin)).token}` })
    const call = async (method: string, path: string, who: { authorization: string }, body?: unknown) =>
      (await handleRound1(service, SECRET, { method, parts: path.split('/').filter(Boolean), headers: who, body: body ? JSON.stringify(body) : undefined })).body
    const j = await login(pins[0].pin)
    for (const path of ['/state/stage1', '/config', '/stages', '/feedback', '/public-config']) expect(await call('GET', path, j)).not.toContain('xyzzy')
    expect(JSON.stringify(await store.getEntries())).not.toContain('xyzzy')
    expect(await call('GET', '/admin/notes', j)).not.toContain('xyzzy')
    expect(await call('GET', '/admin/stages/stage1/export.csv', j)).not.toContain('xyzzy')
    expect(JSON.stringify(await service.state(asJudge('j2'), S1))).not.toContain('xyzzy')
    const a = await login('99999999')
    expect(JSON.parse(await call('GET', '/state/stage1', a)).notes).toEqual({ e1: SECRET_NOTE })
    const csv = await call('GET', '/admin/stages/stage1/export.csv', a)
    const none = await setup([base(1)])
    expect((await none.service.exportCsv(admin, S1)).body).not.toContain('Screening note')
    expect(csv.split('\r\n')[0]).toMatch(/Screening note$/)
    expect(csv).toContain(SECRET_NOTE)
  })

  it('a judge cannot write notes', async () => {
    const { service } = await setup(entries)
    await expect(service.putNotes(asJudge('j1'), { notes: { e1: 'hi' } })).rejects.toMatchObject({ status: 403 })
  })

  it('PUT notes changes only notes: PINs, assignments, entries and sheets stay; "" clears; unknown ids are refused', async () => {
    const { store, service } = await setup([base(1), base(2)])
    const before = JSON.stringify([await store.getJudges(), await store.getAssignments(S1), await store.getEntries()])
    await service.putNotes(admin, { notes: { e2: ' a note ' } })
    expect(JSON.stringify([await store.getJudges(), await store.getAssignments(S1), await store.getEntries()])).toBe(before)
    expect(((await service.state(admin, S1)) as { notes: unknown }).notes).toEqual({ e2: 'a note' })
    await service.putNotes(admin, { notes: { e2: '' } })
    expect(((await service.state(admin, S1)) as { notes: unknown }).notes).toEqual({})
    await expect(service.putNotes(admin, { notes: { nope: 'x' } })).rejects.toMatchObject({ code: 'bad_notes' })
    await expect(service.putNotes(admin, { notes: { e1: 'x'.repeat(2001) } })).rejects.toMatchObject({ code: 'bad_notes' })
  })

  it('does not touch scores or ranking, survives keepJudges import and drops notes of removed teams', async () => {
    const { service } = await setup(entries)
    const lv: Record<string, 1 | 2 | 3 | 4> = { d1: 3, d2: 3, d3: 3, d4: 3, d5: 3, v1: 3, v2: 3, v4: 3 }
    for (const j of ['j1', 'j2']) for (const e of ['e1', 'e2']) await service.saveScore(asJudge(j), S1, e, { sheet: lv, note: '', status: 'submitted', version: 1 })
    const r = JSON.stringify((await service.results(admin, S1)).ranked)
    await service.putNotes(admin, { notes: { e2: 'other' } })
    expect(JSON.stringify((await service.results(admin, S1)).ranked)).toBe(r)
    await service.importRoster(admin, { keepJudges: true, entries: [base(1), base(3)] })
    expect(((await service.state(admin, S1)) as { notes: unknown }).notes).toEqual({ e1: SECRET_NOTE })
  })
})
