import type { ReactNode } from 'react'
import { publicTeamPage } from '../vote/teamPage'
import { QrCode } from './QrCode'

/**
 * Full-screen QR to one team's public page (/?team=<id>), shown by the operator between teams on the
 * stage and presenter screens. Public data only. `timer` stays visible when the pitch clock is running.
 */
export function TransitionQr({ teamId, appName, teamName, timer }: { teamId: string; appName: string; teamName?: string; timer?: ReactNode }) {
  const url = publicTeamPage(teamId)
  return (
    <div className="transition-qr" data-testid="transition-qr" role="dialog" aria-label={`QR code for ${appName}`}>
      <h1>{appName}</h1>
      {teamName && teamName !== appName && <p className="transition-qr-team">{teamName}</p>}
      <QrCode value={url} className="transition-qr-code" />
      <p className="transition-qr-url" data-testid="transition-qr-url">{url.replace(/^https?:\/\//, '')}</p>
      <p className="transition-qr-hint">Scan: Deck · Video · App</p>
      {timer && <div className="transition-qr-timer">{timer}</div>}
    </div>
  )
}
