import { describe, expect, it } from 'vitest'
import { averagedFinal, CRITERIA, finalScore, type ScoreSheet } from '../../domain/scoring'
import { DEFAULT_CONFIG } from './defaults'
import { averagedFinalOf, finalOf, totalPoints, weightPercent } from './rubric'
import { hasConflict } from './assignment'

const R = DEFAULT_CONFIG.rubric

// Small deterministic generator, so the test needs no dependency and never flakes.
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const randomSheet = (next: () => number): ScoreSheet =>
  Object.fromEntries(CRITERIA.map((k) => [k, 1 + Math.floor(next() * 4)])) as ScoreSheet

describe('default configuration vs the Grand Final math (web/src/domain/scoring.ts)', () => {
  it('uses the same criteria keys and the same proportions', () => {
    expect(R.criteria.map((c) => c.key).sort()).toEqual([...CRITERIA].sort())
    expect(totalPoints(R)).toBe(185)
  })
  it('gives the same final for every possible all-same sheet and for 5000 random sheets', () => {
    const next = rng(7)
    for (let i = 0; i < 5000; i++) {
      const s = randomSheet(next)
      expect(finalOf(R, s)).toBe(finalScore(s))
    }
    for (const l of [1, 2, 3, 4] as const) {
      const s = Object.fromEntries(CRITERIA.map((k) => [k, l])) as ScoreSheet
      expect(finalOf(R, s)).toBe(finalScore(s))
    }
  })
  it('averages several judges exactly like averagedFinal (unrounded average, rounded once)', () => {
    const next = rng(11)
    for (let i = 0; i < 2000; i++) {
      const sheets = Array.from({ length: 1 + Math.floor(next() * 7) }, () => randomSheet(next))
      expect(averagedFinalOf(R, sheets)).toBe(averagedFinal(sheets))
    }
  })
  it('shows the weights the Grand Final shows', () => {
    const w = Object.fromEntries(R.criteria.map((c) => [c.key, weightPercent(R, c)]))
    expect(w).toMatchObject({ d1: 10.8, d2: 13.5, v1: 18.9, v2: 13.5, v4: 10.8 })
  })
})

describe('a custom rubric', () => {
  it('scores 5 criteria with different points out of 100', () => {
    const rubric = { criteria: [10, 10, 20, 30, 30].map((points, i) => ({ ...R.criteria[0], key: `c${i}`, points })) }
    expect(finalOf(rubric, { c0: 4, c1: 3, c2: 2, c3: 1, c4: 4 })).toBe(65)
    expect(finalOf(rubric, { c0: 4, c1: 4, c2: 4, c3: 4, c4: 4 })).toBe(100)
    expect(finalOf(rubric, { c0: 1, c1: 1, c2: 1, c3: 1, c4: 1 })).toBe(25)
    // 62.5 rounds half up
    expect(averagedFinalOf(rubric, [{ c0: 4, c1: 4, c2: 4, c3: 4, c4: 4 }, { c0: 1, c1: 1, c2: 1, c3: 1, c4: 1 }])).toBe(63)
  })
})

describe('conflict rule', () => {
  const e = { id: 'e', teamName: 'T', appName: 'A', university: ' UM ', category: 'x', appUrl: '', deckUrl: '', videoUrl: '' }
  const j = { id: 'j', name: 'um', title: 'Dr', affiliation: 'um' }
  it('compares the configured fields ignoring case and spaces, and can be off', () => {
    expect(hasConflict(e, j, { enabled: true, entryField: 'university', judgeField: 'affiliation' })).toBe(true)
    expect(hasConflict(e, j, { enabled: true, entryField: 'university', judgeField: 'title' })).toBe(false)
    expect(hasConflict(e, j, { enabled: true, entryField: 'university', judgeField: 'name' })).toBe(true)
    expect(hasConflict(e, j, { enabled: false, entryField: 'university', judgeField: 'affiliation' })).toBe(false)
  })
})
