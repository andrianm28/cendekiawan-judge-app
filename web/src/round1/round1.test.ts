import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from './domain/defaults'
import type { R1Sheet } from './domain/types'
import { createMockApi, SEED_ENTRIES } from './mockApi'
import { computeResults } from './domain/results'
import { planAssignments } from './domain/assignment'
import { applyEdit, mergeServer, progress, queue, type LocalSheet } from './logic'
import { SheetStore, syncJudge, type KV } from './sync'
import { ApiError, type SheetRecord } from './types'
import type { Round1Api } from './api'

const R = DEFAULT_CONFIG.rubric
const S1 = DEFAULT_CONFIG.stages[0].id
const full = (l: 1 | 2 | 3 | 4): R1Sheet => Object.fromEntries(R.criteria.map((c) => [c.key, l])) as R1Sheet
const mem = (): KV => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } }
const rec = (entryId: string, version: number, status: 'draft' | 'submitted' = 'draft'): SheetRecord => ({ stageId: S1, entryId, judgeId: 'j1', sheet: full(3), note: '', status, version, updatedAt: '' })
const local = (version: number, synced: boolean): LocalSheet => ({ sheet: full(2), note: 'x', status: 'draft', version, synced })

describe('queue and progress', () => {
  const sheets = { e01: { ...local(2, true), status: 'submitted' as const, sheet: full(4) }, e02: local(1, false), e06: { ...local(1, true), sheet: {}, note: '' } }
  it('derives status per entry and filters by category', () => {
    const q = queue(R, SEED_ENTRIES, sheets)
    expect(q.find((i) => i.entry.id === 'e01')).toMatchObject({ status: 'submitted', final: 100 })
    expect(q.find((i) => i.entry.id === 'e02')).toMatchObject({ status: 'draft', scored: 8 })
    expect(q.find((i) => i.entry.id === 'e06')!.status).toBe('todo')
    expect(queue(R, SEED_ENTRIES, sheets, 'health').every((i) => i.entry.category === 'health')).toBe(true)
  })
  it('counts submitted', () => {
    expect(progress(queue(R, SEED_ENTRIES, sheets))).toEqual({ submitted: 1, total: 30, percent: 3 })
    expect(progress([])).toEqual({ submitted: 0, total: 0, percent: 0 })
  })
  it('editing a submitted sheet makes it a draft with a higher version', () => {
    const next = applyEdit({ ...local(3, true), status: 'submitted' }, { note: 'y' })
    expect(next).toMatchObject({ status: 'draft', version: 4, synced: false, note: 'y' })
  })
})

describe('mergeServer', () => {
  it('adopts a sheet the device does not have', () => {
    expect(mergeServer({}, [rec('e01', 2)], false).sheets.e01).toMatchObject({ version: 2, synced: true })
  })
  it('keeps unsynced local edits that are newer than the server', () => {
    const r = mergeServer({ e01: local(3, false) }, [rec('e01', 2)], false)
    expect(r.sheets.e01.note).toBe('x')
    expect(r.replaced).toEqual([])
  })
  it('server wins on an equal or newer version (operator correction) and reports it', () => {
    const r = mergeServer({ e01: local(2, false) }, [rec('e01', 2)], false)
    expect(r.sheets.e01).toMatchObject({ synced: true, note: '' })
    expect(r.replaced).toEqual(['e01'])
  })
  it('takes a newer server version over a synced local copy', () => {
    expect(mergeServer({ e01: local(1, true) }, [rec('e01', 5)], false).sheets.e01.version).toBe(5)
  })
  it('a locked round always takes the server copy', () => {
    expect(mergeServer({ e01: local(9, false) }, [rec('e01', 2)], true).sheets.e01).toMatchObject({ version: 2, synced: true })
  })
})

describe('assignment (shared domain)', () => {
  it('is balanced within 1 and conflict-free', () => {
    const api = createMockApi()
    return api.login('99999999').then(async (a) => {
      const admin = api.withToken(a.token)
      const st = await admin.adminState(S1)
      const load = st.judges.map((j) => Object.values(st.assignments).filter((x) => x.includes(j.id)).length)
      expect(Math.max(...load) - Math.min(...load)).toBeLessThanOrEqual(1)
      for (const e of st.entries) {
        expect(st.assignments[e.id]).toHaveLength(5)
        for (const id of st.assignments[e.id]) expect(st.judges.find((j) => j.id === id)!.affiliation).not.toBe(e.university)
      }
    })
  })
  it('reports instead of silently breaking the conflict rule', () => {
    const judges = [{ id: 'a', name: 'A', title: '', affiliation: 'U' }]
    const r = planAssignments({ rule: DEFAULT_CONFIG.conflictRule, entries: [{ ...SEED_ENTRIES[0], university: 'U' }], judges, k: 1 })
    expect(r.problems.length).toBeGreaterThan(0)
    expect(r.assignments[SEED_ENTRIES[0].id]).toEqual([])
  })
})

describe('mock API behaves like the contract', () => {
  let judge: Round1Api, admin: Round1Api
  beforeEach(async () => {
    const base = createMockApi()
    judge = base.withToken((await base.login('111111')).token)
    admin = base.withToken((await base.login('99999999')).token)
  })
  it('rejects a wrong PIN and shows a judge only assigned entries', async () => {
    await expect(createMockApi().login('000000')).rejects.toMatchObject({ status: 401 })
    const st = await judge.judgeState(S1)
    const all = await admin.adminState(S1)
    expect(st.entries.map((e) => e.id).sort()).toEqual(all.entries.filter((e) => all.assignments[e.id].includes('j1')).map((e) => e.id).sort())
    const other = all.entries.find((e) => !all.assignments[e.id].includes('j1'))!
    await expect(judge.saveScore(S1, other.id, { sheet: full(3), note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ status: 403 })
  })
  it('applies the version rule and returns current on 409', async () => {
    const id = (await judge.judgeState(S1)).entries[0].id
    await judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'draft', version: 2 })
    const err = await judge.saveScore(S1, id, { sheet: full(1), note: '', status: 'draft', version: 2 }).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({ status: 409, current: { version: 2 } })
  })
  it('refuses writes after lock', async () => {
    const id = (await judge.judgeState(S1)).entries[0].id
    await admin.setLocked(S1, true)
    await expect(judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ status: 423 })
  })
  it('refuses an import over submitted sheets unless forced, and tells has_sheet / conflict apart', async () => {
    const st = await judge.judgeState(S1)
    const id = st.entries[0].id
    await judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'submitted', version: 1 })
    const data = { entries: SEED_ENTRIES, judges: (await admin.adminState(S1)).judges }
    await expect(admin.importData(data)).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    const asg = (await admin.adminState(S1)).assignments[id]
    await expect(admin.setAssignment(S1, id, asg.slice(1))).rejects.toMatchObject({ status: 409, code: 'has_sheet' })
    const forced = await admin.importData({ ...data, force: true })
    const conflicted = SEED_ENTRIES[0]
    const rigged = data.judges.map((j) => (j.id === 'j1' ? { ...j, affiliation: conflicted.university } : j))
    await admin.importData({ entries: SEED_ENTRIES, judges: rigged })
    await expect(admin.setAssignment(S1, conflicted.id, ['j1'])).rejects.toMatchObject({ status: 409, code: 'conflict' })
    expect(forced.judges[0].pin).toMatch(/^\d{6}$/)
  })
  it('an absent judge gets 423 absent, not locked', async () => {
    const id = (await judge.judgeState(S1)).entries[0].id
    await judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'submitted', version: 1 })
    await admin.setAbsent('j1', true) // unsubmitted entries move away; the submitted one stays
    await expect(judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'submitted', version: 2 })).rejects.toMatchObject({ status: 423, code: 'absent' })
  })
  it('ranks only complete entries and cuts at Top N with tie flag', () => {
    const assignments: Record<string, string[]> = { e01: ['j1'], e02: ['j1'], e03: ['j1'], e04: ['j1', 'j2'] }
    const sheets: SheetRecord[] = []
    const put = (j: string, e: string, l: 1 | 2 | 3 | 4) => sheets.push({ ...rec(e, 1, 'submitted'), judgeId: j, sheet: full(l), updatedAt: '' })
    put('j1', 'e01', 4); put('j1', 'e02', 3); put('j1', 'e03', 3); put('j1', 'e04', 4)
    const r = computeResults(R, SEED_ENTRIES.slice(0, 4), assignments, sheets, 2)
    expect(r.ranked.map((x) => x.entryId)).toEqual(['e01', 'e02', 'e03'])
    expect(r.incomplete).toMatchObject([{ entryId: 'e04', judgesDone: 1, judgesTotal: 2, rank: null }])
    expect(r.cutLine.tiedAcrossCut.sort()).toEqual(['e02', 'e03'])
  })
})

describe('syncJudge (local first)', () => {
  it('saves on the device, then uploads and marks synced; offline keeps it waiting', async () => {
    const base = createMockApi()
    const api = base.withToken((await base.login('111111')).token)
    const id = (await api.judgeState(S1)).entries[0].id
    const store = new SheetStore(mem(), 'j1', S1)
    store.edit(id, { sheet: full(4) })
    expect(store.load().sheets[id].synced).toBe(false)

    const down = { ...api, judgeState: () => Promise.reject(new Error('offline')) } as unknown as Round1Api
    const off = await syncJudge(down, store, S1)
    expect(off).toMatchObject({ online: false, waiting: 1 })

    const ok = await syncJudge(api, store, S1)
    expect(ok).toMatchObject({ online: true, waiting: 0 })
    expect((await api.judgeState(S1)).sheets[0]).toMatchObject({ entryId: id, version: 1 })
  })
})

describe('mock API: configuration and stage 2', () => {
  it('validates the configuration and refuses scoring changes once sheets are submitted', async () => {
    const base = createMockApi()
    const admin = base.withToken((await base.login('99999999')).token)
    const cfg = (await admin.config()).config
    await expect(admin.saveConfig({ ...cfg, eventName: '' })).rejects.toMatchObject({ status: 400, code: 'bad_config' })
    const judge = base.withToken((await base.login('111111')).token)
    const id = (await judge.judgeState(S1)).entries[0].id
    await judge.saveScore(S1, id, { sheet: full(3), note: '', status: 'submitted', version: 1 })
    const points = structuredClone(cfg)
    points.rubric.criteria[0].points += 1
    await expect(admin.saveConfig(points)).rejects.toMatchObject({ status: 409, code: 'has_scores' })
    expect((await admin.saveConfig({ ...cfg, eventName: 'Renamed' })).version).toBe(1)
  })

  it('with an extra stage configured, opens stage 2 only after stage 1 is locked and a cut-line tie is resolved', async () => {
    const base = createMockApi()
    const admin = base.withToken((await base.login('99999999')).token)
    const cfg = (await admin.config()).config
    // Top 3 of 30 with ties: levels by entry index 4,4,3,3,3,... all entries submitted by their judges
    const small = structuredClone(cfg)
    small.stages = [{ ...cfg.stages[0], cutN: 3 }, { ...cfg.stages[0], id: 'stage2', name: 'Extra stage', cutN: 2, source: 'shortlist-of-previous' }]
    await admin.saveConfig(small)
    const st = await admin.adminState(S1)
    const level = (i: number) => (i === 0 ? 4 : i < 4 ? 3 : 2) as 1 | 2 | 3 | 4
    for (const j of st.judges) {
      const api = base.withToken((await base.login(`${Number(j.id.slice(1))}`.repeat(6))).token)
      for (const [i, e] of st.entries.entries()) if (st.assignments[e.id].includes(j.id)) await api.saveScore(S1, e.id, { sheet: full(level(i)), note: '', status: 'submitted', version: 1 })
    }
    await expect(admin.openStage('stage2')).rejects.toMatchObject({ code: 'previous_not_locked' })
    await admin.setLocked(S1, true)
    const r = await admin.results(S1)
    expect(r.cutLine).toMatchObject({ tiedAcrossCut: ['e02', 'e03', 'e04'], slots: 2 })
    await expect(admin.openStage('stage2')).rejects.toMatchObject({ code: 'tie_unresolved' })
    await expect(admin.resolveTie(S1, ['e02'])).rejects.toMatchObject({ code: 'bad_resolution' })
    await admin.resolveTie(S1, ['e03', 'e04'])
    expect(await admin.openStage('stage2')).toEqual({ stageId: 'stage2', shortlist: ['e01', 'e03', 'e04'] })
    expect((await admin.stages()).map((s) => s.open)).toEqual([true, true])
    expect((await admin.adminState('stage2')).entries.map((e) => e.id)).toEqual(['e01', 'e03', 'e04'])
    await expect(admin.setLocked(S1, false)).rejects.toMatchObject({ code: 'next_stage_open' })
  })
})

describe('default flow: 30 teams, one stage, Top 10', () => {
  it('seeds one stage that cuts 30 demo teams to 10 with 5 judges each, and shows no stage switcher data', async () => {
    expect(DEFAULT_CONFIG.stages).toEqual([{ id: 'stage1', name: 'Round 1', cutN: 10, kPerEntry: 5, source: 'all' }])
    const admin = createMockApi()
    const a = admin.withToken((await admin.login('99999999')).token)
    expect((await a.stages()).map((s) => s.cutN)).toEqual([10])
    const st = await a.adminState(S1)
    expect(st.entries).toHaveLength(30)
    expect(st.judges.length).toBeGreaterThanOrEqual(7)
  })
})
