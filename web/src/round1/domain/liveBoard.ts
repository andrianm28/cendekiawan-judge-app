// Provisional leaderboard: ranks the teams by the sheets submitted so far. Pure; used by the operator page only.
// Same exact tie rule as results.ts (cross-multiplied sums, no rounding). It never changes the official results.

import type { StatusTeam } from './status'

export interface LiveRow extends StatusTeam { rank: number; tied: boolean; partial: boolean }
export interface LiveBoard {
  rows: LiveRow[]
  /** Teams with no submitted sheet yet. */
  noScores: StatusTeam[]
  /** The cut line sits after this many rows (0 when there are not more ranked teams than the cut). */
  cutAfter: number
}

const cmp = (a: StatusTeam, b: StatusTeam) => a.sumScaled * b.judgesDone - b.sumScaled * a.judgesDone

export function liveBoard(teams: StatusTeam[], cutN: number): LiveBoard {
  const scored = teams.filter((t) => t.judgesDone > 0).sort((a, b) => cmp(b, a) || a.appName.localeCompare(b.appName))
  const rows: LiveRow[] = []
  scored.forEach((t, i) => {
    const rank = i > 0 && cmp(scored[i - 1], t) === 0 ? rows[i - 1].rank : i + 1
    rows.push({ ...t, rank, tied: false, partial: t.judgesDone < t.judgesTotal })
  })
  rows.forEach((r) => { r.tied = rows.filter((o) => o.rank === r.rank).length > 1 })
  const noScores = teams.filter((t) => t.judgesDone === 0 && t.judgesTotal > 0).sort((a, b) => a.appName.localeCompare(b.appName))
  return { rows, noScores, cutAfter: cutN >= 1 && cutN < rows.length ? cutN : 0 }
}
