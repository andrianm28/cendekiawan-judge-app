import { describe, expect, it } from 'vitest'
import { conflictsIn, hasConflict, judgeLoads, planAssignments } from './assignment'
import { round1Csv } from './exportCsv'
import { computeResults } from './results'
import { DEFAULT_CONFIG } from './defaults'
import type { Entry, Judge, StoredSheet } from './types'

const RUBRIC = DEFAULT_CONFIG.rubric
const RULE = DEFAULT_CONFIG.conflictRule
const CSV = DEFAULT_CONFIG.csv

const UNIS = ['UM', 'UPM', 'UKM', 'USM', 'UTM', 'UiTM']
const entries = (n: number): Entry[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `e${String(i + 1).padStart(2, '0')}`, teamName: `Team ${i + 1}`, appName: `App ${i + 1}`, university: UNIS[i % UNIS.length],
    category: 'education', appUrl: 'https://a.example', deckUrl: 'https://d.example', videoUrl: 'https://v.example',
  }))
const judges = (n: number): Judge[] =>
  Array.from({ length: n }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: '', affiliation: i < UNIS.length ? `Org ${i}` : UNIS[i % UNIS.length] }))

const L = (n: 1 | 2 | 3 | 4) => ({ d1: n, d2: n, d3: n, d4: n, d5: n, v1: n, v2: n, v4: n })
const sheet = (judgeId: string, entryId: string, level: 1 | 2 | 3 | 4, status: 'draft' | 'submitted' = 'submitted'): StoredSheet =>
  ({ stageId: 'stage1', judgeId, entryId, sheet: L(level), note: '', status, version: 1, updatedAt: '' })

describe('planAssignments', () => {
  it('gives every entry k distinct judges, balanced within 1, without conflicts', () => {
    const es = entries(90)
    const js = judges(8).map((j, i) => ({ ...j, affiliation: i < 3 ? UNIS[i] : `Org ${i}` }))
    const { assignments, problems } = planAssignments({ rule: RULE, entries: es, judges: js, k: 3 })
    expect(problems).toEqual([])
    for (const e of es) {
      const a = assignments[e.id]
      expect(a).toHaveLength(3)
      expect(new Set(a).size).toBe(3)
      expect(conflictsIn(RULE, e, a, js)).toEqual([])
    }
    const loads = Object.values(judgeLoads(assignments, js))
    expect(loads.reduce((a, b) => a + b, 0)).toBe(270)
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(1)
  })

  it('reports instead of breaking the rule when too few judges are free', () => {
    const es = entries(2).map((e) => ({ ...e, university: 'UM' }))
    const js = [{ ...judges(1)[0], affiliation: 'UM' }, ...judges(3).slice(1)]
    const { assignments, problems } = planAssignments({ rule: RULE, entries: es, judges: js, k: 3 })
    expect(problems.some((p) => p.code === 'below_k')).toBe(true)
    expect(assignments.e01).not.toContain('j1')
    expect(hasConflict(es[0], js[0], RULE)).toBe(true)
  })

  it('tops up only the missing slots when keeping assignments', () => {
    const es = entries(6)
    const js = judges(5)
    const keep = { e01: ['j1', 'j2'] }
    const { assignments } = planAssignments({ rule: RULE, entries: es, judges: js, k: 3, keep })
    expect(assignments.e01.slice(0, 2)).toEqual(['j1', 'j2'])
    expect(assignments.e01).toHaveLength(3)
  })
})

describe('computeResults', () => {
  const es = entries(3)
  const asg = { e01: ['j1', 'j2'], e02: ['j1', 'j2'], e03: ['j1', 'j2'] }

  it('ranks complete entries by exact average and lists incomplete ones apart', () => {
    const sheets = [sheet('j1', 'e01', 4), sheet('j2', 'e01', 4), sheet('j1', 'e02', 3), sheet('j2', 'e02', 2), sheet('j1', 'e03', 4), sheet('j2', 'e03', 1, 'draft')]
    const r = computeResults(RUBRIC, es, asg, sheets, 10)
    expect(r.ranked.map((x) => [x.entryId, x.rank, x.final])).toEqual([['e01', 1, 100], ['e02', 2, 63]])
    expect(r.incomplete.map((x) => [x.entryId, x.judgesDone, x.judgesTotal])).toEqual([['e03', 1, 2]])
    expect(r.cutLine).toEqual({ n: 10, tiedAcrossCut: [], slots: 0, resolved: null })
  })

  it('shares a rank on exact ties and flags a tie across the cut line without breaking it', () => {
    const sheets = [sheet('j1', 'e01', 4), sheet('j2', 'e01', 2), sheet('j1', 'e02', 3), sheet('j2', 'e02', 3), sheet('j1', 'e03', 1), sheet('j2', 'e03', 1)]
    const r = computeResults(RUBRIC, es, asg, sheets, 1)
    expect(r.ranked.map((x) => [x.entryId, x.rank])).toEqual([['e01', 1], ['e02', 1], ['e03', 3]])
    expect(r.cutLine.tiedAcrossCut).toEqual(['e01', 'e02'])
    expect(computeResults(RUBRIC, es, asg, sheets, 2).cutLine.tiedAcrossCut).toEqual([])
  })

  it('compares averages with different judge counts exactly', () => {
    const odd = { e01: ['j1', 'j2', 'j3'], e02: ['j1'] }
    const sheets = [sheet('j1', 'e01', 4), sheet('j2', 'e01', 4), sheet('j3', 'e01', 3), sheet('j1', 'e02', 4)]
    const r = computeResults(RUBRIC, es.slice(0, 2), odd, sheets, 10)
    expect(r.ranked.map((x) => x.entryId)).toEqual(['e02', 'e01'])
  })

  it('ignores sheets from judges who are not assigned', () => {
    const r = computeResults(RUBRIC, es.slice(0, 1), { e01: ['j1'] }, [sheet('j1', 'e01', 2), sheet('j9', 'e01', 4)], 10)
    expect(r.ranked[0].judgesDone).toBe(1)
  })
})

describe('round1Csv', () => {
  it('writes one row per entry, ranked first, and defuses formulas', () => {
    const es = entries(2)
    es[1].teamName = '=cmd()'
    const js = judges(2)
    const asg = { e01: ['j1'], e02: ['j1'] }
    const sheets = [sheet('j1', 'e01', 4)]
    const csv = round1Csv(CSV, RUBRIC, es, js, asg, sheets, computeResults(RUBRIC, es, asg, sheets, 30))
    const lines = csv.trim().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0].startsWith('Rank,Entry,Team')).toBe(true)
    expect(lines[1].startsWith('1,e01,')).toBe(true)
    expect(lines[2]).toContain("'=cmd()")
  })
})

describe('cut line and shortlist', () => {
  const es = entries(31)
  const asg = Object.fromEntries(es.map((e) => [e.id, ['j1']]))
  // e30 and e31 tie exactly on the 30th/31st line
  const sheets = es.map((e, i) => sheet('j1', e.id, i < 29 ? 4 : 1))
  it('flags a tie across the cut and has no shortlist until the operator picks', () => {
    const r = computeResults(RUBRIC, es, asg, sheets, 30)
    expect(r.cutLine).toEqual({ n: 30, tiedAcrossCut: ['e30', 'e31'], slots: 1, resolved: null })
    expect(r.shortlist).toBeNull()
  })
  it('takes the pick as the shortlist and ignores a pick of the wrong size or outside the tie', () => {
    expect(computeResults(RUBRIC, es, asg, sheets, 30, ['e31']).shortlist).toHaveLength(30)
    expect(computeResults(RUBRIC, es, asg, sheets, 30, ['e31']).shortlist).toContain('e31')
    expect(computeResults(RUBRIC, es, asg, sheets, 30, ['e31']).shortlist).not.toContain('e30')
    expect(computeResults(RUBRIC, es, asg, sheets, 30, ['e01']).shortlist).toBeNull()
    expect(computeResults(RUBRIC, es, asg, sheets, 30, ['e30', 'e31']).shortlist).toBeNull()
  })
  it('a clean cut shortlists the top N', () => {
    expect(computeResults(RUBRIC, es, asg, sheets, 29).shortlist).toHaveLength(29)
  })
})
