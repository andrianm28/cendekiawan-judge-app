import { describe, expect, it } from 'vitest'
import { applyFinalists, importFinalists, parseCsv } from './finalists'
import { structuralChange, validateConfig } from './config'
import { PRESETS, presetConfig } from './presets'
import { round1Top10Csv } from './round1Top10'
import { UM_OCT_2026 as UM } from './presets/um-oct-2026'
import { averagedFinal, finalScore, subtotal } from './rubric'
import { DEFAULT_TEXTS, fmt } from './texts'
import { text } from './config'
import { averagedFinal as oldAveraged, c1, c2, CRITERIA, finalScore as oldFinal, type Level, type ScoreSheet } from '../domain/scoring'
import { buildLeaderboard } from '../domain/leaderboard'
import { proposeRanks, rankCategory, OVERALL } from '../domain/ranking'
import { categoryTies } from '../domain/ties'

describe('configuration validation', () => {
  it('accepts every preset', () => {
    for (const p of PRESETS) expect(validateConfig(p.config).errors, p.id).toEqual([])
  })

  it('reports each problem with its path', () => {
    const bad = structuredClone(UM) as unknown as Record<string, unknown>
    ;(bad.teams as { category: string; id: string }[])[3].category = 'nope'
    ;(bad.teams as { id: string }[])[4].id = 't01'
    ;(bad.rubric as { criteria: { points: number }[] }).criteria[0].points = 0
    ;(bad.awards as { mode: string }).mode = 'both'
    bad.surprise = 1
    const paths = validateConfig(bad).errors.map((e) => e.path)
    expect(paths).toEqual(expect.arrayContaining(['teams[3].category', 'teams[4].id', 'rubric.criteria[0].points', 'awards.mode', 'surprise']))
    expect(validateConfig(null).errors).toHaveLength(1)
  })

  it('refuses http links and judge categories that do not exist; accepts any judge count', () => {
    const c = structuredClone(UM)
    c.teams[0].appUrl = 'http://insecure.example'
    c.judges = Array.from({ length: 7 }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: '', category: i === 6 ? 'ghost' : '', absent: false }))
    const paths = validateConfig(c).errors.map((e) => e.path)
    expect(paths).toEqual(['teams[0].appUrl', 'judges[6].category'])
    c.teams[0].appUrl = ''
    c.judges[6].category = ''
    expect(validateConfig(c).errors).toEqual([])
  })

  it('fills missing texts with the defaults and rejects unknown ones', () => {
    const c = structuredClone(UM) as unknown as { texts: Record<string, string> }
    delete c.texts.loginTitle
    c.texts.nonsense = 'x'
    const r = validateConfig(c)
    expect(r.errors.map((e) => e.path)).toEqual(['texts.nonsense'])
    delete c.texts.nonsense
    expect(validateConfig(c).config!.texts.loginTitle).toBe(DEFAULT_TEXTS.loginTitle)
  })

  it('classifies structural changes (the has_scores guard) apart from wording', () => {
    const next = structuredClone(UM)
    next.teams[0].teamName = 'Renamed'
    next.rubric.criteria[0].question = 'New wording'
    next.texts.loginTitle = 'Hello'
    expect(structuralChange(UM, next)).toEqual([])
    next.rubric.criteria[1].points = 99
    next.teams[1].category = 'health'
    next.categories.reverse()
    next.awards.ranks.pop()
    expect(structuralChange(UM, next)).toEqual(['rubric', 'teams', 'categories', 'awards'])
  })

  it('takes texts from the configuration', () => {
    const c = structuredClone(UM)
    c.texts.whoIsScoring = 'Pick your name'
    expect(text(c, 'whoIsScoring')).toBe('Pick your name')
    expect(fmt('{done} of {total}', { done: 2, total: 10 })).toBe('2 of 10')
  })
})

describe('parity with the hard-coded Grand Final scoring (UM preset)', () => {
  const sheetFrom = (n: number): ScoreSheet =>
    Object.fromEntries(CRITERIA.map((k, i) => [k, (1 + Math.floor(n / 4 ** i) % 4) as Level])) as ScoreSheet

  it('gives the same final, average and subtotals for every combination of levels', () => {
    for (let n = 0; n < 4 ** CRITERIA.length; n += 7) {
      const s = sheetFrom(n)
      expect(finalScore(UM, s)).toBe(oldFinal(s))
      expect(subtotal(UM, s, 'C1')).toBe(c1(s))
      expect(subtotal(UM, s, 'C2')).toBe(c2(s))
    }
    const many = [3, 977, 12345, 40000, 65535].map(sheetFrom)
    for (let k = 1; k <= many.length; k++) expect(averagedFinal(UM, many.slice(0, k))).toBe(oldAveraged(many.slice(0, k)))
  })

  it('has the old weights: points x 5, total 925', () => {
    expect(UM.rubric.criteria.reduce((a, c) => a + c.points * 5, 0)).toBe(925)
  })
})

describe('Round 1 Top 10 import', () => {
  const gf = presetConfig('grand-finale-dec-2026')!

  it('reads the CSV the Round 1 exporter writes, in rank order, creating the categories it needs', () => {
    const csv = round1Top10Csv()
    expect(parseCsv(csv)[0].slice(0, 7)).toEqual(['Rank', 'Entry', 'Team', 'App', 'University', 'Category', 'Final'])
    const r = importFinalists(csv, gf, { createCategories: true, top: 10 })
    expect(r.problems).toEqual([])
    expect(r.teams).toHaveLength(10)
    expect(r.mapped).toMatchObject({ rank: 'Rank', id: 'Entry', teamName: 'Team', appName: 'App', university: 'University', category: 'Category' })
    expect(r.newCategories).toEqual([]) // Round 1's default category ids are the preset's
    expect(new Set(r.teams.map((t) => t.id)).size).toBe(10)
    const next = applyFinalists(gf, r, { dropUnusedCategories: true })
    expect(validateConfig(next).errors).toEqual([])
  })

  it('creates categories the file names that the configuration lacks', () => {
    const r = importFinalists('Team,App,Category\nA,B,Mystery Theme', gf, { createCategories: true })
    expect(r.problems).toEqual([])
    expect(r.newCategories).toEqual([{ id: 'mystery-theme', name: 'Mystery Theme', image: '' }])
    expect(validateConfig(applyFinalists(gf, r, { dropUnusedCategories: true })).errors.map((e) => e.path)).toEqual(['awards.ranks'])
  })

  it('maps categories by id or name onto the existing ones, and reports unknown ones', () => {
    const csv = round1Top10Csv()
    const known = importFinalists(csv, gf, { top: 10 })
    expect(known.problems).toEqual([])
    expect(known.teams.every((t) => gf.categories.some((c) => c.id === t.category))).toBe(true)
    const unknown = importFinalists('Team,App,Category\nA,B,Mystery', gf)
    expect(unknown.problems[0]).toMatch(/unknown category "Mystery"/)
  })

  it('reads JSON and custom column mappings', () => {
    const r = importFinalists(JSON.stringify([{ name: 'X Team', product: 'X App', uni: 'UM', cat: 'health' }]), gf, { mapping: { teamName: 'name', appName: 'product', university: 'uni', category: 'cat' } })
    expect(r.problems).toEqual([])
    expect(r.teams[0]).toMatchObject({ teamName: 'X Team', appName: 'X App', university: 'UM', category: 'health' })
  })

  it('removes the quote Round 1 puts before a formula-looking cell', () => {
    const r = importFinalists("Team,App,Category\n'=SUM(A1),App,education", gf)
    expect(r.teams[0].teamName).toBe('=SUM(A1)')
  })
})

describe('10 teams, 7 judges, overall top N', () => {
  const gf = presetConfig('grand-finale-dec-2026')!
  const level = (n: number): ScoreSheet => Object.fromEntries(CRITERIA.map((k) => [k, n])) as unknown as ScoreSheet
  const sheet = (v: number) => Object.fromEntries(gf.rubric.criteria.map((c) => [c.key, v])) as ScoreSheet
  void level

  it('ranks the best three overall whatever their category', () => {
    const records = gf.teams.flatMap((t, i) => Array.from({ length: 7 }, (_, j) => ({ teamId: t.id, judgeId: `j${j}`, sheet: sheet(i === 9 ? 4 : i === 8 ? 3 : i === 0 ? 3 : 2), status: 'submitted' as const })))
    const b = buildLeaderboard(gf, records, { includeDrafts: false, judges: 7 })
    expect(b.total).toBe(70)
    expect(b.podium.map((p) => [p.award, p.winner.team.id])).toEqual([['Winner', 't10'], ['1st runner-up', 't01'], ['2nd runner-up', 't09']])
    expect(b.podium[2].tiedWithAbove).toBe(true)
    expect(b.rows).toHaveLength(10)
  })

  it('offers an operator tie at the cut line, and applies the pick', () => {
    const recs = gf.teams.flatMap((t, i) => Array.from({ length: 7 }, (_, j) => ({ teamId: t.id, judgeId: `j${j}`, sheet: sheet(i <= 3 ? 4 : 2), status: 'submitted' as const })))
    const ties = categoryTies(gf, recs, 7, {})
    expect(ties).toHaveLength(1)
    expect(ties[0].category).toBe(OVERALL)
    expect(ties[0].tied.map((t) => t.teamId)).toEqual(['t01', 't02', 't03', 't04'])
    const picked = categoryTies(gf, recs, 7, { [OVERALL]: { teamId: 't04', tied: ['t01', 't02', 't03', 't04'], by: 'admin', at: '' } })
    expect(picked[0].pick).toBe('t04')
    const standings = gf.categories.map((c) => rankCategory(gf, c.id, new Map(gf.teams.map((t) => [t.id, Array.from({ length: 7 }, () => sheet(Number(t.id.slice(1)) <= 4 ? 4 : 2))]))))
    expect(proposeRanks(gf, standings, 't04').map((p) => p.winner.team.id)[0]).toBe('t04')
  })

  it('has no ties to decide when tie-break rules are off', () => {
    const off = { ...gf, deliberation: { ...gf.deliberation, tieBreaks: false } }
    const recs = gf.teams.flatMap((t) => Array.from({ length: 7 }, (_, j) => ({ teamId: t.id, judgeId: `j${j}`, sheet: sheet(3), status: 'submitted' as const })))
    expect(categoryTies(off, recs, 7, {})).toEqual([])
  })
})
