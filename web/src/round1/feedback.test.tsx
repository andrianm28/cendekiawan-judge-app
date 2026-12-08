// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createMockApi } from './mockApi'
import { FeedbackModal, useAppFeedback } from './AppFeedback'
import { ConfigContext } from './config'
import { defaultConfig, type Round1Config } from './domain/defaults'
import { applyEdit, mergeServer } from './logic'
import { RubricForm } from './RubricForm'
import { DEMO_ADMIN_PIN, demoPin } from './demo'

afterEach(() => { cleanup(); localStorage.clear() })
const wrap = (config: Round1Config, node: React.ReactNode) => <ConfigContext.Provider value={{ config, version: 1 }}>{node}</ConfigContext.Provider>

describe('team feedback on the device', () => {
  it('rides on the sheet edit, flips a submitted sheet back to draft, and survives a server merge', () => {
    const a = applyEdit(undefined, { feedback: 'good' })
    expect(a).toMatchObject({ feedback: 'good', synced: false, status: 'draft' })
    const b = applyEdit({ ...a, status: 'submitted', synced: true }, { feedback: 'better' })
    expect(b).toMatchObject({ feedback: 'better', status: 'draft' })
    const m = mergeServer({}, [{ stageId: 's', entryId: 'e', judgeId: 'j', sheet: {}, note: '', status: 'draft', version: 1, updatedAt: '' }], false)
    expect(m.sheets.e.feedback).toBe('')
  })

  it('shows the configured box in the rubric form and hides it when switched off', () => {
    const c = defaultConfig()
    c.teamFeedback.label = 'Remarks'
    const seen: string[] = []
    const { rerender } = render(wrap(c, <RubricForm sheet={{}} note="" feedback="" disabled={false} onPick={() => {}} onNote={() => {}} onFeedback={(t) => seen.push(t)} />))
    fireEvent.change(screen.getByLabelText('Remarks'), { target: { value: 'hi' } })
    expect(seen).toEqual(['hi'])
    expect(screen.getByLabelText('Remarks').getAttribute('maxlength')).toBe('1000')
    const off = { ...c, teamFeedback: { ...c.teamFeedback, enabled: false } }
    rerender(wrap(off, <RubricForm sheet={{}} note="" feedback="" disabled={false} onPick={() => {}} onNote={() => {}} onFeedback={() => {}} />))
    expect(screen.queryByLabelText('Remarks')).toBeNull()
  })
})

describe('app feedback', () => {
  function Harness({ api, judgeId }: { api: ReturnType<typeof createMockApi>; judgeId: string }) {
    const state = useAppFeedback(api, judgeId, true, 4000)
    return <FeedbackModal state={state} screen="Team list" onClose={() => {}} />
  }
  it('sends from the form, shows thanks and the judge their own earlier feedback; the operator reads it', async () => {
    const base = createMockApi()
    const login = await base.login(demoPin(0))
    const api = base.withToken(login.token)
    render(wrap(defaultConfig(), <Harness api={api} judgeId={login.judge!.id} />))
    fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: 'Button too small' } })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'confusing' } })
    await act(async () => { fireEvent.click(screen.getByText('Send')) })
    await waitFor(() => expect(screen.getByText(defaultConfig().appFeedback.thanks)).toBeTruthy())
    await waitFor(() => expect(screen.getByText('Button too small')).toBeTruthy())
    expect(localStorage.getItem(`r1-feedback-queue:${login.judge!.id}`)).toBe('[]')
    const admin = base.withToken((await base.login(DEMO_ADMIN_PIN)).token)
    const rows = await admin.listFeedback()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ category: 'confusing', screen: 'Team list', text: 'Button too small' })
    expect(rows[0].device).toContain('viewport')
  })

  it('queues while offline and sends when the network is back', async () => {
    const base = createMockApi()
    const login = await base.login(demoPin(0))
    const real = base.withToken(login.token)
    let down = true
    const flaky = Object.create(real) as typeof real
    flaky.sendFeedback = async (b) => { if (down) throw new TypeError('offline'); return real.sendFeedback(b) }
    render(wrap(defaultConfig(), <Harness api={flaky} judgeId={login.judge!.id} />))
    fireEvent.change(screen.getByLabelText('Your feedback'), { target: { value: 'Offline note' } })
    await act(async () => { fireEvent.click(screen.getByText('Send')) })
    await waitFor(() => expect(screen.getByText(/saved on this device/)).toBeTruthy())
    expect(JSON.parse(localStorage.getItem(`r1-feedback-queue:${login.judge!.id}`)!)).toHaveLength(1)
    down = false
    await act(async () => { fireEvent.click(screen.getByText('Send more feedback')) })
    await waitFor(() => expect(JSON.parse(localStorage.getItem(`r1-feedback-queue:${login.judge!.id}`)!)).toHaveLength(0), { timeout: 6000 })
    expect(await real.listFeedback()).toHaveLength(1)
  })
})
