// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { EventCtx } from '../event/context'
import { FINALE_UM_DEC_2026 as ev } from '../event/presets/finale-um-dec-2026'
import type { Api, PresenterState } from '../sync/api'
import { PresenterPage } from './PresenterPage'

afterEach(cleanup)

const team = (i: number, over: object = {}) => ({ id: ev.teams[i].id, appName: ev.teams[i].appName, teamName: 'T', deckUrl: 'https://x.test/d', videoUrl: 'https://x.test/v', appUrl: 'https://x.test/a', ...over })
const st = (t: PresenterState['team']): PresenterState => ({ runOrder: { current: t?.id ?? null, startedAt: null, pausedAt: null, pausedMs: 0 }, serverTime: new Date().toISOString(), team: t })

function view(api: Partial<Api>) {
  return render(
    <EventCtx.Provider value={{ ev: { ...ev, timing: { ...ev.timing, stageMs: 500 } }, version: 0, reload: () => undefined }}>
      <PresenterPage api={api as Api} onLogout={() => undefined} />
    </EventCtx.Provider>,
  )
}

describe('presenter page', () => {
  it('shows three buttons that open in a new tab', async () => {
    view({ presenterState: async () => st(team(0)) })
    expect((await screen.findByTestId('present-team')).textContent).toBe(ev.teams[0].appName)
    for (const n of ['Deck', 'Video', 'App']) {
      const a = screen.getByTestId(`present-${n}`) as HTMLAnchorElement
      expect(a.target).toBe('_blank')
      expect(a.rel).toContain('noopener')
    }
  })

  it('shows the extra "Demo input text" button only when the team has an https inputTextUrl', async () => {
    const u = 'https://gist.github.com/x/1'
    view({ presenterState: async () => st(team(0, { inputTextUrl: u })) })
    const a = (await screen.findByTestId('present-Demo input text')) as HTMLAnchorElement
    expect(a.href).toBe(u)
    expect(a.target).toBe('_blank')
    expect(a.rel).toContain('noopener')
    cleanup()
    for (const bad of [undefined, '', 'http://x.test/i']) {
      view({ presenterState: async () => st(team(1, bad === undefined ? {} : { inputTextUrl: bad })) })
      await screen.findByTestId('present-team')
      expect(screen.queryByTestId('present-Demo input text')).toBeNull()
      cleanup()
    }
  })

  it('greys an empty or non-https link as "link missing"', async () => {
    view({ presenterState: async () => st(team(0, { deckUrl: '', videoUrl: 'http://x.test/v' })) })
    await screen.findByTestId('present-team')
    for (const n of ['Deck', 'Video']) {
      const b = screen.getByTestId(`present-${n}`)
      expect(b.tagName).toBe('SPAN')
      expect(b.textContent).toContain('link missing')
    }
    expect(screen.getByTestId('present-App').tagName).toBe('A')
  })

  it('follows the current team, and keeps it with an offline badge when the server drops', async () => {
    let cur: PresenterState | Error = st(team(0))
    view({ presenterState: async () => { if (cur instanceof Error) throw cur; return cur } })
    expect((await screen.findByTestId('present-team')).textContent).toBe(ev.teams[0].appName)
    cur = st(team(1))
    await waitFor(() => expect(screen.getByTestId('present-team').textContent).toBe(ev.teams[1].appName))
    cur = new TypeError('down')
    await screen.findByTestId('present-offline')
    expect(screen.getByTestId('present-team').textContent).toBe(ev.teams[1].appName)
    expect(screen.getByTestId('present-Deck').tagName).toBe('A')
  })

  it('shows the operator\'s team QR full screen, pointing at the team page, with no scores', async () => {
    view({ presenterState: async () => ({ ...st(team(0)), qr: { id: ev.teams[1].id, appName: 'Zed', teamName: 'Zeds' } }) })
    expect((await screen.findByTestId('transition-qr')).textContent).toContain('Zed')
    expect(screen.getByTestId('transition-qr-url').textContent).toContain(`?team=${ev.teams[1].id}`)
  })

  it('shows no QR layer when the operator has not turned it on', async () => {
    view({ presenterState: async () => st(team(0)) })
    await screen.findByTestId('present-team')
    expect(screen.queryByTestId('transition-qr')).toBeNull()
  })
})
