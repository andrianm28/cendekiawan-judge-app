// A team's deck, prerecorded video and app link for the judge's score sheet (finale, UM mode). Same embed rules as
// Round 1 (round1/domain/embed.ts). Links that are missing or not https are hidden. Frames are sandboxed; every
// opened viewer has an open-in-new-tab link, because a host may refuse to be framed and the page cannot tell.
import { lazy, Suspense, useCallback, useState } from 'react'
import { deckEmbed, videoEmbed } from '../round1/domain/embed'
import type { Team } from '../event/types'

const PdfViewer = lazy(() => import('../round1/PdfViewer').then((m) => ({ default: m.PdfViewer })))

type Which = 'deck' | 'video'

export const httpsOnly = (url: string): string => {
  try { const u = new URL(url.trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.href : '' } catch { return '' }
}

/** `compact`: no card and no heading, for a list where each team already has its own card (the audience vote page). */
export function Materials({ team, compact }: { team: Pick<Team, 'deckUrl' | 'videoUrl' | 'appUrl'>; compact?: boolean }) {
  const [open, setOpen] = useState<Which | null>(null)
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const deckUrl = httpsOnly(team.deckUrl), videoUrl = httpsOnly(team.videoUrl), appUrl = httpsOnly(team.appUrl)
  if (!deckUrl && !videoUrl && !appUrl) return null
  const deck = deckEmbed(deckUrl), video = videoEmbed(videoUrl)
  const embed = open === 'deck' ? deck : video
  const toggle = (w: Which) => { setFailed(false); setOpen(open === w ? null : w) }
  const link = (href: string, label: string) => <a className="mat-chip" href={href} target="_blank" rel="noopener noreferrer">{label}</a>
  const btn = (w: Which, label: string) => <button className={open === w ? 'mat-chip on' : 'mat-chip'} aria-pressed={open === w} onClick={() => toggle(w)}>{label}</button>
  return (
    <section className={compact ? 'materials' : 'card materials'} aria-label="Team materials">
      {!compact && <h2>Team materials</h2>}
      <div className="mat-chips">
        {deckUrl && (deck.kind !== 'none' ? btn('deck', 'Deck') : link(deckUrl, 'Deck ↗'))}
        {videoUrl && (video.kind !== 'none' ? btn('video', 'Video') : link(videoUrl, 'Video ↗'))}
        {appUrl && link(appUrl, 'App ↗')}
      </div>
      {open && embed.kind !== 'none' && (
        <div className="mat-box">
          {embed.kind === 'frame' && !failed && (
            <iframe className={open === 'deck' ? 'mat-frame deck' : 'mat-frame'} src={embed.src} title={open === 'deck' ? 'Deck' : 'Video'} loading="lazy"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="strict-origin-when-cross-origin" allow="fullscreen; picture-in-picture" allowFullScreen />
          )}
          {embed.kind === 'video' && !failed && <video className="mat-frame" src={embed.src} controls playsInline preload="metadata" onError={fail} />}
          {embed.kind === 'pdf' && !failed && <Suspense fallback={<p className="muted small">Loading…</p>}><PdfViewer src={embed.src} onFail={fail} /></Suspense>}
          {failed && <p className="banner small" role="status">This file could not be shown here. Use Open in new tab.</p>}
          <p className="muted small">If the box stays empty, the host does not allow it. Use Open in new tab.</p>
          <div className="mat-chips">
            {link(open === 'deck' ? deckUrl : videoUrl, 'Open in new tab')}
            <button className="mat-chip" onClick={() => setOpen(null)}>Hide</button>
          </div>
        </div>
      )}
    </section>
  )
}
