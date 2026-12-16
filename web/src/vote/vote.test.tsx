// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Materials } from '../ui/Materials'
import { VoteScreen } from './VoteScreen'
import { keepVoterToken, storedVoterToken, voteUrl } from './voteApi'

describe('audience vote screens', () => {
  it('the projector shows one client-side QR for the public vote link and no team names', () => {
    const html = renderToStaticMarkup(<VoteScreen />)
    expect(html).toContain('<svg')
    expect(html).toContain('Scan to vote')
    expect(html).toContain(voteUrl().replace(/^https?:\/\//, ''))
    expect(html).not.toMatch(/Civic Zero|HUSH/)
  })
  it('the compact materials show only https links and no card heading', () => {
    const html = renderToStaticMarkup(<Materials compact team={{ deckUrl: '', videoUrl: 'http://x.test/v', appUrl: 'https://app.test/' }} />)
    expect(html).toContain('App')
    expect(html).not.toContain('Video')
    expect(html).not.toContain('<h2>')
  })
  it('keeps the voter token in localStorage and a cookie', () => {
    keepVoterToken('v1.abc.def')
    expect(storedVoterToken()).toBe('v1.abc.def')
    expect(document.cookie).toContain('cv_voter=v1.abc.def')
  })
})
