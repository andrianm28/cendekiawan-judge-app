import { describe, expect, it } from 'vitest'
import { defaultFinaleConfig, judgeView, scoringChanged, validateFinaleConfig } from './config'
import { combineCriterion, computeFinaleResults, criteriaOf, evidenceFacts, isComplete, leaderboardCsv, sheetsCsv, weightedTotal } from './score'
import type { FinaleConfig, FinaleJudge, Level, ProgressEvidence, SheetRecord } from './types'
import { emptySide } from './types'

const judges: FinaleJudge[] = [
  { id: 'g1', name: 'G1', title: '', affiliation: '', group: 'general' },
  { id: 'g2', name: 'G2', title: '', affiliation: '', group: 'general' },
  { id: 'ariel', name: 'Ariel Yip', title: '', affiliation: '', group: 'technical' },
  { id: 'andrian', name: 'Andrian', title: '', affiliation: '', group: 'technical' },
]
const cfg = (over: Partial<FinaleConfig> = {}): FinaleConfig => ({ ...defaultFinaleConfig(), ...over })
/** Equal weights: keeps the arithmetic of the combination and tie tests easy to read. */
const flat = (over: Partial<FinaleConfig> = {}): FinaleConfig => { const d = defaultFinaleConfig(); return { ...d, criteria: d.criteria.map((x) => ({ ...x, weight: 1 })), ...over } }

/** A submitted sheet where every criterion of the judge's group has `level`, and `over` overrides single criteria. */
function sheet(c: FinaleConfig, judgeId: string, teamId: string, level: Level, over: Record<string, Level> = {}): SheetRecord {
  const j = [...judges, { id: 'kiro', group: 'technical' as const }].find((x) => x.id === judgeId)!
  const s = Object.fromEntries(criteriaOf(c, j.group).map((x) => [x.key, level])) as SheetRecord['sheet']
  return { judgeId, teamId, sheet: { ...s, ...over }, note: '', backupVideo: false, status: 'submitted', version: 1, updatedAt: '2026-12-18T10:00:00Z' }
}
const ev = (teamId: string, judgeId: string, rating: Level | null, extra: Partial<ProgressEvidence> = {}): ProgressEvidence => ({
  teamId, judgeId, baseline: emptySide(), final: emptySide(), rating, comment: '', coachedClosely: false, version: 1, updatedAt: '2026-12-18T09:00:00Z', ...extra,
})

describe('default configuration', () => {
  it('uses the scoring package: no placeholder text, the recommended weights add up to 100, Live Demo and Progress weigh most', () => {
    const c = defaultFinaleConfig()
    expect(c.criteria.every((x) => Object.values(x.levels).every((t) => t.length > 5 && !/TODO/.test(t)))).toBe(true)
    expect(c.criteria.reduce((a, x) => a + x.weight, 0)).toBe(100)
    const w = Object.fromEntries(c.criteria.map((x) => [x.key, x.weight]))
    expect(w).toMatchObject({ live_demo: 17, progress: 12, d1: 15, v2: 14, v4: 4 })
    expect(c.tieBreak).toEqual(['live_demo', 'progress', 'manual'])
    expect(c.severity).toEqual({ centering: 'off' })
    expect(c.aiJudge).toEqual({ mode: 'equal' })
  })
  it('has 10 criteria: 5 from Round 1 (two of them merged) and 5 new (Clear pitch and Stage delivery are one), and validates', () => {
    const c = defaultFinaleConfig()
    expect(c.criteria).toHaveLength(10)
    expect(c.criteria.filter((x) => x.origin === 'round1')).toHaveLength(5)
    expect(c.criteria.map((x) => x.key)).not.toContain('v1')
    expect(c.criteria.map((x) => x.key)).not.toContain('d4')
    expect(c.criteria.map((x) => x.key)).not.toContain('d5')
    expect(c.criteria.map((x) => x.key)).not.toContain('stage_delivery')
    expect(c.criteria.find((x) => x.key === 'd1')?.name).toBe('Real problem and clear impact')
    expect(c.criteria.find((x) => x.key === 'v2')?.name).toBe('Easy to use and usable in real life')
    expect(c.criteria.filter((x) => x.origin === 'new').map((x) => x.name)).toEqual(['Pitch and delivery', 'Live demo', 'Progress since Round 1', 'Responsible AI and safety', 'Technical depth on AWS'])
    expect(validateFinaleConfig(c).errors).toEqual([])
  })
  it('gives general judges the 8 agreed criteria and technical judges the 5 agreed criteria', () => {
    const c = defaultFinaleConfig()
    expect(criteriaOf(c, 'general').map((x) => x.key)).toEqual(['d1', 'd3', 'v2', 'v4', 'pitch_delivery', 'live_demo', 'progress', 'responsible_ai'].sort((a, b) => c.criteria.findIndex((x) => x.key === a) - c.criteria.findIndex((x) => x.key === b)))
    expect(criteriaOf(c, 'technical').map((x) => x.name)).toEqual(['Built on AWS', 'Live demo', 'Progress since Round 1', 'Responsible AI and safety', 'Technical depth on AWS'])
  })
  it('rejects bad subsets, shares, tie-break steps and duplicate orders', () => {
    const bad = { ...defaultFinaleConfig(), groups: { general: ['nope'], technical: [] }, combine: { mode: 'x', defaultShare: { general: 0, technical: 0 }, perCriterion: { zzz: { general: 1, technical: 1 } } }, tieBreak: ['nope'] }
    const e = validateFinaleConfig(bad).errors.join('|')
    expect(e).toMatch(/groups\.general\[0\]/)
    expect(e).toMatch(/groups\.technical/)
    expect(e).toMatch(/combine\.mode/)
    expect(e).toMatch(/combine\.defaultShare/)
    expect(e).toMatch(/combine\.perCriterion\.zzz/)
    expect(e).toMatch(/tieBreak\[0\]/)
    const dup = defaultFinaleConfig()
    dup.finalists[1].order = 1
    expect(validateFinaleConfig(dup).errors.join('|')).toMatch(/every order number/)
  })
  it('never puts weights, the combination rule or the progress mode in the judge view', () => {
    const v = JSON.stringify(judgeView(cfg({ criteria: cfg().criteria.map((x) => ({ ...x, weight: 7 })) }), 'technical'))
    expect(v).not.toMatch(/weight|combine|panel|pooled|evidenceShare|tieBreak|backupVideoCap/)
    expect(judgeView(cfg(), 'technical').criteria).toHaveLength(5)
    expect(judgeView(cfg(), 'general').criteria).toHaveLength(8)
  })
  it('flags scoring changes (criteria, weights, groups, combine, finalists) but not wording', () => {
    const a = cfg()
    expect(scoringChanged(a, { ...a, title: 'x' })).toBe(false)
    expect(scoringChanged(a, { ...a, combine: { ...a.combine, mode: 'panel' } })).toBe(true)
    expect(scoringChanged(a, { ...a, groups: { ...a.groups, technical: ['d2'] } })).toBe(true)
    expect(scoringChanged(a, { ...a, criteria: a.criteria.map((x, i) => (i ? x : { ...x, weight: 2 })) })).toBe(true)
  })
})

describe('subset completeness', () => {
  it('a different subset for the general judges (here 5 criteria) is a config change only', () => {
    const nine = ['d1', 'd3', 'v2', 'v4', 'live_demo']
    const c = cfg({ groups: { ...cfg().groups, general: nine } })
    expect(validateFinaleConfig(c).errors).toEqual([])
    expect(criteriaOf(c, 'general')).toHaveLength(5)
    expect(isComplete(c, 'general', Object.fromEntries(nine.map((k) => [k, 3])))).toBe(true)
    // a criterion nobody in the group scores is simply the other group's average
    expect(combineCriterion(c, 'd2', { general: [], technical: [4, 2] })).toBe(3)
  })
  it('a technical judge is complete with 5 criteria, a general judge needs all 8', () => {
    const c = cfg()
    const five = Object.fromEntries(criteriaOf(c, 'technical').map((x) => [x.key, 3])) as Record<string, Level>
    expect(isComplete(c, 'technical', five)).toBe(true)
    expect(isComplete(c, 'general', five)).toBe(false)
    expect(isComplete(c, 'technical', { ...five, tech_depth: undefined })).toBe(false)
  })
})

describe('combining the two groups', () => {
  const two = { general: [4, 4], technical: [2] }
  it('pooled: every score counts equally (a criterion only the general group scores is just their mean)', () => {
    const c = cfg()
    expect(combineCriterion(c, 'tech_depth', two)).toBeCloseTo(10 / 3)
    expect(combineCriterion(c, 'd1', { general: [3, 1], technical: [] })).toBe(2)
    expect(combineCriterion(c, 'd1', { general: [], technical: [] })).toBeNull()
  })
  it('Progress and Responsible AI are pooled over all judges: 5 general stage scores and 2 technical ratings, one vote each', () => {
    expect(combineCriterion(cfg(), 'progress', { general: [2, 2, 2, 2, 2], technical: [4, 4] })).toBeCloseTo(18 / 7)
    expect(combineCriterion(cfg(), 'responsible_ai', { general: [3, 3, 3, 3, 3], technical: [1, 1] })).toBeCloseTo(17 / 7)
  })
  it('panel: each group average gets its share, per criterion or the default', () => {
    const c = cfg({ combine: { mode: 'panel', defaultShare: { general: 0.5, technical: 0.5 }, perCriterion: { tech_depth: { general: 1, technical: 3 } } } })
    expect(combineCriterion(c, 'live_demo', two)).toBe(3) // (4 + 2) / 2
    expect(combineCriterion(c, 'tech_depth', two)).toBe(2.5) // (1*4 + 3*2) / 4
    expect(combineCriterion(c, 'tech_depth', { general: [4], technical: [] })).toBe(4) // a group with no score drops out
    expect(combineCriterion(c, 'tech_depth', { general: [], technical: [2] })).toBe(2)
  })
  it('weighted total uses the internal weights and skips blanks', () => {
    const cr = cfg().criteria.slice(0, 2).map((x, i) => ({ ...x, weight: i ? 3 : 1 }))
    expect(weightedTotal(cr, (k) => (k === cr[0].key ? 4 : 2))).toBe(2.5)
    expect(weightedTotal(cr, (k) => (k === cr[0].key ? 4 : null))).toBe(4)
    expect(weightedTotal(cr, () => null)).toBeNull()
  })
})

describe('results', () => {
  const full = (c: FinaleConfig, teamId: string, g: Level, t: Level, over: Record<string, Level> = {}) => [
    sheet(c, 'g1', teamId, g), sheet(c, 'g2', teamId, g), sheet(c, 'ariel', teamId, t, over), sheet(c, 'andrian', teamId, t, over),
  ]

  it('shows both groups side by side and a pooled total', () => {
    const c = cfg()
    const [r] = computeFinaleResults(c, judges, [], full(c, 'f1', 4, 2), [], []).rows
    expect(r.teamId).toBe('f1')
    expect(r.groupAvg.general.d1).toBe(4)
    expect(r.groupAvg.technical.d1).toBeNull() // technical judges do not score Real problem
    expect(r.groupAvg.technical.tech_depth).toBe(2)
    expect(r.groupAvg.general.tech_depth).toBeNull() // general judges do not score technical depth
    expect(r.avg.d1).toBe(4)
    expect(r.avg.tech_depth).toBe(2)
    expect(r.avg.live_demo).toBeCloseTo(3) // the one shared criterion, pooled (4+4+2+2)/4
    expect(r.groupTotal.general).toBe(4)
    expect(r.groupTotal.technical).toBe(2)
    expect(r.groupDone).toEqual({ general: 2, technical: 2 })
  })

  it('panel mode changes the total; pooled and panel differ when the groups are of different size', () => {
    const base = full(cfg(), 'f1', 4, 2)
    const pooled = computeFinaleResults(cfg(), judges, [], base, [], []).rows[0].total!
    const panel = computeFinaleResults(cfg({ combine: { mode: 'panel', defaultShare: { general: 1, technical: 1 }, perCriterion: {} } }), judges, [], base, [], []).rows[0].total!
    expect(pooled).toBeCloseTo(panel) // two and two judges: equal either way
    const lone = base.filter((s) => s.judgeId !== 'andrian' && s.judgeId !== 'g2') // 1 general (4), 1 technical (2)
    const p1 = computeFinaleResults(cfg(), judges, [], lone, [], []).rows[0].avg.live_demo!
    expect(p1).toBe(3)
    const heavy = cfg({ combine: { mode: 'panel', defaultShare: { general: 1, technical: 3 }, perCriterion: {} } })
    expect(computeFinaleResults(heavy, judges, [], lone, [], []).rows[0].avg.live_demo).toBe(2.5)
  })

  it('counts only submitted sheets and flags provisional until every active judge submitted every finalist', () => {
    const c = cfg()
    const all = c.finalists.flatMap((f) => full(c, f.id, 3, 3))
    expect(computeFinaleResults(c, judges, [], all, [], []).provisional).toBe(false)
    const missing = all.slice(1)
    const r = computeFinaleResults(c, judges, [], missing, [], [])
    expect(r.provisional).toBe(true)
    expect(r.expected - r.submitted).toBe(1)
    const draft = all.map((s, i) => (i === 0 ? { ...s, status: 'draft' as const } : s))
    expect(computeFinaleResults(c, judges, [], draft, [], []).provisional).toBe(true)
    // an absent judge is not expected
    const noAriel = all.filter((s) => s.judgeId !== 'ariel')
    expect(computeFinaleResults(c, judges, ['ariel'], noAriel, [], []).provisional).toBe(false)
  })

  it('evidence-only keeps the Progress criterion as the judges scored it; weighted-share blends the technical ratings in', () => {
    const c = cfg()
    const s = full(c, 'f1', 3, 3)
    const evidence = [ev('f1', 'ariel', 4), ev('f1', 'andrian', 2, { coachedClosely: true })]
    const only = computeFinaleResults(c, judges, [], s, evidence, []).rows[0]
    expect(only.avg.progress).toBe(3)
    expect(only.progressSource).toBe('judges')
    expect(only.assessorRating).toBe(3)
    expect(only.coachedClosely).toBe(true)
    const w = computeFinaleResults(cfg({ progress: { mode: 'weighted', evidenceShare: 0.5 } }), judges, [], s, [ev('f1', 'ariel', 4), ev('f1', 'andrian', 4)], []).rows[0]
    expect(w.avg.progress).toBe(3.5)
    expect(w.progressSource).toBe('blend')
    expect(w.progressJudges).toBe(3)
    const noRating = computeFinaleResults(cfg({ progress: { mode: 'weighted', evidenceShare: 0.5 } }), judges, [], s, [ev('f1', 'ariel', null)], []).rows[0]
    expect(noRating.avg.progress).toBe(3)
    expect(noRating.progressSource).toBe('judges')
  })

  const tie = (over: Partial<FinaleConfig> = {}) => flat({ finalists: cfg().finalists.slice(0, 3), ...over })
  /** f1 and f2 get the same total; f2 has the higher Live Demo / Progress by swapping with another criterion. */
  const tied = (c: FinaleConfig, demo: [Level, Level], prog: [Level, Level]) => [
    ...['g1'].flatMap((g) => [sheet(c, g, 'f1', 3, { live_demo: demo[0], d1: 3, progress: prog[0] }), sheet(c, g, 'f2', 3, { live_demo: demo[1], d1: 3, progress: prog[1] })]),
    sheet(c, 'g1', 'f3', 1),
  ]
  it('ties are flagged and broken by highest Live Demo, then Progress, then the operator order', () => {
    // f1: demo 4, d1 2 ; f2: demo 2, d1 4 -> equal totals, f1 wins on Live Demo
    const c = tie()
    const a = [sheet(c, 'g1', 'f1', 3, { live_demo: 4, d1: 2 }), sheet(c, 'g1', 'f2', 3, { live_demo: 2, d1: 4 }), sheet(c, 'g1', 'f3', 1)]
    const r = computeFinaleResults(c, judges, [], a, [], []).rows
    expect(r.map((x) => [x.teamId, x.rank, x.tied, x.tieNote])).toEqual([['f1', 1, true, 'live_demo'], ['f2', 2, true, 'live_demo'], ['f3', 3, false, '']])
    // same Live Demo, different Progress
    const b = [sheet(c, 'g1', 'f1', 3, { progress: 2, d1: 4 }), sheet(c, 'g1', 'f2', 3, { progress: 4, d1: 2 }), sheet(c, 'g1', 'f3', 1)]
    const rb = computeFinaleResults(c, judges, [], b, [], []).rows
    expect(rb.map((x) => [x.teamId, x.rank, x.tieNote])).toEqual([['f2', 1, 'progress'], ['f1', 2, 'progress'], ['f3', 3, '']])
    // identical: unresolved until the operator orders them
    const d = tied(c, [3, 3], [3, 3])
    const rd = computeFinaleResults(c, judges, [], d, [], []).rows
    expect(rd.slice(0, 2).map((x) => [x.rank, x.tieNote])).toEqual([[1, 'unresolved'], [1, 'unresolved']])
    expect(computeFinaleResults(c, judges, [], d, [], []).unresolvedTies).toBe(1)
    const rm = computeFinaleResults(c, judges, [], d, [], ['f2', 'f1'])
    expect(rm.rows.map((x) => [x.teamId, x.rank])).toEqual([['f2', 1], ['f1', 2], ['f3', 3]])
    expect(rm.unresolvedTies).toBe(0)
  })
  it('the default rule is Live Demo, then Progress, then the operator order (the judges\' top-3 tally); a criterion can still be added', () => {
    expect(tie().tieBreak).toEqual(['live_demo', 'progress', 'manual'])
    const c = tie({ tieBreak: ['live_demo', 'progress', 'd1', 'manual'] })
    const a = [sheet(c, 'g1', 'f1', 3, { d1: 4, d3: 2 }), sheet(c, 'g1', 'f2', 3, { d1: 2, d3: 4 }), sheet(c, 'g1', 'f3', 1)]
    const r = computeFinaleResults(c, judges, [], a, [], []).rows
    expect(r.map((x) => [x.teamId, x.rank, x.tieNote])).toEqual([['f1', 1, 'd1'], ['f2', 2, 'd1'], ['f3', 3, '']])
  })
  it('the tie-break rule is configurable', () => {
    const c = tie({ tieBreak: ['progress', 'manual'] })
    const a = [sheet(c, 'g1', 'f1', 3, { live_demo: 4, progress: 2, d1: 3 }), sheet(c, 'g1', 'f2', 3, { live_demo: 2, progress: 4, d1: 3 }), sheet(c, 'g1', 'f3', 1)]
    expect(computeFinaleResults(c, judges, [], a, [], []).rows[0].teamId).toBe('f2')
  })
  it('flags a backup video for the operator and never changes the score by itself', () => {
    const c = tie()
    const s = [{ ...sheet(c, 'g1', 'f1', 4), backupVideo: true }, sheet(c, 'g1', 'f2', 4)]
    const r = computeFinaleResults(c, judges, [], s, [], []).rows
    const f1 = r.find((x) => x.teamId === 'f1')!
    expect(f1.backupVideoJudges).toBe(1)
    expect(f1.demoCapNote).toMatch(/capping Live demo at 2/)
    expect(f1.total).toBe(4)
  })
})

describe('evidence facts and CSV', () => {
  it('facts carry no rating, comment or coached flag', () => {
    const f = evidenceFacts([ev('f1', 'ariel', 4, { comment: 'secret', coachedClosely: true })])
    expect(JSON.stringify(f)).not.toMatch(/secret|rating|coached|comment|ariel/)
    expect(f[0].teamId).toBe('f1')
  })
  it('exports Excel-friendly CSV: BOM, CRLF, quoting, no formula injection, both groups', () => {
    const c = cfg()
    const s = [{ ...sheet(c, 'g1', 'f1', 3), note: '=HYPERLINK("x"),"hi"' }, sheet(c, 'ariel', 'f1', 2)]
    const res = computeFinaleResults(c, judges, [], s, [ev('f1', 'ariel', 3, { comment: 'good' })], [])
    const lb = leaderboardCsv(c, res, [ev('f1', 'ariel', 3, { comment: 'good' })])
    expect(lb.startsWith('\uFEFF')).toBe(true)
    expect(lb).toMatch(/\r\n/)
    expect(lb).toMatch(/PROVISIONAL/)
    expect(lb).toMatch(/General judges total,Technical judges total/)
    expect(lb).toMatch(/ariel: good/)
    const sh = sheetsCsv(c, judges, s)
    expect(sh).toMatch(/"'=HYPERLINK\(""x""\),""hi"""/)
    expect(sh).toMatch(/G1,general,submitted/)
    expect(sh).toMatch(/Ariel Yip,technical,submitted/)
  })
})

const tech3: FinaleJudge[] = [...judges, { id: 'kiro', name: 'Kiro', title: '', affiliation: '', group: 'technical', ai: true }]

describe('judge severity centering', () => {
  const two = (n: Level, m: Level) => [1, 2, 3].flatMap((i) => [sheet(flat(), 'g1', `f${i}`, n, i === 1 ? { d1: 4 as Level } : {}), sheet(flat(), 'g2', `f${i}`, m, i === 2 ? { d1: 4 as Level } : {})])
  it('off by default: the pooled raw total is used', () => {
    const c = flat({ finalists: flat().finalists.slice(0, 3) })
    const r = computeFinaleResults(c, judges, [], two(3, 1), [], [])
    expect(r.centering).toBe('off')
    expect(r.rows[0].total).toBe(r.rows[0].rawTotal)
  })
  it('judge: offsets are one level apart for a harsh and a kind judge, and the raw total and rank are kept for comparison', () => {
    const c = flat({ finalists: flat().finalists.slice(0, 3), severity: { centering: 'judge' } })
    const r = computeFinaleResults(c, judges, [], two(3, 1), [], [])
    expect(r.centering).toBe('judge')
    const off = r.offsets.map((o) => o.offset).sort((x, y) => x - y)
    expect(off[0]).toBeCloseTo(-off[1], 6)
    expect(off[1]).toBeGreaterThan(0.9) // the kind judge sits about one level above the harsh one
    const f1 = r.rows.find((x) => x.teamId === 'f1')!
    // with two equal judges the offsets cancel in the pooled mean; the raw total and rank are still reported next to it
    expect(f1.total).toBeCloseTo(f1.rawTotal as number, 6)
    expect(r.rows.every((x) => x.rawTotal !== null && x.rawRank !== null)).toBe(true)
  })
  it('a judge who did not submit every team gets no offset (no partial data)', () => {
    const c = flat({ finalists: flat().finalists.slice(0, 3), severity: { centering: 'judge' } })
    const r = computeFinaleResults(c, judges, [], two(3, 1).filter((s) => !(s.judgeId === 'g2' && s.teamId === 'f3')), [], [])
    expect(r.offsets).toEqual([])
  })
  it('validates and counts as a scoring change', () => {
    expect(validateFinaleConfig({ ...defaultFinaleConfig(), severity: { centering: 'zscore' } }).errors).toContain('severity.centering: off or judge')
    expect(scoringChanged(defaultFinaleConfig(), { ...defaultFinaleConfig(), severity: { centering: 'judge' } })).toBe(true)
  })
})

describe('the AI technical judge (Kiro)', () => {
  const c0 = () => flat({ finalists: flat().finalists.slice(0, 2) })
  const sheets = (c: FinaleConfig) => [
    sheet(c, 'ariel', 'f1', 3), sheet(c, 'andrian', 'f1', 3), sheet(c, 'kiro', 'f1', 1),
    sheet(c, 'ariel', 'f2', 3), sheet(c, 'andrian', 'f2', 3), sheet(c, 'kiro', 'f2', 3),
  ]
  it('equal (default): Kiro counts like the human technical judges', () => {
    const c = c0()
    const r = computeFinaleResults(c, tech3, [], sheets(c), [], [])
    expect(r.aiAdvisory).toBe(false)
    expect(r.rows.find((x) => x.teamId === 'f1')!.groupAvg.technical.tech_depth).toBeCloseTo((3 + 3 + 1) / 3)
  })
  it('advisory: Kiro changes no average, total or rank, but its disagreement is still flagged', () => {
    const c = { ...c0(), aiJudge: { mode: 'advisory' as const } }
    const r = computeFinaleResults(c, tech3, [], sheets(c), [], [])
    const f1 = r.rows.find((x) => x.teamId === 'f1')!
    expect(r.aiAdvisory).toBe(true)
    expect(f1.groupAvg.technical.tech_depth).toBe(3)
    expect(f1.judgesExpected).toBe(judges.length) // Kiro is not an expected judge
    expect(f1.disagreements.some((d) => d.startsWith('Technical depth on AWS'))).toBe(true)
    // the same human sheets give the same result with and without Kiro's sheets
    const without = computeFinaleResults(c, judges, [], sheets(c).filter((s) => s.judgeId !== 'kiro'), [], [])
    expect(f1.total).toBe(without.rows.find((x) => x.teamId === 'f1')!.total)
  })
  it('flags 2+ levels between any two technical judges (and on the evidence rating), not 1 level', () => {
    const c = c0()
    const near = [sheet(c, 'ariel', 'f1', 3), sheet(c, 'andrian', 'f1', 4), sheet(c, 'kiro', 'f1', 3)]
    expect(computeFinaleResults(c, tech3, [], near, [], []).rows.find((x) => x.teamId === 'f1')!.disagreements).toEqual([])
    const far = computeFinaleResults(c, tech3, [], sheets(c), [ev('f1', 'ariel', 4), ev('f1', 'kiro', 2)], [])
    expect(far.rows.find((x) => x.teamId === 'f1')!.disagreements).toContain('Progress evidence rating: 2 to 4')
  })
  it('the sheets CSV marks the AI judge and carries its reasons', () => {
    const c = c0()
    const s = { ...sheet(c, 'kiro', 'f1', 3), reasons: { tech_depth: 'Lock record matches the diagram' } }
    const out = sheetsCsv(c, tech3, [s])
    expect(out).toContain('technical (AI)')
    expect(out).toContain('Technical depth on AWS: Lock record matches the diagram')
  })
})
