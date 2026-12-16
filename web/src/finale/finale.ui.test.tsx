// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockApi, type MockFinaleApi } from './mockApi'
import FinaleApp from './FinaleApp'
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
  await screen.findByText(/of 10 (submitted|notes ready)|PROVISIONAL|FINAL/)
}
const team = (n: number) => screen.getAllByRole('button', { name: new RegExp(`^${n}Finalist ${n}(?!\\d)`) })[0]
const scoreAll = (n: number, level = 3) => {
  for (const g of screen.getAllByRole('radiogroup')) fireEvent.click(within(g).getByRole('radio', { name: new RegExp(`^${level}`) }))
  expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(n)
}
const full = (level: 1 | 2 | 3 | 4) => Object.fromEntries(defaultFinaleConfig().criteria.map((x) => [x.key, level]))
const lines: [string, string] = ['Day-1 note matches the demo.', 'Commit at lock shows the change.']

describe('judge screens', () => {
  it('a general judge sees the 10 finalists in order and scores all 8 criteria', async () => {
    const api = createMockApi()
    await open(api, '111111')
    const teams = screen.getAllByRole('button', { name: /Finalist \d+/ })
    expect(teams[0].textContent).toContain('Finalist 1')
    expect(teams[9].textContent).toContain('Finalist 10')
    fireEvent.click(teams[0])
    expect(screen.getAllByRole('radiogroup')).toHaveLength(8)
    expect(screen.getByRole('radiogroup', { name: 'B1 Size and proof of the improvement' })).toBeTruthy()
    expect(screen.queryByRole('tab', { name: /evidence/i })).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Backup video used/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: /Score all 8 criteria \(0\/8\)/ }) as HTMLButtonElement).disabled).toBe(true)
    scoreAll(8)
    fireEvent.click(screen.getByRole('checkbox', { name: /Backup video used/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    await waitFor(() => expect(screen.getByText('✓ Submitted')).toBeTruthy())
    await waitFor(() => expect(screen.getByText('All synced')).toBeTruthy())
    const stored = (await api.withToken('judge:g1').state()).sheets[0]
    expect(stored).toMatchObject({ teamId: 'f1', status: 'submitted', backupVideo: true })
    expect(Object.keys(stored.sheet)).toHaveLength(8)
  })

  it('shows the Round 1 card on the team page, and hides it when empty', async () => {
    const d = defaultFinaleConfig()
    const config = { ...d, finalists: d.finalists.map((f, i) => (i === 0 ? { ...f, round1Card: { image: 'https://example.org/r1/f1.png', line: 'The answer was slow.' } } : i === 1 ? { ...f, round1Card: { image: '', line: '' } } : f)) }
    const api = createMockApi({ config })
    await open(api, '111111')
    fireEvent.click(team(1))
    const card = screen.getByRole('region', { name: 'Round 1' })
    expect(within(card).getByRole('img').getAttribute('src')).toBe('https://example.org/r1/f1.png')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    fireEvent.click(team(2))
    expect(screen.queryByRole('region', { name: 'Round 1' })).toBeNull()
  })

  it('shows Round 1 materials as new-tab https links, hides empty or non-https ones, and shows nothing when none is left', async () => {
    const d = defaultFinaleConfig()
    const links = [{ deckUrl: 'https://example.org/deck', videoUrl: '', appUrl: 'https://example.org/app' }, {}, { deckUrl: 'http://example.org/deck', videoUrl: 'https://example.org/v' }]
    const config = { ...d, finalists: d.finalists.map((f, i) => ({ ...f, ...(links[i] ?? {}) })) }
    const api = createMockApi({ config })
    await open(api, '111111')
    fireEvent.click(team(1))
    const box = screen.getByRole('region', { name: 'Round 1 materials' })
    const a = within(box).getAllByRole('link')
    expect(a.map((x) => x.textContent)).toEqual(['Deck', 'App'])
    a.forEach((x) => { expect(x.getAttribute('target')).toBe('_blank'); expect(x.getAttribute('rel')).toContain('noopener') })
    expect(a[0].getAttribute('href')).toBe('https://example.org/deck')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    fireEvent.click(team(2))
    expect(screen.queryByRole('region', { name: 'Round 1 materials' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to the list' }))
    fireEvent.click(team(3))
    expect(within(screen.getByRole('region', { name: 'Round 1 materials' })).getAllByRole('link').map((x) => x.textContent)).toEqual(['Video'])
  })

  it('a validator has no score sheet: only a label and two lines, saved on the server', async () => {
    const api = createMockApi()
    await open(api, '555555')
    expect(screen.getByText('Validator')).toBeTruthy()
    fireEvent.click(team(1))
    expect(screen.queryByRole('radiogroup', { name: 'B1 Size and proof of the improvement' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Submit' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /^Partly verified/ }))
    fireEvent.change(screen.getByLabelText('Evidence line 1'), { target: { value: lines[0] } })
    fireEvent.change(screen.getByLabelText('Evidence line 2'), { target: { value: lines[1] } })
    await waitFor(async () => {
      const s = await api.withToken('validator:ariel').state()
      expect(s.sheets).toHaveLength(0)
      expect(s.notes?.[0]).toMatchObject({ teamId: 'f1', label: 'partly', lines })
    })
  })

  it('a general judge sees the validator label and two lines, and the cap next to B1 and B2 only', async () => {
    const api = createMockApi()
    await api.withToken('validator:ariel').saveNote('f1', { label: 'not_verified', lines, version: 1 })
    await open(api, '111111')
    fireEvent.click(team(1))
    expect(await screen.findByText('Not verified')).toBeTruthy()
    expect(screen.getByText(lines[0])).toBeTruthy()
    expect(screen.getAllByText(/Maximum level 2 for this criterion/)).toHaveLength(2)
  })

  it('shows Not submitted when the server refuses a locked sheet, and keeps the scores', async () => {
    const api = createMockApi()
    await open(api, '111111')
    fireEvent.click(team(2))
    scoreAll(8)
    await api.withToken('admin:admin').setLocked(true, true)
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
    expect((await syncJudge(judge, store)).online).toBe(true)
    api.offline = true
    store.editSheet('f1', { sheet: full(4) })
    store.editSheet('f1', { status: 'submitted' })
    store.editSheet('f2', { sheet: { a1: 2 } })
    const off = await syncJudge(judge, store)
    expect(off.online).toBe(false)
    expect(off.waiting).toBe(2)
    expect(off.saved.sheets.f1.status).toBe('submitted')
    api.offline = false
    const on = await syncJudge(judge, store)
    expect(on.online).toBe(true)
    expect(on.waiting).toBe(0)
    expect((await judge.state()).sheets.map((s) => s.teamId).sort()).toEqual(['f1', 'f2'])
    expect(waiting(store.load().sheets)).toEqual([])
  })

  it('a validator note written offline is uploaded later', async () => {
    const api = createMockApi()
    const v = api.withToken('validator:ariel')
    const store = new LocalStore(localStorage, 'ariel')
    await syncJudge(v, store)
    api.offline = true
    store.editNote('f3', { label: 'verified', lines })
    expect((await syncJudge(v, store)).waiting).toBe(1)
    api.offline = false
    expect((await syncJudge(v, store)).waiting).toBe(0)
    expect((await v.state()).notes?.[0]).toMatchObject({ teamId: 'f3', label: 'verified' })
  })

  it('a sheet refused by a locked Finale stays on the device as refused and is not retried', async () => {
    const api = createMockApi()
    const judge = api.withToken('judge:g1')
    const store = new LocalStore(localStorage, 'g1')
    store.editSheet('f1', { sheet: full(3), status: 'submitted' })
    await api.withToken('admin:admin').setLocked(true, true)
    const r = await syncJudge(judge, store)
    expect(r.locked).toBe(true)
    expect(r.refused).toBe(1)
    expect(r.saved.sheets.f1).toMatchObject({ refused: true, synced: false })
    expect((await judge.state()).sheets).toHaveLength(0)
    await api.withToken('admin:admin').setLocked(false)
    store.editSheet('f1', { note: 'again' })
    expect((await syncJudge(judge, store)).refused).toBe(0)
    expect((await judge.state()).sheets).toHaveLength(1)
  })

  it('an operator correction replaces unsynced edits and the judge is told', async () => {
    const api = createMockApi()
    const judge = api.withToken('judge:g1')
    const store = new LocalStore(localStorage, 'g1')
    store.editSheet('f1', { sheet: full(3), status: 'submitted' })
    await syncJudge(judge, store)
    await api.withToken('admin:admin').correctScore('g1', 'f1', { sheet: { ...full(3), a1: 2 }, note: '', backupVideo: true, reason: 'cap' })
    store.editSheet('f1', { note: 'late edit' })
    const r = await syncJudge(judge, store)
    expect(r.replaced).toContain('f1')
    expect(r.saved.sheets.f1.sheet.a1).toBe(2)
  })
})

describe('operator board', () => {
  it('shows PROVISIONAL with 40 expected sheets, the validator label and cap, missing notes, and exports', async () => {
    const api = createMockApi()
    await api.withToken('judge:g1').saveScore('f1', { sheet: full(4), note: 'n1', backupVideo: true, status: 'submitted', version: 1 })
    await api.withToken('validator:ariel').saveNote('f1', { label: 'partly', lines, version: 1 })
    render(<FinaleApp api={api} />)
    await pinIn('99999999')
    await screen.findByText(/PROVISIONAL: 1 of 40 sheets submitted/)
    expect(screen.getByText(/9 validator notes missing/)).toBeTruthy()
    const row = screen.getByText('Finalist 1').closest('tr')!
    expect(row.textContent).toContain('3.75')
    expect(row.textContent).toContain('Partly verified')
    expect(row.textContent).toMatch(/B1 max 3/)
    expect(row.textContent).toMatch(/Backup video ×1/)
    fireEvent.click(screen.getByRole('tab', { name: 'Validator notes' }))
    expect(screen.getByText(lines[0] + ' | ' + lines[1])).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Export & lock' }))
    expect(screen.getByRole('button', { name: 'Leaderboard CSV' })).toBeTruthy()
  })

  it('lock is refused while a validator note is missing unless forced', async () => {
    const api = createMockApi()
    const admin = api.withToken('admin:admin')
    for (const j of ['g1', 'g2', 'g3', 'g4']) for (let i = 1; i <= 10; i++) await api.withToken(`judge:${j}`).saveScore(`f${i}`, { sheet: full(3), note: '', backupVideo: false, status: 'submitted', version: 1 })
    await expect(admin.setLocked(true)).rejects.toThrow(/validator notes/)
    await expect(admin.setLocked(true, true)).resolves.toEqual({ locked: true })
  })
})
