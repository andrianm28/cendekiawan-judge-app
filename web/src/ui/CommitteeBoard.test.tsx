// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EventCtx } from '../event/context'
import { FINALE_UM_DEC_2026 as ev } from '../event/presets/finale-um-dec-2026'
import type { Api, ServerState } from '../sync/api'
import { CommitteeBoard } from './CommitteeBoard'

afterEach(cleanup)

const sheet = Object.fromEntries(ev.rubric.criteria.map((c) => [c.key, 3]))
const judges = ev.judges.slice(0, 2).map((j, i) => ({ id: j.id, name: j.name, title: j.title, category: j.category, group: i + 1 }))
const state = {
  judges, closedGroups: [], runOrder: { order: [], current: null }, serverTime: '', epoch: null, ties: [],
  scores: [{ judgeId: judges[0].id, teamId: ev.teams[0].id, sheet, note: '', status: 'submitted', version: 1, updatedAt: '' }],
} as unknown as ServerState

const view = () => render(
  <EventCtx.Provider value={{ ev, version: 0, reload: () => undefined }}>
    <CommitteeBoard api={{ state: async () => state } as unknown as Api} onLogout={() => undefined} />
  </EventCtx.Provider>,
)

describe('committee view', () => {
  it('shows every judge score per team and a public team page button that opens a new tab', async () => {
    view()
    const card = await screen.findByTestId(`committee-team-${ev.teams[0].id}`)
    expect(card.textContent).toContain(judges[0].name)
    expect(card.textContent).toContain(judges[1].name)
    const link = card.querySelector('a') as HTMLAnchorElement
    expect(link.textContent).toContain('Public team page')
    expect(link.target).toBe('_blank')
    expect(link.rel).toContain('noopener')
    expect(link.href).toContain(`?vote=1#team-${ev.teams[0].id}`)
  })

  it('has the same button on the leaderboard and no write control', async () => {
    view()
    fireEvent.click(await screen.findByTestId('committee-leaderboard'))
    await waitFor(() => expect(screen.getAllByText(/Public team page/).length).toBe(ev.teams.length))
    expect(screen.queryByText(/Close category|Lock|Reset/)).toBeNull()
  })
})
