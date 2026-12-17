// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { publicTeamPage } from '../vote/teamPage'
import { StageTeamQr } from './StageScreen'

describe('stage team QR', () => {
  it('shows only the QR and the scan line, no Vote button or voting state', () => {
    const html = renderToStaticMarkup(<StageTeamQr teamId="f3" />)
    expect(html).toContain('<svg')
    expect(html).toContain('Scan: Deck · Video · App')
    expect(html).not.toMatch(/Vote|Voting/)
  })
  it('the QR target is the per-team public page on the open origin, with no scores', () => {
    expect(publicTeamPage('f3')).toBe(`${window.location.origin}${window.location.pathname}?team=f3`)
  })
})
