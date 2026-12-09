import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ConfigContext } from './config'
import { validateConfig, withFeedbackDefaults } from './domain/config'
import { defaultConfig } from './domain/defaults'
import { round1Csv } from './domain/exportCsv'
import { QuickFacts } from './QuickFacts'
import type { Entry } from './types'

const entry: Entry = { id: 'e1', teamName: 'T', appName: 'A', university: 'U', category: 'education', appUrl: '', deckUrl: '', videoUrl: '', facts: [{ label: 'Deck pages', value: '12' }] }
const render = (c = defaultConfig(), e: Entry = entry) =>
  renderToStaticMarkup(<ConfigContext.Provider value={{ config: c, version: 1 }}><QuickFacts entry={e} /></ConfigContext.Provider>)

describe('Quick facts card', () => {
  it('shows the facts under the configured title', () => {
    const c = defaultConfig()
    c.quickFacts.title = 'Checkable facts'
    const html = render(c)
    for (const s of ['Checkable facts', 'Deck pages', '12']) expect(html).toContain(s)
  })
  it('shows nothing when off or when the entry has no facts', () => {
    const c = defaultConfig()
    c.quickFacts.enabled = false
    expect(render(c)).toBe('')
    expect(render(defaultConfig(), { ...entry, facts: undefined })).toBe('')
  })
})

describe('quickFacts configuration', () => {
  it('an old stored config gets the defaults, and bad values are refused', () => {
    const old = defaultConfig() as unknown as Record<string, unknown>
    delete old.quickFacts
    expect(withFeedbackDefaults(old as never).quickFacts).toEqual(defaultConfig().quickFacts)
    expect(validateConfig(old).config?.quickFacts).toEqual(defaultConfig().quickFacts)
    const bad = defaultConfig()
    bad.quickFacts.maxLen = 0
    expect(JSON.stringify(validateConfig(bad).errors)).toContain('quickFacts.maxLen')
  })
})

describe('CSV screening note column', () => {
  it('is added only when notes are passed', () => {
    const c = defaultConfig()
    const empty = { ranked: [], incomplete: [], cutLine: { n: 10, tiedAcrossCut: [], slots: 0, resolved: null }, shortlist: [] }
    const args: Parameters<typeof round1Csv> = [c.csv, c.rubric, [entry], [], {}, [], empty]
    expect(round1Csv(...args).split('\r\n')[0]).not.toContain('Screening note')
    const csv = round1Csv(c.csv, c.rubric, [entry], [], {}, [], empty, false, { e1: 'note, with comma' })
    expect(csv.split('\r\n')[0]).toMatch(/Screening note$/)
    expect(csv).toContain('"note, with comma"')
  })
})
