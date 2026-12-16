// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockApi, type MockFinaleApi } from './mockApi'
import FinaleApp from './FinaleApp'
import { criteriaOf } from './domain/score'
import { defaultFinaleConfig } from './domain/config'
import { LocalStore, syncJudge, waiting } from './sync'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

const pinIn = async (pin: string) => {
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: d }))
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
}
const open = async (api: MockFinaleApi, pin: string) => {
  render(<FinaleApp api={api} />)
  await pinIn(pin)
  await screen.findByText(/of 10 submitted|PROVISIONAL|FINAL/)
}
const team = (n: number) => screen.getAllByRole('button', { name: new RegExp(`^${n}Finalist ${n}(?!\\d)`) })[0]
const scoreAll = (n: number, level = 3) => {
  for (const g of screen.getAllByRole('radiogroup')) fireEvent.click(within(g).getByRole('radio', { name: new RegExp(`^${level}`) }))
  expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(n)
}

describe('judge screens', () => {
  it('a general judge sees the 10 finalists in presentation order and scores all 8 criteria', async () => {
    const api = createMockApi()
    await open(api, '111111')
    const teams = screen.getAllByRole('button', { name: /Finalist \d+/ })
    expect(teams.map((b) => b.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Finalist 1')]))
    expect(teams[0].textContent).toContain('Finalist 1')
    expect(teams[9].textContent).toContain('Finalist 10')
    fireEvent.click(teams[0])
    expect(screen.getAllByRole('radiogroup')).toHaveLength(8)
    expect(screen.queryByRole('tab', { name: 'Progress evidence' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Backup video used/ })).toBeTruthy()
    const submit = screen.getByRole('button', { name: /Score all 8 criteria \(0\/8\)/ })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
    scoreAll(8)
    fireEvent.click(screen.getByRole('checkbox', { name: /Backup video used/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByText('✓ Submitted')).toBeTruthy())
    await waitFor(() => expect(screen.getByText('All synced')).toBeTruthy())
    const stored = (await api.withToken('judge:g1').state()).sheets[0]
    expect(stored).toMatchObject({ teamId: 'f1', status: 'submitted', backupVideo: true })
    expect(Object.keys(stored.sheet)).toHaveLength(8)
  })
  it('shows the Round 1 card (image and one line) on the team page, and hides it when empty', async () => {
    const d = defaultFinaleConfig()
    const config = { ...d, finalists: d.finalists.map((f, i) => (i === 0 ? { ...f, round1Card: { image: 'https://example.org/r1/f1.png', line: 'The answer was slow and the main step was a mock-up.' } } : i === 1 ? { ...f, round1Card: { image: '', line: '' } } : f)) }
    const api = createMockApi({ config })
    await open(api, '111111')
    fireEvent.click(team(1))
    const card = screen.getByRole('region', { name: 'Round 1' })
    expect(within(card).getByRole('img').getAttribute('src')).toBe('https://example.org/r1/f1.png')
    expect(within(card).getByText('The answer was slow and the main step was a mock-up.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    fireEvent.click(team(2))
    expect(screen.queryByRole('region', { name: 'Round 1' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    fireEvent.click(team(3))
    expect(screen.queryByRole('region', { name: 'Round 1' })).toBeNull()
  })

  it('a technical judge sees only their 5 criteria and a Progress evidence tab, with their own record', async () => {
    const api = createMockApi()
    await open(api, '444444')
    expect(screen.getByText('Technical judge')).toBeTruthy()
    fireEvent.click(team(1))
    expect(screen.getAllByRole('radiogroup')).toHaveLength(5)
    expect(screen.getByRole('radiogroup', { name: 'Technical depth on AWS' })).toBeTruthy()
    expect(screen.queryByRole('radiogroup', { name: 'Real problem' })).toBeNull()
    scoreAll(5, 4)
    fireEvent.click(screen.getByRole('tab', { name: 'Progress evidence' }))
    fireEvent.click(screen.getByRole('radio', { name: /^3/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Coached closely' }))
    fireEvent.change(screen.getByLabelText('Short comment'), { target: { value: 'Big jump' } })
    fireEvent.click(screen.getByRole('tab', { name: 'Score' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(async () => {
      const s = await api.withToken('technical:ariel').state()
      expect(s.sheets[0]).toMatchObject({ status: 'submitted' })
      expect(s.evidence?.[0]).toMatchObject({ teamId: 'f1', rating: 3, coachedClosely: true, comment: 'Big jump' })
    })
  })

  it('a general judge sees neutral evidence facts: no rating, comment or coached flag', async () => {
    const api = createMockApi()
    const tech = api.withToken('technical:ariel')
    await tech.saveEvidence('f1', { baseline: { specDone: 1, specTotal: 10, mustDone: 0, mustTotal: 5, promptRatings: [1, 1, 1, 1, 1], guardrails: false, uses: ['a', '', ''] },
      final: { specDone: 9, specTotal: 10, mustDone: 5, mustTotal: 5, promptRatings: [4, 4, 4, 4, 4], guardrails: true, uses: ['x', '', ''] }, rating: 4, comment: 'Private comment', coachedClosely: true, version: 1 })
    await open(api, '111111')
    fireEvent.click(team(1))
    const facts = await screen.findByText('Progress facts')
    expect(facts).toBeTruthy()
    expect(document.body.textContent).toContain('9 / 10')
    expect(document.body.textContent).not.toMatch(/Private comment|Coached closely/)
  })

  it('shows Not submitted when the server refuses a locked sheet, and keeps the scores', async () => {
    const api = createMockApi()
    await open(api, '111111')
    fireEvent.click(team(2))
    scoreAll(8)
    await api.withToken('admin:admin').setLocked(true, true) // the operator locks before this judge submits
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getAllByText(/Not submitted/).length).toBeGreaterThan(0), { timeout: 3000 })
    expect(screen.queryByText('✓ Submitted')).toBeNull()
    expect((await api.withToken('judge:g1').state()).sheets).toHaveLength(0)
  })
})

describe('offline then sync', () => {
  it('keeps every tap on the device while offline and uploads it when the network returns', async () => {
    const api = createMockApi()
    const judge = api.withToken('judge:g1')
    const store = new LocalStore(localStorage, 'g1')
    const cfg = defaultFinaleConfig()
    const first = await syncJudge(judge, store)
    expect(first.online).toBe(true)
    api.offline = true
    const all = Object.fromEntries(criteriaOf(cfg, 'general').map((x) => [x.key, 4 as const]))
    store.editSheet('f1', { sheet: all })
    store.editSheet('f1', { status: 'submitted' })
    store.editSheet('f2', { sheet: { d1: 2 } })
    const off = await syncJudge(judge, store)
    expect(off.online).toBe(false)
    expect(off.waiting).toBe(2)
    expect(off.saved.sheets.f1.status).toBe('submitted') // still on the device
    api.offline = false
    const on = await syncJudge(judge, store)
    expect(on.online).toBe(true)
    expect(on.waiting).toBe(0)
    expect(on.refused).toBe(0)
    const server = (await judge.state()).sheets
    expect(server.map((s) => s.teamId).sort()).toEqual(['f1', 'f2'])
    expect(server.find((s) => s.teamId === 'f1')).toMatchObject({ status: 'submitted' })
    expect(waiting(store.load().sheets)).toEqual([])
  })

  it('a sheet refused by a locked Finale stays on the device as refused and is not retried', async () => {
    const api = createMockApi()
    const judge = api.withToken('judge:g1')
    const store = new LocalStore(localStorage, 'g1')
    const all = Object.fromEntries(criteriaOf(defaultFinaleConfig(), 'general').map((x) => [x.key, 3 as const]))
    store.editSheet('f1', { sheet: all, status: 'submitted' })
    await api.withToken('admin:admin').setLocked(true, true)
    const r = await syncJudge(judge, store)
    expect(r.locked).toBe(true)
    expect(r.refused).toBe(1)
    expect(r.waiting).toBe(0)
    expect(r.saved.sheets.f1).toMatchObject({ refused: true, synced: false })
    expect((await judge.state()).sheets).toHaveLength(0)
    // a new edit clears the flag, so it can go again once the operator unlocks
    await api.withToken('admin:admin').setLocked(false)
    store.editSheet('f1', { note: 'again' })
    const again = await syncJudge(judge, store)
    expect(again.refused).toBe(0)
    expect((await judge.state()).sheets).toHaveLength(1)
  })

  it('an operator correction replaces unsynced edits and the judge is told', async () => {
    const api = createMockApi()
    const judge = api.withToken('judge:g1')
    const store = new LocalStore(localStorage, 'g1')
    const all = Object.fromEntries(criteriaOf(defaultFinaleConfig(), 'general').map((x) => [x.key, 3 as const]))
    store.editSheet('f1', { sheet: all, status: 'submitted' })
    await syncJudge(judge, store) // version 2 on the server
    await api.withToken('admin:admin').correctScore('g1', 'f1', { sheet: { ...all, live_demo: 2 }, note: '', backupVideo: true, reason: 'cap' })
    api.offline = false
    store.editSheet('f1', { note: 'late edit' }) // local version 3, unsynced, server version 3 too
    const r = await syncJudge(judge, store)
    expect(r.replaced).toContain('f1')
    expect(r.saved.sheets.f1.sheet.live_demo).toBe(2)
  })
})

describe('operator board', () => {
  it('shows the provisional label, both judge groups side by side, and exports', async () => {
    const api = createMockApi()
    const g = api.withToken('judge:g1'), t = api.withToken('technical:ariel')
    const cfg = defaultFinaleConfig()
    await g.saveScore('f1', { sheet: Object.fromEntries(criteriaOf(cfg, 'general').map((x) => [x.key, 4 as const])), note: 'n1', backupVideo: false, status: 'submitted', version: 1 })
    await t.saveScore('f1', { sheet: Object.fromEntries(criteriaOf(cfg, 'technical').map((x) => [x.key, 2 as const])), note: '', backupVideo: true, status: 'submitted', version: 1 })
    render(<FinaleApp api={api} />)
    await pinIn('99999999')
    await screen.findByText(/PROVISIONAL: 2 of 50 sheets submitted/)
    const row = screen.getByText('Finalist 1').closest('tr')!
    expect(row.textContent).toContain('4.00')
    expect(screen.getByText('General judges')).toBeTruthy()
    expect(screen.getByText('Technical judges')).toBeTruthy()
    expect(row.textContent).toMatch(/2\.00/)
    expect(row.textContent).toMatch(/Backup video ×1/)
    fireEvent.click(screen.getByRole('tab', { name: 'Criteria' }))
    expect(screen.getByText('Technical depth on AWS')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Evidence' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Export & lock' }))
    expect(screen.getByRole('button', { name: 'Leaderboard CSV' })).toBeTruthy()
  })
  it('shows the AI-judge setting only when the roster has an AI judge', async () => {
    const api = createMockApi()
    render(<FinaleApp api={api} />)
    await pinIn('99999999')
    await screen.findByText(/PROVISIONAL/)
    expect(document.body.textContent).not.toContain('AI judge:')
    cleanup(); localStorage.clear(); sessionStorage.clear()
    const ai = createMockApi()
    const real = ai.withToken
    ai.withToken = (t: string) => {
      const a = real(t)
      const st = a.adminState
      a.adminState = async () => { const x = await st(); return { ...x, judges: [...x.judges, { id: 'kiro', name: 'Kiro', title: '', affiliation: '', group: 'technical', ai: true }] } }
      return a
    }
    render(<FinaleApp api={ai} />)
    await pinIn('99999999')
    await screen.findByText(/PROVISIONAL/)
    expect(document.body.textContent).toContain('AI judge: counts equally')
  })
})
