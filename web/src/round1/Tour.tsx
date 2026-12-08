// The guided tour: a step-by-step dialog at the bottom of the screen that highlights the part of the screen it talks
// about (when that part is on screen). Step text comes from the configuration. Next/Back buttons and the arrow keys
// move, Esc or Skip stops. "Finished" is remembered on the device so the home can offer a replay.
import { useEffect, useState } from 'react'
import { useCfg } from './config'
import type { TourStep } from './domain/tour'
import { GuideBody } from './JudgeHome'
import { Modal } from './Modal'

const doneKey = (id: string) => `r1-tour-done:${id}`
export const isTourDone = (id: string): boolean => { try { return localStorage.getItem(doneKey(id)) === '1' } catch { return false } }
const markTourDone = (id: string) => { try { localStorage.setItem(doneKey(id), '1') } catch { /* private mode */ } }

/** Tour state for one person on this device: open/closed and whether it was finished. */
export function useTour(id: string) {
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(() => isTourDone(id))
  return {
    open, done,
    start: () => setOpen(true),
    close: (finished: boolean) => { setOpen(false); if (finished) { markTourDone(id); setDone(true) } },
  }
}

const reduced = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: (finished: boolean) => void }) {
  const { t } = useCfg()
  const [i, setI] = useState(0)
  const step = steps[i]
  const last = i === steps.length - 1

  // Highlight the part of the screen this step is about, when it exists on the current screen.
  useEffect(() => {
    if (!step?.target) return
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
    if (!el) return
    el.classList.add('tour-hl')
    el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' })
    return () => el.classList.remove('tour-hl')
  }, [step])

  if (!step) return null
  const next = () => (last ? onClose(true) : setI(i + 1))
  const back = () => setI(Math.max(0, i - 1))
  return (
    <Modal labelledBy="r1-tour-title" onClose={() => onClose(false)} className="r1-tour" dismissOnBackdrop={false} dim={false}>
      <div onKeyDown={(e) => { if (e.key === 'ArrowRight') { e.preventDefault(); next() } else if (e.key === 'ArrowLeft') { e.preventDefault(); back() } }}>
        <p className="small muted r1-tour-count" aria-live="polite">{t('tourTitle')} · {t('tourStep', { n: i + 1, total: steps.length })}</p>
        <h2 id="r1-tour-title">{step.title}</h2>
        <div className="r1-tour-body"><GuideBody body={step.body} /></div>
        <div className="r1-tour-actions">
          <button className="link" onClick={() => onClose(false)}>{t('tourSkip')}</button>
          <span className="r1-tour-nav">
            <button className="secondary" disabled={i === 0} onClick={back}>{t('tourBack')}</button>
            <button className="primary" onClick={next}>{last ? t('tourFinish') : t('tourNext')}</button>
          </span>
        </div>
      </div>
    </Modal>
  )
}

/** The ? button that starts the tour. */
export function HelpButton({ onClick }: { onClick: () => void }) {
  const { t } = useCfg()
  return <button className="help-btn" onClick={onClick} aria-label={t('tourTake')} title={t('tourTake')} data-tour="help">?</button>
}
