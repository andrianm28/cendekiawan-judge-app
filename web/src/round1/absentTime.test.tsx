// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfigContext } from './config'
import { defaultConfig, type Round1Config } from './domain/defaults'
import { Countdown } from './JudgeHome'
import { createMockApi } from './mockApi'
import { DEMO_ADMIN_PIN, demoPin } from './demo'

afterEach(() => { cleanup(); vi.useRealTimers() })
const wrap = (config: Round1Config, node: React.ReactNode) => <ConfigContext.Provider value={{ config, version: 1 }}>{node}</ConfigContext.Provider>

describe('countdown per judge', () => {
  it('shows the event deadline and the judge zone, and counts to the judge\'s own deadline', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z')) // the global deadline: closed for others, 16 h left for Josh
    const config = defaultConfig()
    config.judgeSettings = { josh: { timezone: 'America/Los_Angeles', deadlineAt: '2026-12-11T02:00:00Z' } }
    const josh = render(wrap(config, <Countdown judgeId="josh" />)).container
    expect(josh.querySelector('.r1-cd')?.textContent).toBe('00d16h00m00s')
    expect(josh.textContent).toContain('Fri 11 Dec 2026, 10:00 MYT (Thu 10 Dec, 18:00 PST)')
    cleanup()
    const other = render(wrap(config, <Countdown judgeId="j2" />)).container
    expect(other.textContent).toContain('Judging closed')
    expect(other.textContent).toContain('Thu 10 Dec 18:00 MYT')
    expect(other.textContent).not.toContain('PST')
  })
  it('a zone without an own deadline shows the global deadline in that zone', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'))
    const config = defaultConfig()
    config.judgeSettings = { josh: { timezone: 'America/Los_Angeles', deadlineAt: '' } }
    expect(render(wrap(config, <Countdown judgeId="josh" />)).container.textContent).toContain('Thu 10 Dec 2026, 18:00 MYT (Thu 10 Dec, 02:00 PST)')
  })
})

describe('mock api mirrors the absent-judge view', () => {
  it('an absent judge opens every entry but cannot save', async () => {
    const base = createMockApi()
    const admin = base.withToken((await base.login(DEMO_ADMIN_PIN)).token)
    const lj = await base.login(demoPin(0))
    const judge = base.withToken(lj.token)
    const stage = (await judge.judgeState('stage1')).stageId
    const before = (await judge.judgeState(stage)).entries.length
    await admin.setAbsent(lj.judge!.id, true)
    const st = await judge.judgeState(stage)
    expect(st.absent).toBe(true)
    expect(st.entries.length).toBeGreaterThan(before)
    await expect(judge.saveScore(stage, st.entries[0].id, { sheet: {}, note: '', status: 'draft', version: 1 })).rejects.toMatchObject({ status: expect.any(Number) })
  })
})
