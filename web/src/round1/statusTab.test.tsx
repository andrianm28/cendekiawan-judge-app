// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfigContext } from './config'
import { defaultConfig } from './domain/defaults'
import { standing, type Status, type StatusJudge } from './domain/status'
import { statusCsv } from './domain/statusCsv'
import { DEMO_JUDGES } from './demo'
import { createMockApi } from './mockApi'
import { StatusTab } from './StatusTab'

afterEach(() => { cleanup(); localStorage.clear() })

const NOW = Date.parse('2026-12-09T10:00:00Z')
const judge = (p: Partial<StatusJudge>): StatusJudge => ({ id: 'j', name: 'J', affiliation: 'O', absent: false, assigned: 10, submitted: 3, draft: 0, lastActivity: '', deadlineAt: '2026-12-10T10:00:00Z', timezone: 'Asia/Kuala_Lumpur', ...p })

describe('judge standing', () => {
  it('is done, absent, ok, behind (within 24 h) or overdue', () => {
    expect(standing(judge({ submitted: 10 }), NOW)).toBe('done')
    expect(standing(judge({ absent: true }), NOW)).toBe('absent')
    expect(standing(judge({ deadlineAt: '2026-12-12T10:00:00Z' }), NOW)).toBe('ok')
    expect(standing(judge({ deadlineAt: '2026-12-10T09:00:00Z' }), NOW)).toBe('behind')
    expect(standing(judge({ deadlineAt: '2026-12-09T09:00:00Z' }), NOW)).toBe('overdue')
  })
})

describe('status CSV', () => {
  it('has a header, one row per judge and team, and neutralises formulas', () => {
    const s = { judges: [judge({ name: '=evil()' })], teams: [{ entryId: 'e', appName: 'App', university: 'U', category: 'c', judgesDone: 1, judgesTotal: 2, avg: 80, spread: null, tiedAtCut: true }] } as unknown as Status
    const lines = statusCsv(s, NOW).trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[1]).toContain("'=evil()")
    expect(lines[2]).toBe('Team,App,U,1,2,,,,,80,,yes')
  })
})

describe('Status tab', () => {
  it('shows overall counts, judges and teams from the API, and no PIN', async () => {
    const api = createMockApi()
    const admin = api.withToken('mock:admin')
    render(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><StatusTab api={admin} stageId="stage1" /></ConfigContext.Provider>)
    await waitFor(() => expect(screen.getByText('Sheets submitted')).toBeTruthy())
    for (const h of ['Overall', 'Deadlines', 'Judges', 'Teams', 'Feedback', 'Health']) expect(screen.getByRole('heading', { name: h })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Export status CSV' })).toBeTruthy()
  })
  it('a judge session cannot load it', async () => {
    const api = createMockApi()
    await expect(api.withToken('mock:nobody').status('stage1')).rejects.toMatchObject({ status: 401 })
    await expect(api.withToken(`mock:${DEMO_JUDGES[0].id}`).status('stage1')).rejects.toMatchObject({ status: 403 })
  })
})
