// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Round1Api } from './api'
import { defaultConfig } from './domain/defaults'
import { useDeadlineLocked } from './JudgeScreens'
import { queue, waiting } from './logic'
import { SheetStore, syncJudge, type KV } from './sync'
import { ApiError, type JudgeState } from './types'

afterEach(() => { cleanup(); vi.useRealTimers() })

const R = defaultConfig().rubric
const full = Object.fromEntries(R.criteria.map((c) => [c.key, 3]))
const mem = (): KV => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } }
const state = (locked: boolean) => ({ epoch: 'e', locked, absent: false, sheets: [], entries: [] }) as unknown as JudgeState
const fakeApi = (locked: () => boolean, save: () => Promise<unknown>) =>
  ({ judgeState: async () => state(locked()), saveScore: save }) as unknown as Round1Api
const refuse = async () => { throw new ApiError(423, 'locked', 'locked') }

describe('a submit the server refuses after the deadline', () => {
  const entries = [{ id: 'e1', teamName: 'T', appName: 'A', university: 'U', category: 'health' }] as never

  it('is never shown as submitted, stays unsynced, and is not retried', async () => {
    const store = new SheetStore(mem(), 'j1', 's1')
    store.edit('e1', { sheet: full as never, status: 'submitted' })
    let calls = 0
    const api = fakeApi(() => false, async () => { calls++; return refuse() })
    const r = await syncJudge(api, store, 's1')
    expect(r.locked).toBe(true)
    const sheet = r.sheets.e1
    expect(sheet).toMatchObject({ synced: false, refused: true })
    expect(queue(R, entries, r.sheets)[0].status).not.toBe('submitted')
    expect(waiting(r.sheets)).toEqual([]) // no endless "Saving…"
    await syncJudge(api, store, 's1')
    expect(calls).toBe(1)
  })

  it('a new edit or submit clears the flag so it can upload again', async () => {
    const store = new SheetStore(mem(), 'j1', 's1')
    store.edit('e1', { sheet: full as never, status: 'submitted' })
    await syncJudge(fakeApi(() => false, refuse), store, 's1')
    const ok = vi.fn(async () => ({}))
    store.edit('e1', { status: 'submitted' })
    const r = await syncJudge(fakeApi(() => false, ok), store, 's1')
    expect(ok).toHaveBeenCalledTimes(1)
    expect(r.sheets.e1).toMatchObject({ synced: true })
    expect(r.sheets.e1.refused).toBeUndefined()
  })
})

describe('deadline lock banner', () => {
  it('flips on the tick without any other re-render', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const c = { ...defaultConfig(), lockAtDeadline: true, judgeDeadlineAt: '2030-01-01T00:00:02Z' }
    const { result } = renderHook(() => useDeadlineLocked(c, 'j1'))
    expect(result.current).toBe(false)
    act(() => { vi.advanceTimersByTime(2100) })
    expect(result.current).toBe(true)
  })
})
