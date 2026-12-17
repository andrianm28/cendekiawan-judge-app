// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TeamPageView, voteButton } from './TeamPage'

const team = { id: 'f3', teamName: 'Team Three', appName: 'App Three', university: 'Uni X', deckUrl: 'https://d.test/deck.pdf', videoUrl: '', appUrl: 'http://insecure.test' }

describe('team page', () => {
  it('shows names and only https links, in a new tab; empty and http links are hidden', () => {
    const html = renderToStaticMarkup(<TeamPageView team={team} />)
    expect(html).toContain('App Three')
    expect(html).toContain('Team Three · Uni X')
    expect(html).toContain('Deck ↗')
    expect(html).toContain('target="_blank"')
    expect(html).not.toContain('Video')
    expect(html).not.toContain('App ↗')
    expect(html).not.toMatch(/score|rank/i)
  })
  it.each([
    ['open', undefined, 'f3', 'none', 'Vote for this team', true],
    ['open', undefined, 'f3', '', 'Vote for this team', false],
    ['open', undefined, 'f3', 'f3', 'Your own team', false],
    ['draft', undefined, 'f3', 'none', 'Voting opens soon', false],
    ['closed', undefined, 'f3', 'none', 'Voting is closed', false],
    ['open', 'f1', 'f3', 'none', 'Vote for this team', false],
    ['open', 'f3', 'f3', 'none', '✓ Your vote', false],
  ] as const)('%s, voted %s, team %s, aff %s', (status, mine, id, aff, label, enabled) => {
    expect(voteButton(status, mine, id, aff)).toEqual({ label, enabled })
  })
})
