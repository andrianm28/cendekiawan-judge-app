// Judge home: the short usage guide (EN/ID, text from the configuration) and the judge's own scoring status.
import { useEffect, useState, type ReactNode } from 'react'
import { useCfg } from './config'
import type { GuideLang, GuideSection } from './domain/guide'
import { fmtLocal, fmtMyt, timeLeft, type JudgeStatus } from './logic'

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

export function Guide({ sections, lang, onLang }: { sections: Record<GuideLang, GuideSection[]>; lang: GuideLang; onLang: (l: GuideLang) => void }) {
  const { t } = useCfg()
  const [open, setOpen] = useState(true)
  return (
    <section className="card r1-guide" aria-label={t('guideTitle')}>
      <div className="row r1-guide-head">
        <h2>{t('guideTitle')}</h2>
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('guideHide') : t('guideShow')}</button>
      </div>
      {open && (
        <>
          <div className="r1-chips" role="group" aria-label={t('langLabel')}>
            {(['en', 'id'] as const).map((l) => (
              <button key={l} className={lang === l ? 'chip on' : 'chip'} aria-pressed={lang === l} onClick={() => onLang(l)}>{t(l === 'en' ? 'langEn' : 'langId')}</button>
            ))}
          </div>
          {sections[lang].map((s, i) => (
            <details key={`${lang}${i}`} open={i === 0}>
              <summary>{s.title}</summary>
              <GuideBody body={s.body} />
            </details>
          ))}
        </>
      )}
    </section>
  )
}

/** The scoring status: counts and the judge deadline countdown. The judge's teams are listed right below, in the queue. */
export function StatusPanel({ status }: { status: JudgeStatus }) {
  const { c, t } = useCfg()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(id) }, [])
  const iso = c.judgeDeadlineAt
  const hasDeadline = !!iso && !Number.isNaN(Date.parse(iso))
  const ms = hasDeadline ? Date.parse(iso) - now : 0
  const count = (n: number, k: 'statusSubmittedCount' | 'statusDraftCount' | 'statusTodoCount', cls: string) => (
    <div className={`r1-stat ${cls}`}><strong>{n}</strong><span className="small">{t(k)}</span></div>
  )
  return (
    <section className="card r1-status" aria-label={t('statusTitle')}>
      <h2>{t('statusTitle')}</h2>
      <div className="r1-stats">
        <div className="r1-stat"><strong>{status.assigned}</strong><span className="small">{t('statusAssigned')}</span></div>
        {count(status.submitted, 'statusSubmittedCount', 'submitted')}
        {count(status.draft, 'statusDraftCount', 'draft')}
        {count(status.todo, 'statusTodoCount', 'todo')}
      </div>
      {status.assigned > 0 && status.submitted === status.assigned && <p className="banner" role="status">{t('statusAllDone')}</p>}
      {hasDeadline
        ? <p className={ms > 0 ? 'r1-countdown' : 'r1-countdown past'} role="status">
            {ms > 0 ? t('deadlineLine', { myt: fmtMyt(iso), local: fmtLocal(iso), left: timeLeft(ms) }) : t('deadlinePast', { myt: fmtMyt(iso) })}
          </p>
        : <p className="muted small">{t('statusNoDeadline')}</p>}
    </section>
  )
}
