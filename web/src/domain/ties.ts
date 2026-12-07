// Ties at the top of a category, for the judge who owns that category to decide.
// Shared by the API (which enforces who may pick) and the screens.

import { average, categoryComplete, overallCutGroup, overallOrder, OVERALL, rankCategory } from './ranking'
import { isComplete, type PartialSheet, type Sheet as ScoreSheet } from '../event/rubric'
import type { CategoryId, EventConfig } from '../event/types'

export interface TieBreak {
  teamId: string
  /** The teams tied when the pick was made; the pick stops applying if the tie changes. */
  tied?: string[]
  /** Judge id, or 'admin' when the operator recorded it. */
  by: string
  at: string
}

export type TieBreaks = Partial<Record<CategoryId, TieBreak>>

export interface TiedTeam {
  teamId: string
  final: number
  /** Average level per tie-help criterion (config.rubric.tieHelpKeys), shown to the deciding judge. */
  help: Record<string, number>
}

export interface TieSummary {
  category: CategoryId
  tied: TiedTeam[]
  /** The picked team, when the pick still applies to the current tie. */
  pick: string | null
}

export interface SheetInput {
  teamId: string
  sheet: PartialSheet
  status: 'draft' | 'submitted'
}

export function submittedSheets(ev: Pick<EventConfig, 'rubric'>, records: SheetInput[]): Map<string, ScoreSheet[]> {
  const m = new Map<string, ScoreSheet[]>()
  for (const r of records) {
    if (r.status !== 'submitted' || !isComplete(ev, r.sheet)) continue
    m.set(r.teamId, [...(m.get(r.teamId) ?? []), r.sheet])
  }
  return m
}

/**
 * Ties someone must decide, once scoring is complete (every judge submitted every team), so a late sheet
 * cannot undo a pick made on partial scores. In 'category-winners' mode: categories whose top final is
 * shared (their judge decides). In 'overall-top-n' mode: a tie across the cut line (key OVERALL, the
 * operator decides). Nothing when tie-break rules are off.
 */
export function categoryTies(ev: EventConfig | Pick<EventConfig, 'teams' | 'categories' | 'rubric' | 'awards' | 'deliberation'>, records: SheetInput[], judges: number, picks: TieBreaks): TieSummary[] {
  if (!ev.deliberation.tieBreaks) return []
  const sheets = submittedSheets(ev, records)
  const tied = (rs: { team: { id: string }; final: number }[]): TiedTeam[] => rs.map((r) => {
    const own = sheets.get(r.team.id)!
    return {
      teamId: r.team.id, final: r.final,
      help: Object.fromEntries(ev.rubric.tieHelpKeys.map((k) => [k, average(own, (x) => x[k] ?? 0)])),
    }
  })
  const out: TieSummary[] = []
  if (ev.awards.mode === 'overall-top-n') {
    if (!ev.categories.every((c) => categoryComplete(ev, c.id, sheets, judges))) return []
    const standings = ev.categories.map((c) => rankCategory(ev, c.id, sheets, undefined))
    const sorted = overallOrder(standings)
    const group = overallCutGroup(sorted, ev.awards.ranks.length)
    if (group.length > 1) {
      const pick = picks[OVERALL]
      const ids = group.map((r) => r.team.id)
      const applies = !!pick && pick.tied?.length === ids.length && ids.every((id) => pick.tied!.includes(id)) && ids.includes(pick.teamId)
      out.push({ category: OVERALL, pick: applies ? pick.teamId : null, tied: tied(group) })
    }
    return out
  }
  for (const c of ev.categories) {
    if (!categoryComplete(ev, c.id, sheets, judges)) continue
    const s = rankCategory(ev, c.id, sheets, picks[c.id])
    if (s.tiedTop.length < 2) continue
    out.push({ category: c.id, pick: s.pick, tied: tied(s.tiedTop) })
  }
  return out
}
