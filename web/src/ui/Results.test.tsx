// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { EMPTY_DELIBERATION, type Deliberation } from '../domain/deliberation'
import { EventCtx } from '../event/context'
import { GRAND_FINALE_DEC_2026 as ev } from '../event/presets/grand-finale-dec-2026'
import { Results, type DeliberationIO } from './Results'

afterEach(cleanup)

describe('Results before the saved deliberation has loaded', () => {
  it("does not let the operator edit awards or lock until it loads, then shows the saved People's Choice", async () => {
    const award = ev.awards.manual[0]
    const team = ev.teams[0]
    let resolveLoad: (d: Deliberation) => void = () => undefined
    const io: DeliberationIO = {
      load: () => new Promise((r) => { resolveLoad = r }),
      save: async () => undefined,
      loadTies: async () => ({}),
      pickTie: async () => undefined,
      setManual: async () => undefined,
    }
    render(<EventCtx.Provider value={{ ev, version: 0, reload: () => undefined }}><Results records={[]} onBack={() => undefined} io={io} /></EventCtx.Provider>)
    // The late load replaces local state, so an edit made now would be wiped from the screen
    // (the server keeps it, the MC sheet does not show it until a reload).
    expect(screen.getByTestId(`manual-${award.id}`)).toHaveProperty('disabled', true)

    await act(async () => resolveLoad({ ...EMPTY_DELIBERATION, manual: { [award.id]: { teamId: team.id, text: '' } } }))
    const select = screen.getByTestId(`manual-${award.id}`) as HTMLSelectElement
    expect(select.disabled).toBe(false)
    expect(select.value).toBe(team.id)
    expect(document.querySelector('.mc-sheet')?.textContent).toContain(award.name)
  })
})
