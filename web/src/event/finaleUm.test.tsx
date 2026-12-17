import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { validateConfig } from './config'
import { PRESETS, presetConfig } from './presets'
import { Materials } from '../ui/Materials'
import { Round1CardView } from '../finale/Round1CardView'

const cfg = presetConfig('finale-um-dec-2026')!

describe('preset finale-um-dec-2026', () => {
  it('is registered and passes the config validator', () => {
    expect(PRESETS.some((p) => p.id === 'finale-um-dec-2026')).toBe(true)
    const { judges, ...stored } = cfg
    expect(judges).toHaveLength(4)
    const r = validateConfig({ ...stored, judges })
    expect('errors' in r ? r.errors : []).toEqual([])
  })
  it('has 8 criteria whose points sum to 100', () => {
    expect(cfg.rubric.criteria.map((c) => c.key)).toEqual(['a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'c1', 'c2'])
    expect(cfg.rubric.criteria.map((c) => c.points)).toEqual([15, 10, 15, 10, 10, 10, 20, 10])
    expect(cfg.rubric.criteria.reduce((n, c) => n + c.points, 0)).toBe(100)
  })
  it('has 10 teams f1..f10 in one category, https links only, 4 judges, 6-minute pitch, Top 3', () => {
    expect(cfg.teams.map((t) => t.id)).toEqual(Array.from({ length: 10 }, (_, i) => `f${i + 1}`))
    expect(new Set(cfg.teams.map((t) => t.category))).toEqual(new Set(['finale']))
    expect(cfg.categories).toHaveLength(1)
    for (const t of cfg.teams) for (const u of [t.appUrl, t.deckUrl, t.videoUrl]) expect(u === '' || u.startsWith('https://')).toBe(true)
    expect(cfg.judges.map((j) => j.id)).toEqual(['josh-lee', 'john-gdex', 'gilang', 'ruslan-wagiman'])
    expect(cfg.pitch.seconds).toBe(360)
    expect(cfg.awards.mode).toBe('overall-top-n')
    expect(cfg.awards.ranks).toHaveLength(3)
  })
})

describe('Materials', () => {
  const html = (t: { deckUrl: string; videoUrl: string; appUrl: string }) => renderToStaticMarkup(<Materials team={t} />)
  it('shows Deck, Video and App for https links', () => {
    const h = html({ deckUrl: 'https://drive.google.com/open?id=1HJBKMo3-9DHwYFZg9zE5otxyrqnAvHyy', videoUrl: 'https://youtu.be/dQw4w9WgXcQ', appUrl: 'https://example.com/a' })
    for (const s of ['Deck', 'Video', 'App ↗']) expect(h).toContain(s)
    expect(h).toContain('noopener noreferrer')
  })
  it('hides missing and non-https links, and renders nothing with no links', () => {
    expect(html({ deckUrl: '', videoUrl: '', appUrl: '' })).toBe('')
    expect(html({ deckUrl: 'http://x.example/a.pdf', videoUrl: '', appUrl: 'javascript:alert(1)' })).toBe('')
    const h = html({ deckUrl: '', videoUrl: '', appUrl: 'https://example.com/' })
    expect(h).toContain('App ↗'); expect(h).not.toContain('Deck'); expect(h).not.toContain('Video')
    expect(html({ deckUrl: '', videoUrl: '', appUrl: 'https://u:p@x.example' })).toBe('')
  })
})

describe('finale UM level 1 label', () => {
  it('reads Weak here, and Round 1 / UM keep Poor', () => {
    expect(cfg.rubric.levelNames).toEqual(['Weak', 'Fair', 'Good', 'Excellent'])
    expect(presetConfig('um-oct-2026')!.rubric.levelNames[0]).toBe('Poor')
  })
})

describe('finale sheet wording', () => {
  it('no level text refers to another level, and the submit button reads as an action', () => {
    for (const c of cfg.rubric.criteria) for (const l of ['1', '2', '3', '4'] as const) expect(c.levels[l]).not.toMatch(/\blevel \d/i)
    expect(cfg.texts.submitScore).toBe('Submit scores')
    expect(cfg.texts.scoreAll).toBe('Score all {n} criteria to submit ({done}/{n})')
    expect(JSON.stringify(cfg.rubric)).not.toMatch(/guardrail|refusal|masks|Round 1 card/)
  })
})

describe('Round 1 card on a team', () => {
  const { judges, ...stored } = cfg
  const withCard = (card: unknown) => validateConfig({ ...stored, judges, teams: cfg.teams.map((t, i) => (i === 0 ? { ...t, round1Card: card } : t)) })
  it('is kept when valid and optional when absent', () => {
    const r = withCard({ image: 'https://x.test/f1.png', line: 'One neutral line.', score: 3 })
    expect(r.config?.teams[0].round1Card).toEqual({ image: 'https://x.test/f1.png', line: 'One neutral line.' })
    expect(r.config?.teams[1].round1Card).toBeUndefined()
  })
  it('rejects a non-https image and an overlong line', () => {
    expect(withCard({ image: 'http://x.test/a.png', line: 'x' }).errors.length).toBeGreaterThan(0)
    expect(withCard({ image: '', line: 'x'.repeat(201) }).errors.length).toBeGreaterThan(0)
  })
  it('renders image and line, and nothing when empty', () => {
    const h = renderToStaticMarkup(<Round1CardView card={{ image: 'https://x.test/f1.png', line: 'One neutral line.' }} />)
    expect(h).toContain('https://x.test/f1.png'); expect(h).toContain('One neutral line.')
    expect(renderToStaticMarkup(<Round1CardView card={undefined} />)).toBe('')
    expect(renderToStaticMarkup(<Round1CardView card={{ image: '', line: '' }} />)).toBe('')
  })
})

describe('inputTextUrl on a team (presenter-only extra link)', () => {
  const { judges, ...stored } = cfg
  const withUrl = (v: unknown) => validateConfig({ ...stored, judges, teams: cfg.teams.map((t, i) => (i === 4 ? { ...t, inputTextUrl: v } : t)) })
  it('is kept when https, dropped when empty, rejected when not https', () => {
    expect(withUrl('https://gist.github.com/x/1').config?.teams[4].inputTextUrl).toBe('https://gist.github.com/x/1')
    expect(withUrl('').config?.teams[4]).not.toHaveProperty('inputTextUrl')
    expect(withUrl('http://x.test/a').errors.map((e) => e.path)).toContain('teams[4].inputTextUrl')
  })
})
