import { describe, expect, it } from 'vitest'
import { hashPin } from '../auth'
import { Round1Service } from './service'
import { memoryR1Store } from './store'
import { DEFAULT_CONFIG, defaultConfig } from '../../../web/src/round1/domain/defaults'
import { validateConfig } from '../../../web/src/round1/domain/config'

const SECRET = 'test-secret-test-secret-test-secret'
const admin = { role: 'admin' as const, sub: 'admin', exp: 9e9 }
const lv = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })

async function setup(now: { t: number }) {
  const r1 = memoryR1Store()
  await r1.putAdminPinHash(hashPin('99999999'))
  const service = new Round1Service(r1, SECRET, () => new Date(now.t))
  const entries = ['a', 'b'].map((id) => ({ id, teamName: id, appName: id, university: `U${id}`, category: 'health', appUrl: '', deckUrl: 'https://x.example/d', videoUrl: 'https://x.example/v' }))
  await service.importRoster(admin, { entries, judges: [{ id: 'j1', name: 'J', title: '', affiliation: 'Org' }] })
  await service.autoAssign(admin, 'stage1', {})
  return service
}
const score = (s: Round1Service, version: number) =>
  s.saveScore({ role: 'judge', sub: 'j1', exp: 9e9 }, 'stage1', 'a', { sheet: lv(3), note: '', status: 'submitted', version })

describe('judge scoring deadline', () => {
  it('defaults to Wed 10 Dec 2026 18:00 MYT, lock off', () => {
    expect(DEFAULT_CONFIG.judgeDeadlineAt).toBe('2026-12-10T10:00:00Z')
    expect(DEFAULT_CONFIG.lockAtDeadline).toBe(false)
  })
  it('validates the date and the flag; an older config without them gets the defaults', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    const bad = validateConfig({ ...c, judgeDeadlineAt: 'soon', lockAtDeadline: 'yes' }).errors.map((e) => e.path)
    expect(bad).toEqual(expect.arrayContaining(['judgeDeadlineAt', 'lockAtDeadline']))
    const { judgeDeadlineAt: _a, lockAtDeadline: _b, ...old } = c
    expect(validateConfig(old).config).toMatchObject({ judgeDeadlineAt: '2026-12-10T10:00:00Z', lockAtDeadline: false })
  })
  it('after the deadline scores are still accepted while lockAtDeadline is off', async () => {
    const now = { t: Date.parse('2026-12-10T11:00:00Z') }
    const s = await setup(now)
    await expect(score(s, 1)).resolves.toMatchObject({ status: 'submitted' })
  })
  it('refuses scores after the deadline once lockAtDeadline is on, and the admin can extend it', async () => {
    const now = { t: Date.parse('2026-12-10T09:59:00Z') }
    const s = await setup(now)
    const cfg = (await s.getConfig()).config
    await s.putConfig(admin, { config: { ...cfg, lockAtDeadline: true } })
    await expect(score(s, 1)).resolves.toBeTruthy()
    now.t = Date.parse('2026-12-10T10:00:00Z')
    await expect(score(s, 2)).rejects.toMatchObject({ status: 423, code: 'locked' })
    await s.putConfig(admin, { config: { ...cfg, lockAtDeadline: true, judgeDeadlineAt: '2026-12-11T10:00:00Z' } })
    await expect(score(s, 2)).resolves.toBeTruthy()
  })
})
