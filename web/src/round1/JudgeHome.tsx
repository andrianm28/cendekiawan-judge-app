// Judge home: the short usage guide (English, text from the configuration), the countdown and the judge's own scoring status.
import { useEffect, useState, type ReactNode } from 'react'
import { useCfg } from './config'
import { videoEmbed } from './domain/embed'
import type { GuideLang, GuideSection } from './domain/guide'
import { effectiveDeadline, judgeZone } from './domain/config'
import { fmtDeadlineZones, fmtMyt, type JudgeStatus } from './logic'

/** A guide body: one paragraph per line; lines starting with "- " are bullets. Plain text only. */
export function GuideBody({ body }: { body: string }) {
  const out: ReactNode[] = []
  let bullets: string[] = []
  const flush = () => { if (bullets.length) { out.push(<ul key={`u${out.length}`}>{bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>); bullets = [] } }
  body.split('\n').filter((l) => l.trim()).forEach((l) => {
    if (l.startsWith('- ')) bullets.push(l.slice(2))
    else { flush(); out.push(<p key={`p${out.length}`}>{l}</p>) }
  })
  flush()
  return <>{out}</>
}

export function Guide({ sections }: { sections: Record<GuideLang, GuideSection[]> }) {
  const { t } = useCfg()
  const [open, setOpen] = useState(true)
  return (
    <section className="card r1-guide" aria-label={t('guideTitle')} data-tour="guide">
      <div className="row r1-guide-head">
        <h2>{t('guideTitle')}</h2>
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('guideHide') : t('guideShow')}</button>
      </div>
      {open && sections.en.map((s, i) => (
        <details key={i} open={i === 0}>
          <summary>{s.title}</summary>
          <GuideBody body={s.body} />
        </details>
      ))}
    </section>
  )
}

/** Split a span into days, hours, minutes and seconds. A negative span counts as zero. */
export function countdownParts(ms: number): { d: number; h: number; m: number; s: number } {
  const total = Math.max(0, Math.floor(ms / 1000))
  return { d: Math.floor(total / 86400), h: Math.floor((total % 86400) / 3600), m: Math.floor((total % 3600) / 60), s: total % 60 }
}

/**
 * The judge deadline countdown (days, hours, minutes, seconds), ticking every second, with the deadline in MYT.
 * Past the deadline it says "Judging closed". Scoring locks only when lockAtDeadline is on (see deadlineLocks).
 * No animation, and the digits are hidden from screen readers (the label carries the time, rounded to the minute).
 */
export function Countdown({ now: nowProp, judgeId }: { now?: number; judgeId?: string } = {}) {
  const { c, t } = useCfg()
  const [tick, setTick] = useState(() => Date.now())
  useEffect(() => {
    if (nowProp !== undefined) return
    const id = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [nowProp])
  const iso = effectiveDeadline(c, judgeId)
  if (!iso || Number.isNaN(Date.parse(iso))) return null
  const ms = Date.parse(iso) - (nowProp ?? tick)
  const z = fmtDeadlineZones(iso, c.eventTimezone, judgeZone(c, judgeId))
  const myt = z.same ? t('countdownAt', { myt: fmtMyt(iso) }) : t('countdownAtLocal', { myt: z.event, local: z.local })
  if (ms <= 0) {
    return <div className="banner r1-countdown-bar past" role="status" data-tour="countdown"><strong>{t('countdownClosed')}</strong><span className="small">{myt}</span></div>
  }
  const p = countdownParts(ms)
  const unit = (n: number, k: 'countdownUnitD' | 'countdownUnitH' | 'countdownUnitM' | 'countdownUnitS') => (
    <span className="r1-cd-unit"><b>{String(n).padStart(2, '0')}</b><i>{t(k)}</i></span>
  )
  return (
    <div className="banner r1-countdown-bar" role="timer" aria-label={`${t('countdownTitle')} ${p.d} days ${p.h} hours ${p.m} minutes. ${myt}`} data-tour="countdown">
      <span className="small">{t('countdownTitle')}</span>
      <span className="r1-cd" aria-hidden="true">{unit(p.d, 'countdownUnitD')}{unit(p.h, 'countdownUnitH')}{unit(p.m, 'countdownUnitM')}{unit(p.s, 'countdownUnitS')}</span>
      <span className="small">{myt}</span>
    </div>
  )
}

/** The scoring status: counts. The judge's teams are listed right below, in the queue. */
export function StatusPanel({ status }: { status: JudgeStatus }) {
  const { t } = useCfg()
  const count = (n: number, k: 'statusSubmittedCount' | 'statusDraftCount' | 'statusTodoCount', cls: string) => (
    <div className={`r1-stat ${cls}`}><strong>{n}</strong><span className="small">{t(k)}</span></div>
  )
  return (
    <section className="card r1-status" aria-label={t('statusTitle')} data-tour="status">
      <h2>{t('statusTitle')}</h2>
      <div className="r1-stats">
        <div className="r1-stat"><strong>{status.assigned}</strong><span className="small">{t('statusAssigned')}</span></div>
        {count(status.submitted, 'statusSubmittedCount', 'submitted')}
        {count(status.draft, 'statusDraftCount', 'draft')}
        {count(status.todo, 'statusTodoCount', 'todo')}
      </div>
      {status.assigned > 0 && status.submitted === status.assigned && <p className="banner" role="status">{t('statusAllDone')}</p>}
    </section>
  )
}

/** The admin-set guide video: a card with one button that plays it in place; the new-tab link is always there. */
export function GuideVideo() {
  const { c, t } = useCfg()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const url = c.home.guideVideoUrl
  if (!url) return null
  const embed = videoEmbed(url)
  const label = c.home.guideVideoTitle || t('guideVideoButton')
  const inApp = c.viewer.enabled && embed.kind !== 'none'
  return (
    <section className="card r1-guide-video" aria-label={label} data-tour="guide-video">
      {inApp
        ? <button className="primary" aria-expanded={open} onClick={() => { setFailed(false); setOpen(!open) }}>{open ? t('guideVideoHide') : label}</button>
        : <a className="primary" href={url} target="_blank" rel="noopener noreferrer">{label}</a>}
      {inApp && open && (
        <div className="r1-viewer-box">
          {embed.kind === 'video' && !failed && <video className="r1-frame" src={embed.src} controls playsInline preload="metadata" onError={() => setFailed(true)} />}
          {embed.kind === 'frame' && <iframe className="r1-frame" src={embed.src} title={label} loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="strict-origin-when-cross-origin" allow="fullscreen; picture-in-picture" allowFullScreen />}
          {(failed || embed.kind === 'pdf') && <p className="banner small" role="status">{t('pdfFailed')}</p>}
          <p className="row"><a className="chip" href={url} target="_blank" rel="noopener noreferrer">{t('openNewTab')}</a></p>
        </div>
      )}
    </section>
  )
}
