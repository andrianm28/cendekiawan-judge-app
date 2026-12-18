// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { boardRows, VoteBoardView } from './VoteBoard'
import type { PublicVote } from './voteApi'

const teams = ['a', 'b', 'c', 'd'].map((id) => ({ id, teamName: `Team ${id}`, appName: `App ${id}`, university: 'U', deckUrl: '', videoUrl: '', appUrl: '' }))
const res = (v: number[]) => v.map((votes, i) => ({ teamId: teams[i].id, teamName: teams[i].teamName, university: 'U', votes }))
const pub = (status: PublicVote['status'], results?: PublicVote['results']): PublicVote => ({ status, total: 9, teams, teamCodesOn: false, voteCodesOn: false, mine: null, results })

describe('boardRows', () => {
  it('ranks by votes, shares rank on ties and gives percentages', () => {
    const rows = boardRows({ teams, results: res([2, 5, 2, 1]) })
    expect(rows.map((r) => [r.teamId, r.rank, r.tied, r.pct])).toEqual([['b', 1, false, 50], ['a', 2, true, 20], ['c', 2, true, 20], ['d', 4, false, 10]])
    expect(rows[0].appName).toBe('App b')
  })
  it('has no rows and no divide-by-zero without results or votes', () => {
    expect(boardRows({ teams, results: undefined })).toEqual([])
    expect(boardRows({ teams, results: res([0, 0, 0, 0]) }).every((r) => r.pct === 0 && r.tied)).toBe(true)
  })
})

describe('VoteBoardView', () => {
  it('shows no number before the vote closes, even if results were sent', () => {
    for (const d of [pub('open'), pub('draft'), pub('open', res([3, 1, 0, 0]))]) {
      const html = renderToStaticMarkup(<VoteBoardView data={d} offline={false} />)
      expect(html).toContain('Results will be shown when voting closes')
      expect(html).not.toMatch(/vote-board-row|\d+ votes/)
    }
  })
  it('shows the ranked list with ties marked once published', () => {
    const html = renderToStaticMarkup(<VoteBoardView data={pub('closed', res([2, 5, 2, 1]))} offline={false} />)
    expect(html).toContain('10 votes')
    expect(html).toContain('=2')
    expect(html).toContain('App b')
  })
})
