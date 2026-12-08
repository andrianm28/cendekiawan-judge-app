import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { Round1Service } from './service'
import { memoryR1Store } from './store'

const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const judge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })

describe('what a judge can read (feeds the status dashboard)', () => {
  it('state holds only the judge\'s own entries and sheets, no other judge, score or total', async () => {
    const r1 = memoryR1Store()
    await r1.putAdminPinHash(hashPin('99999999'))
    const s = new Round1Service(r1, 'test-secret-test-secret-test-secret')
    const entries = ['a', 'b', 'c'].map((id) => ({ id, teamName: id, appName: id, university: `U${id}`, category: 'health', appUrl: '', deckUrl: 'https://x.example/d', videoUrl: 'https://x.example/v' }))
    const judges = ['j1', 'j2'].map((id) => ({ id, name: id, title: '', affiliation: `Org${id}` }))
    await s.importRoster(admin, { entries, judges })
    await s.setAssignment(admin, 'stage1', 'a', { judgeIds: ['j1', 'j2'] })
    await s.setAssignment(admin, 'stage1', 'b', { judgeIds: ['j2'] })
    await s.setAssignment(admin, 'stage1', 'c', { judgeIds: ['j1'] })
    await s.saveScore(judge('j1'), 'stage1', 'a', { sheet: lv(1), note: 'mine', status: 'submitted', version: 1 })
    await s.saveScore(judge('j2'), 'stage1', 'a', { sheet: lv(4), note: 'secret-of-j2', status: 'submitted', version: 1 })
    await s.saveScore(judge('j2'), 'stage1', 'b', { sheet: lv(4), note: 'secret-of-j2', status: 'submitted', version: 1 })

    const st = await s.state(judge('j1'), 'stage1')
    const text = JSON.stringify(st)
    expect(text).not.toContain('secret-of-j2')
    expect(text).not.toContain('"j2"')
    expect(text).not.toMatch(/sumScaled|avgScaled|judgesDone|assignments|ranked/)
    const keys = Object.keys(st as object)
    expect(keys).not.toEqual(expect.arrayContaining(['sheets', 'judges']))
    const view = st as unknown as { entries: { id: string }[]; sheets: { entryId: string; judgeId?: string }[] }
    expect(view.entries.map((e) => e.id).sort()).toEqual(['a', 'c'])
    expect(view.sheets.map((x) => x.entryId)).toEqual(['a'])
  })
})
