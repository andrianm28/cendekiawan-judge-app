import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { Round1Service } from './service'
import { memoryR1Store } from './store'
import { defaultConfig } from '../../../web/src/round1/domain/defaults'
import { orderForJudge } from '../../../web/src/round1/domain/judgeOrder'

const SECRET = 'test-secret-test-secret-test-secret'
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const asJudge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
const NAMES = 'Zulu Yankee Xray Whisky Victor Uniform Tango Sierra Romeo Quebec Papa Oscar November Mike Lima Kilo Juliet India Hotel Golf'.split(' ')
// Import order = screening rank (rank 1 first). Names are deliberately not alphabetical.
const entries = NAMES.map((n, i) => ({
  id: `e${String(i + 1).padStart(2, '0')}`, teamName: n, appName: `A${i}`, university: `U${i}`, category: 'education', appUrl: 'https://a.example', deckUrl: 'https://d.example/x.pdf', videoUrl: 'https://v.example/x',
  screeningNote: `Screening v7b: final rank ${i + 1}`,
}))
const judges = ['j1', 'j2', 'j3', 'tester'].map((id) => ({ id, name: id, title: '', affiliation: `Org ${id}` }))
const ids = (st: unknown) => (st as { entries: { id: string }[] }).entries.map((e) => e.id)

async function setup(mode?: 'alpha') {
  const store = memoryR1Store()
  await store.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(store, SECRET, () => new Date('2026-12-09T00:00:00Z'))
  await service.importRoster(admin, { entries, judges })
  await service.setJudgeAbsent(admin, 'tester', true)
  await service.autoAssign(admin, 'stage1', { k: 3 })
  if (mode) {
    const cfg = defaultConfig()
    await service.putConfig(admin, { config: { ...cfg, home: { ...cfg.home, judgeOrder: mode } } })
  }
  return service
}

describe('judge team order never carries the screening rank', () => {
  it('shuffle: stable per judge, different between judges, not the import order', async () => {
    const s = await setup()
    const a1 = ids(await s.state(asJudge('tester'), 'stage1'))
    const a2 = ids(await s.state(asJudge('tester'), 'stage1'))
    const b = ids(await s.state(asJudge('j1'), 'stage1'))
    const c = ids(await s.state(asJudge('j2'), 'stage1'))
    expect(a1).toEqual(a2)
    expect(a1).not.toEqual(entries.map((e) => e.id))
    expect(a1).not.toEqual([...a1].sort())
    expect(a1.length).toBe(20)
    expect(new Set(a1).size).toBe(20)
    // j1 and j2 each see a subset; their relative order must not follow the import order either
    for (const x of [b, c]) expect(x).not.toEqual([...x].sort())
    expect(orderForJudge(entries, 'j1', 'shuffle').map((e) => e.id)).not.toEqual(orderForJudge(entries, 'j2', 'shuffle').map((e) => e.id))
  })
  it('alpha: A to Z by team name for every judge, including the absent one', async () => {
    const s = await setup('alpha')
    const sorted = [...NAMES].sort()
    const byId = Object.fromEntries(entries.map((e) => [e.id, e.teamName]))
    expect(ids(await s.state(asJudge('tester'), 'stage1')).map((i) => byId[i])).toEqual(sorted)
    const j = ids(await s.state(asJudge('j1'), 'stage1')).map((i) => byId[i])
    expect(j).toEqual([...j].sort())
  })
  it('judge replies carry no rank or note; operator keeps the screening order', async () => {
    const s = await setup()
    const st = await s.state(asJudge('tester'), 'stage1')
    expect(JSON.stringify(st)).not.toMatch(/screeningNote|final rank|Screening v7b/)
    const op = (await s.state(admin, 'stage1')) as { entries: { id: string }[] }
    expect(op.entries.map((e) => e.id)).toEqual(entries.map((e) => e.id))
  })
  it('a new entry does not reshuffle the others (order depends only on judge and entry id)', () => {
    const base = orderForJudge(entries, 'j1', 'shuffle').map((e) => e.id).filter((i) => i !== 'e05')
    const without = orderForJudge(entries.filter((e) => e.id !== 'e05'), 'j1', 'shuffle').map((e) => e.id)
    expect(without).toEqual(base)
  })
})
