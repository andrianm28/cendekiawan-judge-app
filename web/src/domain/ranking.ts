// Category ranking and the proposed ranks, driven by the event configuration.
//
// Two award modes (config.awards.mode):
//  - 'category-winners' (the Grand Final of 20 Oct 2026): the top team of each category wins it, then the
//    winners are ordered by final into Rank 1..N.
//  - 'overall-top-n': the N best teams overall take ranks 1..N, whatever their category.
//
// Every judge scores every team and a team's final is the average across judges. When the top finals in a
// category are equal, the judge who owns that category picks the winner (ADR 0003); in overall mode a tie
// across the cut line (rank N and N+1 equal) is picked by the operator under the key OVERALL.

import { averagedFinal, points, scaled, type Sheet } from '../event/rubric'
import { awardName } from '../event/config'
import type { CategoryId, EventConfig, Team } from '../event/types'

type Ev = Pick<EventConfig, 'teams' | 'categories' | 'rubric' | 'awards' | 'deliberation'>

/** Tie-pick key for a tie across the cut line in 'overall-top-n' mode. */
export const OVERALL = '_overall'

export interface TeamResult {
  team: Team
  final: number
  /** Sum over judges of sum(points x level): exact; the unrounded average is this / judges. */
  finalScaledSum: number
  /** Sum over judges of each tie-help criterion's level, in config order (shown to the deciding judge). */
  helpSums: Record<string, number>
  /** Sum of all criteria points, for the unrounded average. */
  totalPoints: number
  judges: number
}

export interface CategoryStanding {
  category: CategoryId
  ranked: TeamResult[]
  /** Teams with no submitted score yet. */
  missing: Team[]
  /** Teams sharing the top final; more than one means a tie. */
  tiedTop: TeamResult[]
  /** The tied team the category's judge picked, if that pick still applies. */
  pick: string | null
  /** True while a tie at the top has no pick: the category's judge decides. */
  tiedAtTop: boolean
}

export function teamResult(ev: Pick<EventConfig, 'rubric'>, team: Team, sheets: Sheet[]): TeamResult {
  return {
    team,
    final: averagedFinal(ev, sheets),
    finalScaledSum: sheets.reduce((a, s) => a + scaled(ev, s), 0),
    helpSums: Object.fromEntries(ev.rubric.tieHelpKeys.map((k) => [k, sheets.reduce((a, s) => a + (s[k] ?? 0), 0)])),
    totalPoints: points(ev),
    judges: sheets.length,
  }
}

// Compare averages a.x / a.judges vs b.x / b.judges without division.
const avgCmp = (a: TeamResult, b: TeamResult, get: (r: TeamResult) => number) => get(b) * a.judges - get(a) * b.judges

/** The unrounded average final, to two decimals, for the operator's screens. */
export const exactFinal = (r: TeamResult): string => ((100 * r.finalScaledSum) / (4 * r.totalPoints * r.judges)).toFixed(2)

/**
 * Higher unrounded average first (ADR 0005), so 77.25 ranks above 76.75 though both show as 77. Exactly
 * equal averages are listed by the tie-help criteria in config order, only so the order is stable on
 * screen; they still count as a tie (see `sameFinal`) and judges decide.
 */
export function compareResults(a: TeamResult, b: TeamResult): number {
  let c = avgCmp(a, b, (r) => r.finalScaledSum)
  for (const k of Object.keys(a.helpSums)) c = c || avgCmp(a, b, (r) => r.helpSums[k] ?? 0)
  return c
}

/** A tie is an exactly equal unrounded average, whatever the help criteria say (ADR 0003, 0005). */
export const sameFinal = (a: TeamResult, b: TeamResult): boolean => avgCmp(a, b, (r) => r.finalScaledSum) === 0

export function rankCategory(
  ev: Ev,
  category: CategoryId,
  sheetsByTeam: Map<string, Sheet[]>,
  /**
   * Team the category's judge picked to break a tie at the top, or the stored pick: one that
   * lists the teams it was made between applies only while exactly those teams are tied.
   */
  pick?: string | { teamId: string; tied?: string[] } | null,
): CategoryStanding {
  const inCategory = ev.teams.filter((t) => t.category === category)
  const scored = inCategory.filter((t) => (sheetsByTeam.get(t.id) ?? []).length > 0)
  const sorted = scored
    .map((t) => teamResult(ev, t, sheetsByTeam.get(t.id)!))
    .sort((a, b) => compareResults(a, b) || a.team.order - b.team.order)
  const tiedTop = sorted.length > 1 && sameFinal(sorted[0], sorted[1]) ? sorted.filter((r) => sameFinal(r, sorted[0])) : sorted.slice(0, 1)
  // With tie-break rules off, an exact tie is never put to a judge: the listed order stands.
  const tie = tiedTop.length > 1 && ev.deliberation.tieBreaks
  const picked = typeof pick === 'string' ? pick : pick?.teamId
  const between = typeof pick === 'object' ? pick?.tied : undefined
  const sameTie = !between || (between.length === tiedTop.length && tiedTop.every((r) => between.includes(r.team.id)))
  const applies = tie && !!picked && sameTie && tiedTop.some((r) => r.team.id === picked)
  const ranked = applies ? [...sorted.filter((r) => r.team.id === picked), ...sorted.filter((r) => r.team.id !== picked)] : sorted
  return {
    category,
    ranked,
    missing: inCategory.filter((t) => !scored.includes(t)),
    tiedTop,
    pick: applies ? picked! : null,
    tiedAtTop: tie && !applies,
  }
}

/** Average of a per-sheet measure, to one decimal, for display. */
export const average = (sheets: Sheet[], f: (s: Sheet) => number): number =>
  Math.round((sheets.reduce((a, s) => a + f(s), 0) / sheets.length) * 10) / 10

/** True when every team in the category has a submitted sheet from every judge. */
export function categoryComplete(ev: Pick<EventConfig, 'teams'>, category: CategoryId, sheetsByTeam: Map<string, Sheet[]>, judges: number): boolean {
  return ev.teams.filter((t) => t.category === category).every((t) => (sheetsByTeam.get(t.id) ?? []).length >= judges)
}

export interface ProposedRank {
  rank: number
  award: string
  winner: TeamResult
  /** True when this winner has the same final as the one above: the judges decide the order in deliberation. */
  tiedWithAbove: boolean
}

/** Every scored team, best first (category-agnostic), with picked teams first among exact equals. */
export function overallOrder(standings: CategoryStanding[], overallPick?: string | { teamId: string; tied?: string[] } | null): TeamResult[] {
  const picked = new Set(standings.map((s) => s.pick).filter(Boolean))
  const pickedFirst = (a: TeamResult, b: TeamResult) => (sameFinal(a, b) ? Number(picked.has(b.team.id)) - Number(picked.has(a.team.id)) : 0)
  const sorted = standings.flatMap((s) => s.ranked).sort((a, b) => pickedFirst(a, b) || compareResults(a, b) || a.team.order - b.team.order)
  const id = typeof overallPick === 'string' ? overallPick : overallPick?.teamId
  return id ? movePickedFirst(sorted, id) : sorted
}

function movePickedFirst(sorted: TeamResult[], id: string): TeamResult[] {
  const i = sorted.findIndex((r) => r.team.id === id)
  if (i < 0) return sorted
  // Only inside its group of exactly equal teams.
  let start = i
  while (start > 0 && sameFinal(sorted[start - 1], sorted[i])) start--
  const out = [...sorted]
  const [x] = out.splice(i, 1)
  out.splice(start, 0, x)
  return out
}

/** The teams tied across the cut line (rank n and n+1 exactly equal), or [] when the cut is clean. */
export function overallCutGroup(sorted: TeamResult[], n: number): TeamResult[] {
  if (n <= 0 || sorted.length <= n || !sameFinal(sorted[n - 1], sorted[n])) return []
  return sorted.filter((r) => sameFinal(r, sorted[n - 1]))
}

/** Order the winners by total score into the proposed ranks (mode-aware). */
export function proposeRanks(ev: Ev, standings: CategoryStanding[], overallPick?: string | { teamId: string; tied?: string[] } | null): ProposedRank[] {
  const winners = ev.awards.mode === 'overall-top-n'
    ? overallOrder(standings, overallPick).slice(0, ev.awards.ranks.length)
    : [...standings.filter((s) => s.ranked.length > 0).map((s) => s.ranked[0])].sort(compareResults)
  return winners.map((winner, i) => ({
    rank: i + 1,
    award: awardName(ev, i),
    winner,
    tiedWithAbove: i > 0 && sameFinal(winners[i - 1], winner),
  }))
}

/** Award order for the MC: lowest rank first by default (config.awards.announce). */
export const announcementOrder = (ev: Pick<EventConfig, 'awards'>, ranks: ProposedRank[]): ProposedRank[] =>
  ev.awards.announce === 'last-first' ? [...ranks].reverse() : [...ranks]
