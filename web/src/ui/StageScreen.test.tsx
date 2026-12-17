// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { publicTeamPage } from '../vote/teamPage'
import { StageTeamQr } from './StageScreen'

describe('stage team QR', () => {
  it('shows a QR and the Vote call to action when voting is open', () => {
    const html = renderToStaticMarkup(<StageTeamQr teamId="f3" status="open" />)
    expect(html).toContain('<svg')
    expect(html).toContain('Vote for this team')
    expect(html).toContain('Scan, then tap Vote')
  })
  it.each([['draft', 'Voting opens soon'], ['closed', 'Voting is closed']] as const)('%s state', (status, label) => {
    const html = renderToStaticMarkup(<StageTeamQr teamId="f3" status={status} />)
    expect(html).toContain(label)
    expect(html).not.toContain('Vote for this team')
  })
  it('the QR target is the public team page on the open origin, with no scores', () => {
    expect(publicTeamPage('f3')).toBe(`${window.location.origin}${window.location.pathname}?vote=1#team-f3`)
  })
})
