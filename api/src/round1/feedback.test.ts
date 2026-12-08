import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { Round1Service } from './service'
import { memoryR1Store } from './store'
import { defaultConfig } from '../../../web/src/round1/domain/defaults'

const S1 = 'stage1'
const SECRET = 'test-secret-test-secret-test-secret'
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })
const entries = Array.from({ length: 6 }, (_, i) => ({
  id: `e${i + 1}`, teamName: `Team ${i + 1}`, appName: `App ${i + 1}`, university: `Uni ${i + 1}`, category: 'education',
  appUrl: 'https://app.example/x', deckUrl: 'https://deck.example/x.pdf', videoUrl: 'https://video.example/x',
}))
const judges = Array.from({ length: 6 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: 'Dr', affiliation: `Org ${i + 1}` }))
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const asJudge = (id: string) => ({ role: 'judge' as const, sub: id, exp: 9e9 })

async function setup() {
  const store = memoryR1Store()
  await store.putAdminPinHash(hashPin('99999999'))
  let t = Date.parse('2026-12-07T02:00:00Z')
  const service = new Round1Service(store, SECRET, () => new Date((t += 1000)))
  await service.importRoster(admin, { entries, judges })
  const plan = await service.autoAssign(admin, S1, { k: 2 })
  const [j1, j2] = plan.assignments.e1
  return { store, service, j1, j2 }
}

const setCfg = async (service: Round1Service, patch: (c: ReturnType<typeof defaultConfig>) => void) => {
  const c = (await service.getConfig()).config
  patch(c)
  await service.putConfig(admin, { config: c })
}

describe('team feedback on the sheet', () => {
  it('is saved with the sheet, private to its judge, shown to the operator and in the CSV, and never changes a score', async () => {
    const { service, j1, j2 } = await setup()
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(3), note: '', feedback: 'Clear demo, weak onboarding', status: 'submitted', version: 1 })
    await service.saveScore(asJudge(j2), S1, 'e1', { sheet: lv(3), note: '', status: 'submitted', version: 1 })
    const mine = (await service.state(asJudge(j1), S1)) as { sheets: { feedback: string }[] }
    expect(mine.sheets[0].feedback).toBe('Clear demo, weak onboarding')
    const other = (await service.state(asJudge(j2), S1)) as { sheets: { feedback?: string }[] }
    expect(JSON.stringify(other)).not.toContain('Clear demo')
    const all = (await service.state(admin, S1)) as { sheets: { judgeId: string; feedback?: string }[] }
    expect(all.sheets.find((s) => s.judgeId === j1)?.feedback).toBe('Clear demo, weak onboarding')
    const csv = await service.exportCsv(admin, S1)
    expect(csv.body.split('\r\n')[0]).toMatch(/Judge feedback$/)
    expect(csv.body).toContain(`${j1 === 'j1' ? 'Judge 1' : `Judge ${j1.slice(1)}`}: Clear demo, weak onboarding`)
    // same scores without feedback give the same result
    const before = JSON.stringify((await service.results(admin, S1)).ranked)
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(3), note: '', feedback: '', status: 'submitted', version: 2 })
    expect(JSON.stringify((await service.results(admin, S1)).ranked)).toBe(before)
  })

  it('keeps old text when an older client omits it, enforces max length and required, and can be switched off', async () => {
    const { service, j1 } = await setup()
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', feedback: 'keep me', status: 'draft', version: 1 })
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', status: 'draft', version: 2 })
    expect(((await service.state(asJudge(j1), S1)) as { sheets: { feedback: string }[] }).sheets[0].feedback).toBe('keep me')
    await expect(service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', feedback: 'x'.repeat(1001), status: 'draft', version: 3 })).rejects.toMatchObject({ code: 'bad_score' })
    await setCfg(service, (c) => { c.teamFeedback.required = true })
    await expect(service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', feedback: '  ', status: 'submitted', version: 3 })).rejects.toMatchObject({ code: 'feedback_required' })
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', feedback: 'ok', status: 'submitted', version: 3 })
    await setCfg(service, (c) => { c.teamFeedback.enabled = false })
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(2), note: '', feedback: 'ignored', status: 'submitted', version: 4 })
    expect(((await service.state(asJudge(j1), S1)) as { sheets: { feedback: string }[] }).sheets[0].feedback).toBe('ok')
    expect((await service.exportCsv(admin, S1)).body.split('\r\n')[0]).not.toMatch(/Judge feedback/)
  })

  it('rejects a bad teamFeedback config and an old stored config without the new parts still works', async () => {
    const { service, store, j1 } = await setup()
    const bad = (await service.getConfig()).config
    bad.teamFeedback.maxLen = 0
    await expect(service.putConfig(admin, { config: bad })).rejects.toMatchObject({ code: 'bad_config' })
    // a config saved before this feature: no sections, no new texts, no new CSV header
    const old = JSON.parse(JSON.stringify(defaultConfig())) as Record<string, unknown>
    delete old.teamFeedback
    delete old.appFeedback
    const texts = old.texts as Record<string, string>
    delete texts.appFeedbackSend
    delete (old.csv as { headers: Record<string, string> }).headers.teamFeedback
    await store.putConfig({ version: 3, updatedAt: '', config: old as never })
    const cfg = (await service.getConfig()).config
    expect(cfg.teamFeedback.maxLen).toBe(1000)
    expect(cfg.appFeedback.categories.length).toBe(4)
    expect(cfg.texts.appFeedbackSend).toBe('Send')
    await service.saveScore(asJudge(j1), S1, 'e1', { sheet: lv(4), note: '', status: 'submitted', version: 1 })
    expect((await service.exportCsv(admin, S1)).body).toContain('Judge feedback')
  })
})

describe('app feedback', () => {
  const body = (over: Record<string, unknown> = {}) => ({ id: 'aaaa-1111-bbbb', category: 'bug', text: 'The sync pill is stuck', screen: 'Team list', device: 'UA | viewport 390x844', ...over })

  it('is stored apart from sheets, idempotent, private to the judge, visible to the operator, in CSV and survives a score reset', async () => {
    const { service, j1, j2 } = await setup()
    const a = await service.sendFeedback(asJudge(j1), body())
    expect(await service.sendFeedback(asJudge(j1), body())).toEqual(a)
    await service.sendFeedback(asJudge(j2), body({ id: 'cccc-2222-dddd', category: 'suggestion', text: '=HYPERLINK("x")' }))
    expect((await service.listFeedback(asJudge(j1))).map((x) => x.judgeId)).toEqual([j1])
    expect(await service.listFeedback(admin)).toHaveLength(2)
    const csv = (await service.feedbackCsv(admin)).body
    expect(csv).toContain('Bug')
    expect(csv).toContain("'=HYPERLINK")
    await expect(service.feedbackCsv(asJudge(j1))).rejects.toMatchObject({ status: 403 })
    // no sheet was created, and a lock does not stop feedback
    expect(((await service.state(admin, S1)) as { sheets: unknown[] }).sheets).toHaveLength(0)
    await service.setLocked(admin, S1, true)
    await service.sendFeedback(asJudge(j1), body({ id: 'eeee-3333-ffff' }))
    await service.reset(admin, (await service.getConfig()).config.texts.resetLockedPhrase)
    expect(await service.listFeedback(admin)).toHaveLength(3)
  })

  it('validates category, text, length and the on/off switch', async () => {
    const { service, j1 } = await setup()
    await expect(service.sendFeedback(asJudge(j1), body({ category: 'nope' }))).rejects.toMatchObject({ code: 'bad_feedback' })
    await expect(service.sendFeedback(asJudge(j1), body({ text: '   ' }))).rejects.toMatchObject({ code: 'bad_feedback' })
    await expect(service.sendFeedback(asJudge(j1), body({ text: 'x'.repeat(2001) }))).rejects.toMatchObject({ code: 'bad_feedback' })
    await expect(service.sendFeedback(asJudge(j1), body({ id: 'short' }))).rejects.toMatchObject({ code: 'bad_feedback' })
    await expect(service.sendFeedback(admin, body())).rejects.toMatchObject({ status: 403 })
    await setCfg(service, (c) => { c.appFeedback.enabled = false })
    await expect(service.sendFeedback(asJudge(j1), body())).rejects.toMatchObject({ code: 'feedback_off' })
  })
})
