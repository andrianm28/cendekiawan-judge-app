// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { liveBoard } from './domain/liveBoard'
import type { StatusTeam } from './domain/status'
import { ConfigContext } from './config'
import { defaultConfig } from './domain/defaults'
import { createMockApi } from './mockApi'
import { DEMO_JUDGES } from './demo'
import { LiveLeaderboard } from './LiveLeaderboard'

afterEach(cleanup)

const team = (id: string, sum: number, done: number, total = 5): StatusTeam => ({
  entryId: id, appName: id, university: 'U', category: 'c', judgesDone: done, judgesTotal: total,
  avg: done ? Math.round(sum / done) : null, sumScaled: sum, spread: null, tiedAtCut: false,
})

describe('liveBoard', () => {
  it('ranks by exact average of submitted sheets, flags ties and partial teams, puts 0-score teams last', () => {
    const b = liveBoard([team('z0', 0, 0), team('a', 100, 2), team('b', 50, 1), team('c', 90, 2), team('d', 200, 5)], 2)
    expect(b.rows.map((r) => [r.entryId, r.rank])).toEqual([['a', 1], ['b', 1], ['c', 3], ['d', 4]])
    expect(b.rows.filter((r) => r.tied).map((r) => r.entryId).sort()).toEqual(['a', 'b'])
    expect(b.rows.find((r) => r.entryId === 'd')?.partial).toBe(false)
    expect(b.rows.find((r) => r.entryId === 'c')?.partial).toBe(true)
    expect(b.noScores.map((t) => t.entryId)).toEqual(['z0'])
    expect(b.cutAfter).toBe(2)
  })
})

describe('LiveLeaderboard', () => {
  it('shows the Provisional label and refresh for the operator; a judge session is refused', async () => {
    const api = createMockApi()
    render(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><LiveLeaderboard api={api.withToken('mock:admin')} stageId="stage1" /></ConfigContext.Provider>)
    await waitFor(() => expect(screen.getByText(/Updated/)).toBeTruthy())
    expect(screen.getByText('Provisional')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
    await expect(api.withToken(`mock:${DEMO_JUDGES[0].id}`).status('stage1')).rejects.toMatchObject({ status: 403 })
  })
})
