// Finale scoring: completeness, per-criterion averages, weighted total, ranking with tie-break, provisional flag,
// the validator notes judges may see, and the CSV exports. Pure, shared by the API and the web app.
// Only general judges score. Validators write one note per team; their label can cap B1 and B2 (see capOf).
import { LABEL_NAME, noteReady, type FinaleConfig, type FinaleCriterion, type Finalist, type FinaleJudge, type Level, type PartialSheet, type SheetRecord, type ValidatorFacts, type ValidatorLabel, type ValidatorNote } from './types'

const EPS = 1e-6
const same = (a: number, b: number) => Math.abs(a - b) < EPS
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

export const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3 || v === 4
/** Every general judge scores every criterion. */
export const scoredCount = (c: { criteria: { key: string }[] }, sheet: PartialSheet) => c.criteria.filter((x) => isLevel(sheet[x.key])).length
export const isComplete = (c: { criteria: { key: string }[] }, sheet: PartialSheet) => scoredCount(c, sheet) === c.criteria.length

/** The level a validator label allows on a criterion; 4 (no cap) for Verified, no label or a criterion that is not capped. */
export function capOf(c: Pick<FinaleConfig, 'validation'>, key: string, label: ValidatorLabel | null | undefined): Level {
  if (!label || label === 'verified' || !c.validation.capCriteria.includes(key)) return 4
  return c.validation.caps[label]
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

/** The note general judges and the caps use for a team: the most recently updated note that is complete (label and both lines). */
export function latestReady(notes: ValidatorNote[], teamId: string): ValidatorNote | undefined {
  return notes.filter((n) => n.teamId === teamId && noteReady(n)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
}

/** The validator facts judges may see: label and two lines, nothing else. */
export function validatorFacts(notes: ValidatorNote[]): ValidatorFacts[] {
  const out: ValidatorFacts[] = []
  for (const id of new Set(notes.map((n) => n.teamId))) {
    const n = latestReady(notes, id)
    if (n) out.push({ teamId: id, label: n.label as ValidatorLabel, lines: n.lines })
  }
  return out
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
  /** Average per criterion after the validator cap (this is what the total uses). */
  avg: Record<string, number | null>
  /** Average per criterion before the cap. */
  rawAvg: Record<string, number | null>
  /** Weighted total, 1 to 4, after the cap. */
  total: number | null
  /** The same total with no validator cap. */
  uncappedTotal: number | null
  /** 100 x total / 4. */
  percent: number | null
  tied: boolean
  /** Tie-break steps that were needed, e.g. "a1", or 'unresolved'. */
  tieNote: string
  backupVideoJudges: number
  /** Operator-only: the Live Demo cap the operator may apply, set only when judges ticked the backup video. */
  demoCapNote: string
  /** Label of the latest complete validator note; null when there is none yet. */
  validatorLabel: ValidatorLabel | null
  /** Operator-only: what the cap changed, e.g. "B1 max 3". Empty when nothing was capped. */
  capNote: string
}

export interface FinaleResults {
  provisional: boolean
  submitted: number
  expected: number
  rows: TeamResult[]
  /** Average per criterion across all teams. */
  criterionAvg: Record<string, number | null>
  unresolvedTies: number
  /** Teams that still have no complete validator note. All notes must be in before the lock. */
  notesMissing: string[]
}

export function computeFinaleResults(
  c: FinaleConfig, judges: FinaleJudge[], absent: string[], sheets: SheetRecord[], notes: ValidatorNote[], manualOrder: string[],
): FinaleResults {
  const general = judges.filter((j) => j.group === 'general')
  const ids = new Set(general.map((j) => j.id))
  const submitted = sheets.filter((s) => s.status === 'submitted' && ids.has(s.judgeId))
  const active = general.filter((j) => !absent.includes(j.id))
  const rows: TeamResult[] = c.finalists.map((f) => {
    const mine = submitted.filter((s) => s.teamId === f.id)
    const label = latestReady(notes, f.id)?.label ?? null
    const avg: Record<string, number | null> = {}
    const rawAvg: Record<string, number | null> = {}
    const capped: string[] = []
    for (const x of c.criteria) {
      const vs = mine.flatMap((s) => { const v = s.sheet[x.key]; return isLevel(v) ? [v] : [] })
      const cap = capOf(c, x.key, label)
      rawAvg[x.key] = mean(vs)
      avg[x.key] = mean(vs.map((v) => Math.min(v, cap)))
      if (vs.some((v) => v > cap)) capped.push(`${x.name.split(' ')[0]} max ${cap}`)
    }
    const total = weightedTotal(c.criteria, (k) => avg[k])
    const bv = mine.filter((s) => s.backupVideo).length
    return {
      teamId: f.id, teamName: f.teamName, appName: f.appName, university: f.university, order: f.order, rank: null,
      judgesDone: mine.length, judgesExpected: active.length, avg, rawAvg,
      total, uncappedTotal: weightedTotal(c.criteria, (k) => rawAvg[k]), percent: total === null ? null : (100 * total) / 4, tied: false, tieNote: '', backupVideoJudges: bv,
      demoCapNote: bv > 0 ? `${bv} judge${bv === 1 ? '' : 's'} used the backup video: consider capping ${c.criteria.find((x) => x.key === c.liveDemoKey)?.name ?? 'Live demo'} at ${c.backupVideoCap}` : '',
      validatorLabel: label, capNote: capped.length ? `${LABEL_NAME[label as ValidatorLabel]}: ${capped.join(', ')}` : '',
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
  ordered.forEach((g) => { rank = seen + 1; seen += g.length; g.forEach((r) => { r.rank = rank }) })
  const unresolvedTies = ordered.filter((g) => g.length > 1).length

  const criterionAvg: Record<string, number | null> = {}
  for (const x of c.criteria) criterionAvg[x.key] = mean(rows.map((r) => r.avg[x.key]).filter((v): v is number => v !== null))
  // Order: ranked teams first (rank asc, then presentation order), unscored teams last in presentation order.
  const out = [...rows].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.order - b.order)
  const expected = active.length * c.finalists.length
  const done = submitted.filter((s) => active.some((j) => j.id === s.judgeId)).length
  return { provisional: done < expected, submitted: done, expected, rows: out, criterionAvg, unresolvedTies, notesMissing: c.finalists.filter((f) => !latestReady(notes, f.id)).map((f) => f.id) }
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

// ---- CSV (Excel-friendly: BOM, CRLF, quoted, formulas neutralised) ----

const cell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const csv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
const f2 = (v: number | null) => (v === null ? '' : v.toFixed(2))

export function leaderboardCsv(c: FinaleConfig, res: FinaleResults, notes: ValidatorNote[]): string {
  const head = ['Rank', 'Status', 'Team', 'App', 'University', 'Presentation order', 'Weighted total (1-4)', 'Percent', 'Total without validator cap', 'Judges submitted', 'Judges expected',
    ...c.criteria.map((x) => `Avg: ${x.name}`), 'Validator label', 'Validator cap applied', 'Validator note', 'Tie', 'Backup video (judges)']
  const body = res.rows.map((r) => {
    const n = latestReady(notes, r.teamId)
    return [
      r.rank ?? '', res.provisional ? 'PROVISIONAL' : 'FINAL', r.teamName, r.appName, r.university, r.order, f2(r.total), r.percent === null ? '' : r.percent.toFixed(1), f2(r.uncappedTotal), r.judgesDone, r.judgesExpected,
      ...c.criteria.map((x) => f2(r.avg[x.key] ?? null)), r.validatorLabel ? LABEL_NAME[r.validatorLabel] : 'MISSING', r.capNote, n ? n.lines.join(' | ') : '', r.tied ? r.tieNote || 'tied' : '', r.backupVideoJudges,
    ]
  })
  return csv([head, ...body])
}

export function sheetsCsv(c: FinaleConfig, judges: FinaleJudge[], sheets: SheetRecord[]): string {
  const head = ['Team', 'App', 'Judge', 'Status', 'Backup video used', ...c.criteria.map((x) => x.name), 'Note', 'Updated']
  const teams = new Map<string, Finalist>(c.finalists.map((f) => [f.id, f]))
  const rows = [...sheets].sort((a, b) => (teams.get(a.teamId)?.order ?? 0) - (teams.get(b.teamId)?.order ?? 0) || a.judgeId.localeCompare(b.judgeId)).map((s) => [
    teams.get(s.teamId)?.teamName ?? s.teamId, teams.get(s.teamId)?.appName ?? '', judges.find((j) => j.id === s.judgeId)?.name ?? s.judgeId, s.status,
    s.backupVideo ? 'yes' : '', ...c.criteria.map((x) => s.sheet[x.key] ?? ''), s.note, s.updatedAt,
  ])
  return csv([head, ...rows])
}
