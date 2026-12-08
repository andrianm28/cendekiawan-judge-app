// In-app viewer for a team's deck and demo video. Frames are sandboxed; every viewer has an
// open-in-new-tab link, because a host may refuse to be framed and the page cannot detect that.
import { lazy, Suspense, useCallback, useState } from 'react'
import { useCfg } from './config'
import { deckEmbed, videoEmbed } from './domain/embed'
import type { Entry } from './types'

const PdfViewer = lazy(() => import('./PdfViewer').then((m) => ({ default: m.PdfViewer })))

type Which = 'deck' | 'video'

/** `open`/`onOpen` make the viewer controlled (the criterion popup opens it); without them it keeps its own state. */
export function Viewer({ entry, open: openProp, onOpen, returnTo }: { entry: Entry; open?: Which | null; onOpen?: (w: Which | null) => void; returnTo?: { label: string; onReturn: () => void } | null }) {
  const { c, t } = useCfg()
  const [inner, setInner] = useState<Which | null>(null)
  const open = openProp !== undefined ? openProp : inner
  const setOpen = (w: Which | null) => { setInner(w); onOpen?.(w) }
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const deck = deckEmbed(entry.deckUrl)
  const video = videoEmbed(entry.videoUrl)
  const embed = open === 'deck' ? deck : video
  const url = open === 'deck' ? entry.deckUrl : entry.videoUrl
  const title = open === 'deck' ? t('deckTitle') : t('videoTitle')
  const toggle = (w: Which) => { setFailed(false); setOpen(open === w ? null : w) }

  return (
    <section className="r1-viewer" data-tour="viewer" aria-label={`${t('deckTitle')} / ${t('videoTitle')}`}>
      <div className="r1-viewer-tabs r1-chips" role="group">
        {c.viewer.enabled && deck.kind !== 'none'
          ? <button className={open === 'deck' ? 'chip on' : 'chip'} aria-pressed={open === 'deck'} onClick={() => toggle('deck')}>{t('viewDeck')}</button>
          : entry.deckUrl && <a className="chip" href={entry.deckUrl} target="_blank" rel="noopener noreferrer">{t('linkDeck')}</a>}
        {c.viewer.enabled && video.kind !== 'none'
          ? <button className={open === 'video' ? 'chip on' : 'chip'} aria-pressed={open === 'video'} onClick={() => toggle('video')}>{t('viewVideo')}</button>
          : entry.videoUrl && <a className="chip" href={entry.videoUrl} target="_blank" rel="noopener noreferrer">{t('linkVideo')}</a>}
        {returnTo && <button className="chip" onClick={returnTo.onReturn}>{returnTo.label}</button>}
        {entry.appUrl && <a className="chip" href={entry.appUrl} target="_blank" rel="noopener noreferrer" data-tour="app">{t('linkApp')}</a>}
      </div>
      {c.viewer.enabled && open && embed.kind !== 'none' && (
        <div className="r1-viewer-box">
          {embed.kind === 'frame' && !failed && (
            <iframe className={open === 'deck' ? 'r1-frame deck' : 'r1-frame'} src={embed.src} title={title} loading="lazy"
              sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
              referrerPolicy="strict-origin-when-cross-origin" allow="fullscreen; picture-in-picture" allowFullScreen />
          )}
          {embed.kind === 'video' && !failed && (
            <video className="r1-frame" src={embed.src} controls playsInline preload="metadata" onError={fail} />
          )}
          {embed.kind === 'pdf' && !failed && (
            <Suspense fallback={<p className="muted small">{t('viewerLoading')}</p>}><PdfViewer src={embed.src} onFail={fail} /></Suspense>
          )}
          {failed && <p className="banner small" role="status">{t('pdfFailed')}</p>}
          <p className="muted small">{t('viewerFallback')}</p>
          <div className="row">
            <a className="chip" href={url} target="_blank" rel="noopener noreferrer">{t('openNewTab')}</a>
            <button className="chip" onClick={() => setOpen(null)}>{t('hideViewer')}</button>
          </div>
        </div>
      )}
    </section>
  )
}
