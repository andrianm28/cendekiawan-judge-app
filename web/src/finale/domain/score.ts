// Finale scoring: completeness, per-criterion averages, weighted total, ranking with tie-break, provisional flag,
// the evidence facts judges may see, and the CSV exports. Pure, shared by the API and the web app.
import type { EvidenceFacts, FinaleConfig, FinaleCriterion, Finalist, FinaleJudge, JudgeGroup, Level, PartialSheet, ProgressEvidence, SheetRecord } from './types'

const EPS = 1e-6
const same = (a: number, b: number) => Math.abs(a - b) < EPS

export const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3 || v === 4
/** The criteria one judge scores: their group's subset, in rubric order. */
export const criteriaOf = (c: FinaleConfig, group: JudgeGroup): FinaleCriterion[] => c.criteria.filter((x) => c.groups[group].includes(x.key))
export const scoredCount = (c: FinaleConfig, group: JudgeGroup, sheet: PartialSheet) => criteriaOf(c, group).filter((x) => isLevel(sheet[x.key])).length
export const isComplete = (c: FinaleConfig, group: JudgeGroup, sheet: PartialSheet) => scoredCount(c, group, sheet) === criteriaOf(c, group).length

/**
 * Combine the two groups' averages for one criterion.
 * pooled: mean of every score given (a criterion only one group scores is just that group's mean).
 * panel: share-weighted mean of the group averages; a group with no score yet drops out.
 */
export function combineCriterion(c: FinaleConfig, key: string, scores: Record<JudgeGroup, number[]>): number | null {
  const g = mean(scores.general), t = mean(scores.technical)
  if (c.combine.mode === 'pooled') return mean([...scores.general, ...scores.technical])
  if (g === null) return t
  if (t === null) return g
  const sh = c.combine.perCriterion[key] ?? c.combine.defaultShare
  return (sh.general * g + sh.technical * t) / (sh.general + sh.technical)
}

/** Weighted mean of the criterion values (1-4), skipping blanks. null when nothing is scored. */
export function weightedTotal(criteria: FinaleCriterion[], value: (key: string) => number | null): number | null {
  let sum = 0, w = 0
  for (const x of criteria) {
    const v = value(x.key)
    if (v !== null) { sum += x.weight * v; w += x.weight }
  }
  return w > 0 ? sum / w : null
}

export interface TeamResult {
  teamId: string
  teamName: string
  appName: string
  university: string
  order: number
  rank: number | null
  judgesDone: number
  judgesExpected: number
  /** Combined average per criterion key (Progress is the value used in the total, see progressSource). */
  avg: Record<string, number | null>
  /** Each group's own average per criterion, for the operator's side-by-side view. */
  groupAvg: Record<JudgeGroup, Record<string, number | null>>
  groupTotal: Record<JudgeGroup, number | null>
  groupDone: Record<JudgeGroup, number>
  groupExpected: Record<JudgeGroup, number>
  /** Judges' own average on the Progress criterion, before any evidence-rating share. */
  progressJudges: number | null
  /** Mean of the technical judges' Progress Evidence ratings; null when none. */
  assessorRating: number | null
  progressSource: 'judges' | 'blend' | 'none'
  /** Weighted total, 1 to 4 (centered when the severity option is on). */
  total: number | null
  /** The same total and rank with no severity centering, so the chair can compare both. */
  rawTotal: number | null
  rawRank: number | null
  /** 100 x total / 4. */
  percent: number | null
  tied: boolean
  /** Tie-break steps that were needed, e.g. "live_demo", or 'unresolved'. */
  tieNote: string
  backupVideoJudges: number
  /** Operator-only: at least one technical judge flagged the team as coached closely. */
  coachedClosely: boolean
  /** Operator-only: the Live Demo cap the operator may apply, set only when judges ticked the backup video. */
  demoCapNote: string
  /** Operator-only: criteria (and the Progress evidence rating) where two technical judges (the AI judge too, if there is one) are 2 or more levels apart. For the calibration. */
  disagreements: string[]
}

export interface FinaleResults {
  provisional: boolean
  submitted: number
  expected: number
  rows: TeamResult[]
  /** Average per criterion across all teams. */
  criterionAvg: Record<string, number | null>
  unresolvedTies: number
  /** Severity setting used, and each judge's level offset (their mean total minus their group's mean; 0 when not enough data). */
  centering: 'off' | 'judge'
  /** The AI judge is advisory: its sheets and ratings are left out of every number above. */
  aiAdvisory: boolean
  offsets: { judgeId: string; offset: number }[]
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/**
 * Judge severity offsets. Only a judge who submitted every team counts, and a group needs 2 such judges, otherwise offsets are 0.
 * offset = the judge's mean weighted total over the teams minus the mean of those means in the judge's group.
 * Done within a group because the groups score different criteria, so their levels are not comparable.
 */
export function severityOffsets(c: FinaleConfig, judges: FinaleJudge[], absent: string[], sheets: SheetRecord[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const g of ['general', 'technical'] as JudgeGroup[]) {
    const crit = criteriaOf(c, g)
    const means: [string, number][] = []
    for (const j of judges.filter((x) => x.group === g && !absent.includes(x.id))) {
      const mine = sheets.filter((s) => s.judgeId === j.id && s.status === 'submitted')
      const totals = c.finalists.map((f) => { const sh = mine.find((s) => s.teamId === f.id); return sh ? weightedTotal(crit, (k) => (isLevel(sh.sheet[k]) ? (sh.sheet[k] as number) : null)) : null })
      if (totals.some((t) => t === null)) continue
      means.push([j.id, (totals as number[]).reduce((a, b) => a + b, 0) / totals.length])
    }
    if (means.length < 2) continue
    const grand = means.reduce((a, [, m]) => a + m, 0) / means.length
    means.forEach(([id, m]) => out.set(id, m - grand))
  }
  return out
}

export function computeFinaleResults(
  c: FinaleConfig, judges: FinaleJudge[], absent: string[], sheets: SheetRecord[], evidence: ProgressEvidence[], manualOrder: string[],
): FinaleResults {
  const adv = c.aiJudge.mode === 'advisory'
  const aiIds = new Set(judges.filter((j) => j.ai).map((j) => j.id))
  const counted = adv ? judges.filter((j) => !j.ai) : judges
  const cSheets = adv ? sheets.filter((s) => !aiIds.has(s.judgeId)) : sheets
  const cEvid = adv ? evidence.filter((e) => !aiIds.has(e.judgeId)) : evidence
  const raw = computeCore(c, counted, absent, cSheets, cEvid, manualOrder, new Map())
  // The disagreement flag always uses every technical judge, an advisory AI judge (if any) included.
  raw.rows.forEach((r) => { r.disagreements = disagreements(c, judges, sheets, evidence, r.teamId) })
  raw.aiAdvisory = adv
  if (c.severity.centering !== 'judge') return { ...raw, centering: 'off', offsets: [] }
  const offsets = severityOffsets(c, counted, absent, cSheets)
  const res = computeCore(c, counted, absent, cSheets, cEvid, manualOrder, offsets)
  res.aiAdvisory = adv
  const rawBy = new Map(raw.rows.map((r) => [r.teamId, r]))
  res.rows.forEach((r) => { const w = rawBy.get(r.teamId); r.rawTotal = w?.total ?? null; r.rawRank = w?.rank ?? null; r.disagreements = w?.disagreements ?? [] })
  return { ...res, centering: 'judge', offsets: [...offsets].map(([judgeId, offset]) => ({ judgeId, offset })) }
}

/** Where two technical judges (an AI judge too, if there is one, advisory or not) differ by 2 or more levels on a submitted criterion, or on the Progress evidence rating. */
export function disagreements(c: FinaleConfig, judges: FinaleJudge[], sheets: SheetRecord[], evidence: ProgressEvidence[], teamId: string): string[] {
  const tech = new Set(judges.filter((j) => j.group === 'technical').map((j) => j.id))
  const out: string[] = []
  const spread = (name: string, vals: number[]) => { if (vals.length > 1 && Math.max(...vals) - Math.min(...vals) >= 2) out.push(`${name}: ${Math.min(...vals)} to ${Math.max(...vals)}`) }
  const mine = sheets.filter((s) => s.teamId === teamId && s.status === 'submitted' && tech.has(s.judgeId))
  for (const x of criteriaOf(c, 'technical')) spread(x.name, mine.map((s) => s.sheet[x.key]).filter(isLevel))
  spread('Progress evidence rating', evidence.filter((e) => e.teamId === teamId && tech.has(e.judgeId) && e.rating !== null).map((e) => e.rating as number))
  return out
}

function computeCore(
  c: FinaleConfig, judges: FinaleJudge[], absent: string[], sheets: SheetRecord[], evidence: ProgressEvidence[], manualOrder: string[], offsets: Map<string, number>,
): FinaleResults {
  const groupOf = (id: string) => judges.find((j) => j.id === id)?.group
  const submitted = sheets.filter((s) => s.status === 'submitted' && groupOf(s.judgeId) !== undefined)
  const active = judges.filter((j) => !absent.includes(j.id))
  const expectedIn = (g: JudgeGroup) => active.filter((j) => j.group === g).length
  const rows: TeamResult[] = c.finalists.map((f) => {
    const mine = submitted.filter((s) => s.teamId === f.id)
    const scores = (key: string): Record<JudgeGroup, number[]> => ({
      general: mine.filter((s) => groupOf(s.judgeId) === 'general').flatMap((s) => { const v = s.sheet[key]; return isLevel(v) ? [v - (offsets.get(s.judgeId) ?? 0)] : [] }),
      technical: mine.filter((s) => groupOf(s.judgeId) === 'technical').flatMap((s) => { const v = s.sheet[key]; return isLevel(v) ? [v - (offsets.get(s.judgeId) ?? 0)] : [] }),
    })
    const avg: Record<string, number | null> = {}
    const groupAvg: TeamResult['groupAvg'] = { general: {}, technical: {} }
    for (const x of c.criteria) {
      const sc = scores(x.key)
      avg[x.key] = combineCriterion(c, x.key, sc)
      groupAvg.general[x.key] = mean(sc.general)
      groupAvg.technical[x.key] = mean(sc.technical)
    }
    const progressJudges = avg[c.progressKey] ?? null
    const ratings = evidence.filter((e) => e.teamId === f.id && e.rating !== null).map((e) => e.rating as number)
    const assessorRating = mean(ratings)
    let progressSource: TeamResult['progressSource'] = progressJudges === null ? 'none' : 'judges'
    if (c.progress.mode === 'weighted' && assessorRating !== null && progressJudges !== null) {
      avg[c.progressKey] = (1 - c.progress.evidenceShare) * progressJudges + c.progress.evidenceShare * assessorRating
      progressSource = 'blend'
    }
    const total = weightedTotal(c.criteria, (k) => avg[k] ?? null)
    const groupTotal = { general: weightedTotal(c.criteria, (k) => groupAvg.general[k]), technical: weightedTotal(c.criteria, (k) => groupAvg.technical[k]) }
    const bv = mine.filter((s) => s.backupVideo).length
    return {
      teamId: f.id, teamName: f.teamName, appName: f.appName, university: f.university, order: f.order, rank: null,
      judgesDone: mine.length, judgesExpected: active.length, avg, groupAvg, groupTotal,
      groupDone: { general: mine.filter((s) => groupOf(s.judgeId) === 'general').length, technical: mine.filter((s) => groupOf(s.judgeId) === 'technical').length },
      groupExpected: { general: expectedIn('general'), technical: expectedIn('technical') },
      progressJudges, assessorRating, progressSource,
      total, rawTotal: total, rawRank: null, percent: total === null ? null : (100 * total) / 4, tied: false, tieNote: '', backupVideoJudges: bv,
      disagreements: [],
      coachedClosely: evidence.some((e) => e.teamId === f.id && e.coachedClosely),
      demoCapNote: bv > 0 ? `${bv} judge${bv === 1 ? '' : 's'} used the backup video: consider capping ${c.criteria.find((x) => x.key === c.liveDemoKey)?.name ?? 'Live demo'} at ${c.backupVideoCap}` : '',
    }
  })

  // Rank: total desc, then the tie-break steps for teams with an equal total.
  const scored = rows.filter((r) => r.total !== null).sort((a, b) => (b.total as number) - (a.total as number))
  const ordered: TeamResult[][] = []
  for (let i = 0; i < scored.length;) {
    let j = i + 1
    while (j < scored.length && same(scored[j].total as number, scored[i].total as number)) j++
    const group = scored.slice(i, j)
    if (group.length > 1) group.forEach((r) => { r.tied = true })
    ordered.push(...breakTies(c, group, manualOrder))
    i = j
  }
  let rank = 0, seen = 0
  ordered.forEach((g) => { rank = seen + 1; seen += g.length; g.forEach((r) => { r.rank = rank; r.rawRank = rank }) })
  const unresolvedTies = ordered.filter((g) => g.length > 1).length

  const criterionAvg: Record<string, number | null> = {}
  for (const x of c.criteria) criterionAvg[x.key] = mean(rows.map((r) => r.avg[x.key]).filter((v): v is number => v !== null))
  // Order: ranked teams first (rank asc, then presentation order), unscored teams last in presentation order.
  const out = [...rows].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.order - b.order)
  const expected = active.length * c.finalists.length
  const done = submitted.filter((s) => active.some((j) => j.id === s.judgeId)).length
  return { provisional: done < expected, submitted: done, expected, rows: out, criterionAvg, unresolvedTies, centering: 'off', aiAdvisory: false, offsets: [] }
}

/** Split a group of equal totals by the configured steps. Returns subgroups best first; a subgroup of 2+ is an unresolved tie. */
function breakTies(c: FinaleConfig, group: TeamResult[], manual: string[]): TeamResult[][] {
  let groups: TeamResult[][] = [group]
  for (const step of c.tieBreak) {
    const next: TeamResult[][] = []
    for (const g of groups) {
      if (g.length < 2) { next.push(g); continue }
      const val = (r: TeamResult) => step === 'manual' ? (manual.includes(r.teamId) ? -manual.indexOf(r.teamId) : -1e9) : (r.avg[step] ?? -1)
      const sorted = [...g].sort((a, b) => val(b) - val(a))
      const parts: TeamResult[][] = []
      for (const r of sorted) {
        const last = parts[parts.length - 1]
        if (last && same(val(last[0]), val(r))) last.push(r)
        else parts.push([r])
      }
      if (parts.length > 1) g.forEach((r) => { r.tieNote = r.tieNote ? `${r.tieNote}, ${step}` : step })
      next.push(...parts)
    }
    groups = next
  }
  groups.filter((g) => g.length > 1).forEach((g) => g.forEach((r) => { r.tieNote = 'unresolved' }))
  return groups
}

/** The neutral facts judges may see for a team: the most recently updated record, with no rating, comment or flag. */
export function evidenceFacts(evidence: ProgressEvidence[]): EvidenceFacts[] {
  const latest = new Map<string, ProgressEvidence>()
  for (const e of evidence) {
    const cur = latest.get(e.teamId)
    if (!cur || e.updatedAt > cur.updatedAt) latest.set(e.teamId, e)
  }
  return [...latest.values()].map((e) => ({ teamId: e.teamId, baseline: e.baseline, final: e.final }))
}

// ---- CSV (Excel-friendly: BOM, CRLF, quoted, formulas neutralised) ----

const cell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
const f2 = (v: number | null) => (v === null ? '' : v.toFixed(2))

export function leaderboardCsv(c: FinaleConfig, res: FinaleResults, evidence: ProgressEvidence[]): string {
  const head = ['Rank', 'Status', 'Team', 'App', 'University', 'Presentation order', 'Weighted total (1-4)', 'Percent', 'Raw total (no centering)', 'Raw rank', 'Severity centering', 'Judges submitted', 'Judges expected',
    ...c.criteria.map((x) => `Avg: ${x.name}`), 'General judges total', 'Technical judges total', 'General submitted', 'Technical submitted', 'Progress: judges avg', 'Progress: evidence rating (technical judges)', 'Progress source', 'Tie', 'Backup video (judges)', 'Coached closely', 'Technical judge comments', 'Calibrate (technical judges 2+ levels apart)']
  const body = res.rows.map((r) => [
    r.rank ?? '', res.provisional ? 'PROVISIONAL' : 'FINAL', r.teamName, r.appName, r.university, r.order, f2(r.total), r.percent === null ? '' : r.percent.toFixed(1), f2(r.rawTotal), r.rawRank ?? '', res.centering, r.judgesDone, r.judgesExpected,
    ...c.criteria.map((x) => f2(r.avg[x.key] ?? null)), f2(r.groupTotal.general), f2(r.groupTotal.technical), `${r.groupDone.general}/${r.groupExpected.general}`, `${r.groupDone.technical}/${r.groupExpected.technical}`, f2(r.progressJudges), f2(r.assessorRating), r.progressSource, r.tied ? r.tieNote || 'tied' : '',
    r.backupVideoJudges, r.coachedClosely ? 'yes' : '', evidence.filter((e) => e.teamId === r.teamId && e.comment).map((e) => `${e.judgeId}: ${e.comment}`).join(' | '), r.disagreements.join('; '),
  ])
  return csv([head, ...body])
}

export function sheetsCsv(c: FinaleConfig, judges: FinaleJudge[], sheets: SheetRecord[]): string {
  const head = ['Team', 'App', 'Judge', 'Group', 'Status', 'Backup video used', ...c.criteria.map((x) => x.name), 'Note', 'Updated', 'Reasons (AI judge)']
  const teams = new Map<string, Finalist>(c.finalists.map((f) => [f.id, f]))
  const rows = [...sheets].sort((a, b) => (teams.get(a.teamId)?.order ?? 0) - (teams.get(b.teamId)?.order ?? 0) || a.judgeId.localeCompare(b.judgeId)).map((s) => [
    teams.get(s.teamId)?.teamName ?? s.teamId, teams.get(s.teamId)?.appName ?? '', judges.find((j) => j.id === s.judgeId)?.name ?? s.judgeId, (judges.find((j) => j.id === s.judgeId)?.group ?? '') + (judges.find((j) => j.id === s.judgeId)?.ai ? ' (AI)' : ''), s.status,
    s.backupVideo ? 'yes' : '', ...c.criteria.map((x) => s.sheet[x.key] ?? ''), s.note, s.updatedAt,
    Object.entries(s.reasons ?? {}).map(([k, v]) => `${c.criteria.find((x) => x.key === k)?.name ?? k}: ${v}`).join(' | '),
  ])
  return csv([head, ...rows])
}
