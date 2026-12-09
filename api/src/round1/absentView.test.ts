import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { Round1Service } from './service'
import { memoryR1Store } from './store'
import { validateConfig, effectiveDeadline, deadlineLocks } from '../../../web/src/round1/domain/config'
import { defaultConfig } from '../../../web/src/round1/domain/defaults'
import { fmtDeadlineZones } from '../../../web/src/round1/logic'

const SECRET = 'test-secret-test-secret-test-secret'
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const asJudge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
const NOTE = 'SCREEN-ONLY-xyzzy'
const lv: Record<string, 1 | 2 | 3 | 4> = { d1: 3, d2: 3, d3: 3, d4: 3, d5: 3, v1: 3, v2: 3, v4: 3 }
const entries = [1, 2, 3].map((i) => ({
  id: `e${i}`, teamName: `T${i}`, appName: `A${i}`, university: `U${i}`, category: 'education', appUrl: 'https://a.example', deckUrl: 'https://d.example/x.pdf', videoUrl: 'https://v.example/x',
  facts: [{ label: 'Pages', value: '9' }], screeningNote: NOTE,
}))
const judges = ['j1', 'j2', 'tester'].map((id) => ({ id, name: id, title: '', affiliation: `Org ${id}` }))

async function setup(now = { t: Date.parse('2026-12-09T00:00:00Z') }, k = 1) {
  const store = memoryR1Store()
  await store.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(store, SECRET, () => new Date(now.t))
  await service.importRoster(admin, { entries, judges })
  await service.setJudgeAbsent(admin, 'tester', true)
  await service.autoAssign(admin, 'stage1', { k })
  return { service, now }
}

describe('absent judge sees all entries read-only', () => {
  it('gets every entry with facts, no notes; official judges keep their own', async () => {
    const { service } = await setup()
    const st = (await service.state(asJudge('tester'), 'stage1')) as { entries: { id: string; facts?: unknown }[]; absent: boolean }
    expect(st.absent).toBe(true)
    expect(st.entries.map((e) => e.id).sort()).toEqual(['e1', 'e2', 'e3'])
    expect(st.entries[0].facts).toBeTruthy()
    expect(JSON.stringify(st)).not.toContain(NOTE)
    expect(JSON.stringify(st)).not.toContain('screeningNote')
    const j1 = (await service.state(asJudge('j1'), 'stage1')) as { entries: unknown[]; absent: boolean }
    expect(j1.absent).toBe(false)
    expect(j1.entries.length).toBeLessThan(3) // only its own assigned entries
  })
  it('saving stays refused and creates no sheet; assignments, judgesTotal and results do not change', async () => {
    const { service } = await setup()
    const before = (await service.state(admin, 'stage1')) as { assignments: Record<string, string[]>; sheets: unknown[] }
    expect(Object.values(before.assignments).flat()).not.toContain('tester')
    await expect(service.saveScore(asJudge('tester'), 'stage1', 'e1', { sheet: lv, note: '', status: 'submitted', version: 1 }))
      .rejects.toMatchObject({ status: 403 })
    const after = (await service.state(admin, 'stage1')) as { assignments: unknown; sheets: unknown[] }
    expect(after.assignments).toEqual(before.assignments)
    expect(after.sheets).toEqual([])
    const r = (await service.results(admin, 'stage1')) as { rows?: { judgesTotal?: number }[] }
    for (const row of r.rows ?? []) expect(row.judgesTotal).toBe(1)
  })
})

describe('per-judge time zone and deadline', () => {
  const GLOBAL = '2026-12-10T10:00:00Z' // Thu 10 Dec 18:00 MYT
  const JOSH = '2026-12-11T02:00:00Z' // Thu 10 Dec 18:00 PST = Fri 11 Dec 02:00 UTC = Fri 11 Dec 10:00 MYT
  it('effective deadline: own value wins, else global', () => {
    const c = { ...defaultConfig(), judgeSettings: { j1: { timezone: 'America/Los_Angeles', deadlineAt: JOSH } } }
    expect(effectiveDeadline(c, 'j1')).toBe(JOSH)
    expect(effectiveDeadline(c, 'j2')).toBe(GLOBAL)
    expect(effectiveDeadline(c)).toBe(GLOBAL)
  })
  it('renders the global deadline for a PST judge and Josh\'s own deadline', () => {
    expect(fmtDeadlineZones(GLOBAL, 'Asia/Kuala_Lumpur', 'America/Los_Angeles'))
      .toEqual({ event: 'Thu 10 Dec 2026, 18:00', local: 'Thu 10 Dec, 02:00 PST', same: false })
    expect(fmtDeadlineZones(JOSH, 'Asia/Kuala_Lumpur', 'America/Los_Angeles'))
      .toEqual({ event: 'Fri 11 Dec 2026, 10:00', local: 'Thu 10 Dec, 18:00 PST', same: false })
    expect(fmtDeadlineZones(GLOBAL, 'Asia/Kuala_Lumpur', 'Asia/Kuala_Lumpur').same).toBe(true)
  })
  it('validates zones and dates; an old config gets defaults', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    const bad = validateConfig({ ...c, eventTimezone: 'Mars/Base', judgeSettings: { j1: { timezone: 'Nope', deadlineAt: 'soon' } } }).errors.map((e) => e.path)
    expect(bad).toEqual(expect.arrayContaining(['eventTimezone', 'judgeSettings.j1.timezone', 'judgeSettings.j1.deadlineAt']))
    const { eventTimezone: _a, judgeSettings: _b, ...old } = c
    expect(validateConfig(old).config).toMatchObject({ eventTimezone: 'Asia/Kuala_Lumpur', judgeSettings: {} })
  })
  it('auto-lock uses each judge\'s own deadline; results logic is untouched', async () => {
    const { service, now } = await setup({ t: Date.parse('2026-12-10T09:00:00Z') }, 2)
    const cfg = (await service.getConfig()).config
    await service.putConfig(admin, { config: { ...cfg, lockAtDeadline: true, judgeSettings: { j2: { timezone: 'America/Los_Angeles', deadlineAt: JOSH } } } })
    const a = (await service.state(asJudge('j1'), 'stage1')) as { entries: { id: string }[] }
    const e1 = a.entries[0].id
    const b = (await service.state(asJudge('j2'), 'stage1')) as { entries: { id: string }[] }
    now.t = Date.parse('2026-12-10T10:00:00Z') // global deadline passed
    await expect(service.saveScore(asJudge('j1'), 'stage1', e1, { sheet: lv, note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ status: 423, code: 'locked' })
    await expect(service.saveScore(asJudge('j2'), 'stage1', b.entries[0].id, { sheet: lv, note: '', status: 'submitted', version: 1 })).resolves.toBeTruthy()
    now.t = Date.parse(JOSH)
    await expect(service.saveScore(asJudge('j2'), 'stage1', b.entries[1].id, { sheet: lv, note: '', status: 'submitted', version: 1 })).rejects.toMatchObject({ code: 'locked' })
    expect(deadlineLocks({ ...cfg, lockAtDeadline: true, judgeSettings: { j2: { timezone: '', deadlineAt: JOSH } } }, Date.parse(JOSH) - 1, 'j2')).toBe(false)
  })
})
