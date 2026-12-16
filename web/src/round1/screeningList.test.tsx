import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ConfigContext } from './config'
import { defaultConfig } from './domain/defaults'
import { noteRank, ScreeningNotes } from './OperatorBoard'
import type { AdminState, Entry } from './types'

const mk = (id: string, name: string): Entry => ({ id, teamName: 'T-' + name, appName: name, university: 'Uni ' + name, category: 'education', appUrl: '', deckUrl: '', videoUrl: '' })
const state = {
  entries: [mk('a', 'Alpha'), mk('b', 'Beta'), mk('c', 'Gamma')],
  notes: { a: 'Screening v7b: final rank 2, x', b: 'Screening v7b: final rank 1, y' },
} as unknown as AdminState
const html = renderToStaticMarkup(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><ScreeningNotes state={state} /></ConfigContext.Provider>)

describe('operator screening list', () => {
  it('parses the rank from a note', () => {
    expect(noteRank('Screening v7b: final rank 12, objective rank 3')).toBe(12)
    expect(noteRank('no rank')).toBeUndefined()
  })
  it('lists every team with a note by screening rank, with campus and category, even with no scores', () => {
    expect(html.indexOf('Beta')).toBeLessThan(html.indexOf('Alpha'))
    expect(html).not.toContain('Gamma')
    for (const s of ['Uni Alpha', 'Education', 'final rank 2']) expect(html).toContain(s)
  })
  it('renders nothing without notes', () => {
    expect(renderToStaticMarkup(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><ScreeningNotes state={{ ...state, notes: {} }} /></ConfigContext.Provider>)).toBe('')
  })
  it('Top-N-only hides screening ranks past the configured cut and keeps the rest', () => {
    const cutN = defaultConfig().stages[0].cutN
    const entries = Array.from({ length: cutN + 2 }, (_, i) => mk('e' + i, 'Team' + (i + 1)))
    const notes = Object.fromEntries(entries.map((e, i) => [e.id, `Screening v7b: final rank ${i + 1}, x`]))
    const st = { entries, notes } as unknown as AdminState
    const out = (topOnly: boolean) => renderToStaticMarkup(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><ScreeningNotes state={st} topOnly={topOnly} /></ConfigContext.Provider>)
    expect(out(false)).toContain('Team' + (cutN + 1) + '<')
    expect(out(true)).toContain('Team' + cutN + '<')
    expect(out(true)).not.toContain('Team' + (cutN + 1) + '<')
  })
})
