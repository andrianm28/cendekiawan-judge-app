// The simulations were written for the UM Grand Final of 20 Oct 2026. The domain now takes the event configuration;
// this module binds it to the UM preset so each simulation keeps its original calls and assertions.

import * as delib from '../src/domain/deliberation'
import * as csv from '../src/domain/exportCsv'
import * as ranking from '../src/domain/ranking'
import * as runOrder from '../src/domain/runOrder'
import * as ties from '../src/domain/ties'
import { segmentsOf, weightPct } from '../src/event/rubric'
import { UM_OCT_2026 as UM } from '../src/event/presets/um-oct-2026'
import type { Team } from '../src/event/types'

export { UM }
export const TEAMS: Team[] = UM.teams
export const CATEGORIES = UM.categories.map((c, i) => ({ ...c, group: i + 1 }))
/** The UM judges with their group number, as the seed used to store them. */
export const JUDGES = UM.judges.map((j) => ({ id: j.id, name: j.name, title: j.title, category: j.category, group: UM.categories.findIndex((c) => c.id === j.category) + 1 }))
export const SEGMENTS = segmentsOf(UM).map((s) => ({ ...s, criteria: s.criteria.map((c) => ({ ...c, weight: `${weightPct(UM, c).toFixed(1)}%` })) }))

type Sheets = Parameters<typeof ranking.rankCategory>[2]
export const rankCategory = (category: string, _teams: Team[], sheets: Sheets, pick?: Parameters<typeof ranking.rankCategory>[3]) => ranking.rankCategory(UM, category, sheets, pick)
export const proposeRanks = (standings: ranking.CategoryStanding[]) => ranking.proposeRanks(UM, standings)
export const announcementOrder = (r: ranking.ProposedRank[]) => ranking.announcementOrder(UM, r)
export const teamResult = (team: Team, sheets: Parameters<typeof ranking.teamResult>[2]) => ranking.teamResult(UM, team, sheets)
export const { compareResults } = ranking
export const applyOrder = (p: ranking.ProposedRank[], d: delib.Deliberation) => delib.applyOrder(UM, p, d)
export const { EMPTY_DELIBERATION, lock, moveRank } = delib
export const submittedSheets = (records: ties.SheetInput[]) => ties.submittedSheets(UM, records)
export const scoresCsv = (rows: csv.ScoreRow[]) => csv.scoresCsv(UM, rows)
export const resultsCsv = (r: delib.FinalRank[]) => csv.resultsCsv(UM, r)
export const stepCurrent = (r: runOrder.RunOrder, d: 1 | -1) => runOrder.stepCurrent(TEAMS, r, d)
export const showFinished = (r: runOrder.RunOrder) => runOrder.showFinished(TEAMS, r)
export const normalizeRunOrder = (r: Partial<runOrder.RunOrder>) => runOrder.normalizeRunOrder(TEAMS, r)
export const { timerClock, elapsedSeconds } = runOrder
