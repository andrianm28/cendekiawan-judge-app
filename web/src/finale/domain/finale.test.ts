import { describe, expect, it } from 'vitest'
import { defaultFinaleConfig, judgeView, scoringChanged, validateFinaleConfig } from './config'
import { capOf, computeFinaleResults, isComplete, latestReady, leaderboardCsv, sheetsCsv, validatorFacts, weightedTotal } from './score'
import type { FinaleConfig, FinaleJudge, Level, SheetRecord, ValidatorLabel, ValidatorNote } from './types'
import { noteReady } from './types'

const judges: FinaleJudge[] = [
  { id: 'g1', name: 'G1', title: '', affiliation: '', group: 'general' },
  { id: 'g2', name: 'G2', title: '', affiliation: '', group: 'general' },
  { id: 'g3', name: 'G3', title: '', affiliation: '', group: 'general' },
  { id: 'g4', name: 'G4', title: '', affiliation: '', group: 'general' },
  { id: 'ariel', name: 'Ariel Yip', title: '', affiliation: '', group: 'validator' },
  { id: 'andrian', name: 'Andrian', title: '', affiliation: '', group: 'validator' },
]
/** Equal weights: keeps the arithmetic of the tie tests easy to read. */
const flat = (over: Partial<FinaleConfig> = {}): FinaleConfig => { const d = defaultFinaleConfig(); return { ...d, criteria: d.criteria.map((x) => ({ ...x, weight: 1 })), ...over } }

function sheet(c: FinaleConfig, judgeId: string, teamId: string, level: Level, over: Record<string, Level> = {}): SheetRecord {
  const s = Object.fromEntries(c.criteria.map((x) => [x.key, level])) as SheetRecord['sheet']
  return { judgeId, teamId, sheet: { ...s, ...over }, note: '', backupVideo: false, status: 'submitted', version: 1, updatedAt: '2026-12-18T10:00:00Z' }
}
const note = (teamId: string, label: ValidatorLabel | null, extra: Partial<ValidatorNote> = {}): ValidatorNote => ({
  teamId, judgeId: 'ariel', label, lines: ['Day-1 note matches.', 'Commit at lock shows the change.'], version: 1, updatedAt: '2026-12-18T09:00:00Z', ...extra,
})
const general = ['g1', 'g2', 'g3', 'g4']
const all = (c: FinaleConfig, teamId: string, level: Level, over: Record<string, Level> = {}) => general.map((j) => sheet(c, j, teamId, level, over))

describe('default configuration', () => {
  it('has the 8 final criteria, weights add up to 100, no placeholder text, and validates', () => {
    const c = defaultFinaleConfig()
    expect(c.criteria.map((x) => x.key)).toEqual(['a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'c1', 'c2'])
    expect(c.criteria.every((x) => Object.values(x.levels).every((t) => t.length > 5 && !/TODO/.test(t)))).toBe(true)
    expect(Object.fromEntries(c.criteria.map((x) => [x.key, x.weight]))).toEqual({ a1: 15, a2: 10, b1: 15, b2: 10, b3: 10, b4: 10, c1: 20, c2: 10 })
    expect(c.tieBreak).toEqual(['a1', 'b1', 'manual'])
    expect(c.validation).toEqual({ capCriteria: ['b1', 'b2'], caps: { partly: 3, not_verified: 2 } })
    expect(validateFinaleConfig(c).errors).toEqual([])
  })
  it('carries the reviewed level text: A2 by 6:00, B1 only about change, B3 about the app today, backup video rule on A1', () => {
    const by = Object.fromEntries(defaultFinaleConfig().criteria.map((x) => [x.key, x]))
    expect(by.a2.levels[3]).toBe('Clear, and finishes by 6:00.')
    expect(by.b2.levels[4]).toBe('Names one Round 1 weakness and why, plus one fact and one before-and-after measure (or one clear before-and-after example).')
    expect(by.b1.levels[1]).not.toMatch(/Day-1/)
    expect(by.b1.levels[4]).toBe('One real improvement in the main flow, shown live, with a clear gain on a Round 1 weakness.')
    expect(by.b3.levels[3]).toBe('Clear to use, and good answers on the demo input.')
    expect(by.a1.how).toMatch(/only this criterion is capped.*B1, B3 and B4/)
  })
  it('rejects weights that do not add up to 100, bad caps, bad tie-break steps and duplicate orders', () => {
    const c = defaultFinaleConfig()
    expect(validateFinaleConfig({ ...c, criteria: c.criteria.map((x) => ({ ...x, weight: 1 })) }).errors.join('|')).toMatch(/add up to 100/)
    const bad = { ...c, validation: { capCriteria: ['nope'], caps: { partly: 9, not_verified: 2 } }, tieBreak: ['nope'], finalists: c.finalists.map((f) => ({ ...f, order: 1 })) }
    const e = validateFinaleConfig(bad).errors.join('|')
    expect(e).toMatch(/validation\.capCriteria\[0\]/)
    expect(e).toMatch(/validation\.caps\.partly/)
    expect(e).toMatch(/tieBreak\[0\]/)
    expect(e).toMatch(/every order number/)
  })
  it('keeps weights, tie-break and the backup cap away from judges', () => {
    const v = judgeView(defaultFinaleConfig())
    expect(JSON.stringify(v)).not.toMatch(/weight|tieBreak|backupVideoCap/)
    expect(v.criteria).toHaveLength(8)
  })
  it('flags a change of weights or caps as a scoring change', () => {
    const c = defaultFinaleConfig()
    expect(scoringChanged(c, c)).toBe(false)
    expect(scoringChanged(c, { ...c, validation: { ...c.validation, caps: { partly: 2, not_verified: 2 } } })).toBe(true)
    expect(scoringChanged(c, { ...c, criteria: c.criteria.map((x, i) => (i ? x : { ...x, weight: 14 })) })).toBe(true)
  })
})

describe('scoring', () => {
  it('weighted total uses only scored criteria', () => {
    const c = defaultFinaleConfig()
    expect(weightedTotal(c.criteria, () => null)).toBeNull()
    expect(weightedTotal(c.criteria, () => 3)).toBeCloseTo(3)
    expect(isComplete(c, { a1: 3 })).toBe(false)
  })
  it('uses only the 4 general judges: expected sheets = 4 x 10 = 40, validators are never expected', () => {
    const c = defaultFinaleConfig()
    const r = computeFinaleResults(c, judges, [], [], [], [])
    expect(r.expected).toBe(40)
    expect(r.provisional).toBe(true)
    const full = c.finalists.flatMap((f) => all(c, f.id, 3))
    const done = computeFinaleResults(c, judges, [], full, [], [])
    expect(done.submitted).toBe(40)
    expect(done.provisional).toBe(false)
    expect(done.rows[0].total).toBeCloseTo(3)
  })
  it('ignores a sheet from a validator', () => {
    const c = defaultFinaleConfig()
    const r = computeFinaleResults(c, judges, [], [...all(c, 'f1', 2), sheet(c, 'ariel', 'f1', 4)], [], [])
    expect(r.rows.find((x) => x.teamId === 'f1')?.total).toBeCloseTo(2)
    expect(r.submitted).toBe(4)
  })
  it('an absent judge is not expected', () => {
    expect(computeFinaleResults(defaultFinaleConfig(), judges, ['g4'], [], [], []).expected).toBe(30)
  })
})

describe('validator note and caps', () => {
  it('a note is ready only with a label and two non-empty lines', () => {
    expect(noteReady(note('f1', 'verified'))).toBe(true)
    expect(noteReady(note('f1', null))).toBe(false)
    expect(noteReady(note('f1', 'partly', { lines: ['x', ' '] }))).toBe(false)
  })
  it('capOf: Verified and no label have no cap; Partly caps B1 and B2 at 3, Not verified at 2; other criteria are never capped', () => {
    const c = defaultFinaleConfig()
    expect(capOf(c, 'b1', 'verified')).toBe(4)
    expect(capOf(c, 'b1', null)).toBe(4)
    expect(capOf(c, 'b1', 'partly')).toBe(3)
    expect(capOf(c, 'b2', 'not_verified')).toBe(2)
    expect(capOf(c, 'b3', 'not_verified')).toBe(4)
  })
  it('applies the cap to each score before averaging and keeps the uncapped total next to it', () => {
    const c = defaultFinaleConfig()
    const s = all(c, 'f1', 4)
    const none = computeFinaleResults(c, judges, [], s, [note('f1', 'verified')], []).rows.find((r) => r.teamId === 'f1')!
    const partly = computeFinaleResults(c, judges, [], s, [note('f1', 'partly')], []).rows.find((r) => r.teamId === 'f1')!
    const notv = computeFinaleResults(c, judges, [], s, [note('f1', 'not_verified')], []).rows.find((r) => r.teamId === 'f1')!
    expect(none.total).toBeCloseTo(4)
    expect(none.capNote).toBe('')
    expect(partly.avg.b1).toBe(3)
    expect(partly.avg.b2).toBe(3)
    expect(partly.avg.a1).toBe(4)
    expect(partly.rawAvg.b1).toBe(4)
    expect(partly.total).toBeCloseTo(3.75)
    expect(partly.uncappedTotal).toBeCloseTo(4)
    expect(partly.capNote).toBe('Partly verified: B1 max 3, B2 max 3')
    expect(notv.avg.b1).toBe(2)
    expect(notv.total).toBeCloseTo(4 - 2 * (25 / 100))
  })
  it('does not cap a score that is already at or under the cap', () => {
    const c = defaultFinaleConfig()
    const r = computeFinaleResults(c, judges, [], all(c, 'f1', 2), [note('f1', 'not_verified')], []).rows.find((x) => x.teamId === 'f1')!
    expect(r.capNote).toBe('')
    expect(r.total).toBeCloseTo(2)
  })
  it('lists teams without a complete note, and ignores an incomplete one', () => {
    const c = defaultFinaleConfig()
    const r = computeFinaleResults(c, judges, [], [], [note('f1', 'verified'), note('f2', null)], [])
    expect(r.notesMissing).not.toContain('f1')
    expect(r.notesMissing).toContain('f2')
    expect(r.notesMissing).toHaveLength(9)
  })
  it('judges see the strictest complete note per team (a later lenient note does not replace it), and the board flags the difference', () => {
    const notes = [note('f1', 'partly', { updatedAt: '2026-12-18T09:00:00Z' }), note('f1', 'verified', { judgeId: 'andrian', updatedAt: '2026-12-18T10:00:00Z' }), note('f1', null, { updatedAt: '2026-12-18T11:00:00Z' }), note('f2', null)]
    expect(latestReady(notes, 'f1')?.label).toBe('partly')
    expect(computeFinaleResults(defaultFinaleConfig(), judges, [], [], notes, []).labelsDiffer).toEqual(['f1'])
    expect(validatorFacts(notes)).toEqual([{ teamId: 'f1', label: 'partly', lines: ['Day-1 note matches.', 'Commit at lock shows the change.'] }])
  })
})

describe('ranking and tie-break', () => {
  it('breaks a tie by A1, then B1, then the operator order', () => {
    const c = flat()
    // f1 and f2 tie on total; f1 higher on A1 (+1) and lower on A2 (-1).
    const s = [...all(c, 'f1', 3, { a1: 4, a2: 2 }), ...all(c, 'f2', 3), ...all(c, 'f3', 3)]
    const r = computeFinaleResults(c, judges, [], s, [], [])
    expect(r.rows.find((x) => x.teamId === 'f1')?.rank).toBe(1)
    expect(r.rows.find((x) => x.teamId === 'f1')?.tieNote).toBe('a1')
    expect(r.rows.find((x) => x.teamId === 'f2')?.tieNote).toBe('unresolved')
    expect(r.unresolvedTies).toBe(1)
    const manual = computeFinaleResults(c, judges, [], s, [], ['f3', 'f2'])
    expect(manual.rows.find((x) => x.teamId === 'f3')?.rank).toBe(2)
    expect(manual.rows.find((x) => x.teamId === 'f2')?.rank).toBe(3)
    expect(manual.unresolvedTies).toBe(0)
    // B1 decides when A1 is equal.
    const b = computeFinaleResults(c, judges, [], [...all(c, 'f1', 3, { b1: 4, b2: 2 }), ...all(c, 'f2', 3)], [], [])
    expect(b.rows.find((x) => x.teamId === 'f1')?.rank).toBe(1)
    expect(b.rows.find((x) => x.teamId === 'f1')?.tieNote).toBe('b1')
  })
})

describe('backup video', () => {
  it('shows a Live demo cap hint for the operator but never applies it', () => {
    const c = defaultFinaleConfig()
    const s = all(c, 'f1', 4).map((x, i) => (i === 0 ? { ...x, backupVideo: true } : x))
    const r = computeFinaleResults(c, judges, [], s, [], []).rows.find((x) => x.teamId === 'f1')!
    expect(r.demoCapNote).toMatch(/1 judge used the backup video.*A1 Live demo.* at 2/)
    expect(r.avg.a1).toBe(4)
  })
})

describe('CSV', () => {
  it('writes the leaderboard with label and cap, and neutralises formulas', () => {
    const c = defaultFinaleConfig()
    const notes = [note('f1', 'partly', { lines: ['=cmd()', 'ok'] })]
    const res = computeFinaleResults(c, judges, [], all(c, 'f1', 4), notes, [])
    const csv = leaderboardCsv(c, res, notes)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('Partly verified')
    expect(csv).toContain('MISSING')
    expect(csv).toContain("'=cmd()")
  })
  it('writes the judge sheets', () => {
    const c = defaultFinaleConfig()
    expect(sheetsCsv(c, judges, all(c, 'f1', 3))).toContain('A1 Live demo')
  })
})

describe('excluded judge (conflict of interest)', () => {
  // g1 is harsh (1) and g2-g4 give 3, on every team: the fair average is 2.5 for all teams.
  const four = (c: FinaleConfig) => c.finalists.slice(0, 4).map((f) => f.id)
  const sheetsFor = (c: FinaleConfig, teams: string[]) => teams.flatMap((t) => [sheet(c, 'g1', t, 1), ...['g2', 'g3', 'g4'].map((j) => sheet(c, j, t, 3))])
  const cfg = () => { const c = flat(); return { ...c, finalists: c.finalists.slice(0, 4), excluded: [{ judgeId: 'g1', teamId: 'f1' }] } }
  it('skips the pair in expected, provisional and done; flags the team; others unaffected', () => {
    const c = cfg()
    const res = computeFinaleResults(c, judges, [], sheetsFor(c, four(c)).filter((s) => !(s.judgeId === 'g1' && s.teamId === 'f1')), [], [])
    expect(res.expected).toBe(15)
    expect(res.submitted).toBe(15)
    expect(res.provisional).toBe(false)
    const f1 = res.rows.find((r) => r.teamId === 'f1')!
    expect(f1.judgeFlag).toBe('3 judges')
    expect(f1.excludedJudges).toEqual(['G1'])
    expect(f1.judgesExpected).toBe(3)
    expect(f1.judgesDone).toBe(3)
    expect(res.rows.filter((r) => r.teamId !== 'f1').every((r) => r.judgeFlag === '' && r.judgesExpected === 4)).toBe(true)
  })
  it('averages the flagged team over the other judges, centered, so a missing harsh judge does not lift it', () => {
    const c = cfg()
    const res = computeFinaleResults(c, judges, [], sheetsFor(c, four(c)), [], [])  // g1 also submitted f1: that sheet is ignored
    const avg = (id: string) => res.rows.find((r) => r.teamId === id)!.avg.a1
    expect(res.expected).toBe(15)
    expect(avg('f1')).toBeCloseTo(2.5)
    expect(avg('f2')).toBeCloseTo(2.5)
    expect(res.rows.find((r) => r.teamId === 'f1')!.judgesDone).toBe(3)
  })
  it('the validator cap still applies to the centered average', () => {
    const c = cfg()
    const res = computeFinaleResults(c, judges, [], sheetsFor(c, four(c)), [note('f1', 'not_verified')], [])
    expect(res.rows.find((r) => r.teamId === 'f1')!.avg.b1).toBeCloseTo(2)
  })
  it('validates the pairs and hides them from judges', () => {
    const c = { ...defaultFinaleConfig(), excluded: [{ judgeId: 'g1', teamId: 'f1' }] }
    expect(validateFinaleConfig(c).config?.excluded).toEqual([{ judgeId: 'g1', teamId: 'f1' }])
    expect(validateFinaleConfig({ ...c, excluded: [{ judgeId: 'g1', teamId: 'nope' }] }).errors.join('|')).toMatch(/excluded\[0\]\.teamId/)
    expect(JSON.stringify(judgeView(c))).not.toMatch(/excluded|g1/)
  })
})
