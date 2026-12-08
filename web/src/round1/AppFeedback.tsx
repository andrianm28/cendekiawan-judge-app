// "Send feedback": judges tell the organisers what is wrong with, or confusing in, the judging app.
// Local-first like scores: a message is saved on the device first and sent when the network allows.
// It never touches score sheets, locks or results.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Round1Api } from './api'
import { useCfg } from './config'
import { Modal } from './Modal'
import { ApiError, type AppFeedback } from './types'

export interface Pending { id: string; category: string; text: string; screen: string; device: string; at: string }

const qKey = (judgeId: string) => `r1-feedback-queue:${judgeId}`
const readQueue = (judgeId: string): Pending[] => { try { return JSON.parse(localStorage.getItem(qKey(judgeId)) ?? '[]') as Pending[] } catch { return [] } }
const writeQueue = (judgeId: string, q: Pending[]) => { try { localStorage.setItem(qKey(judgeId), JSON.stringify(q)) } catch { /* storage full or private mode: kept in memory only */ } }
const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)
export const deviceInfo = (): string => `${navigator.userAgent} | viewport ${window.innerWidth}x${window.innerHeight}`

/** The judge's feedback state on this device: what the server holds plus what is still waiting to be sent. */
export function useAppFeedback(api: Round1Api, judgeId: string, enabled: boolean, syncMs: number) {
  const [sent, setSent] = useState<AppFeedback[]>([])
  const [queue, setQueue] = useState<Pending[]>(() => readQueue(judgeId))
  const busy = useRef(false)

  const flush = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      let q = readQueue(judgeId)
      for (const p of q) {
        try {
          await api.sendFeedback(p)
        } catch (e) {
          // 400/403: the server will never take it (switched off, bad category): drop it. Anything else: try again later.
          if (!(e instanceof ApiError && (e.status === 400 || e.status === 403))) break
        }
        q = readQueue(judgeId).filter((x) => x.id !== p.id)
        writeQueue(judgeId, q)
        setQueue(q)
      }
      if (enabled) { try { setSent(await api.listFeedback()) } catch { /* offline: keep the last list */ } }
    } finally { busy.current = false }
  }, [api, judgeId, enabled])

  useEffect(() => {
    const first = setTimeout(() => void flush(), 0)
    const t = setInterval(() => void flush(), Math.max(syncMs, 4000))
    return () => { clearTimeout(first); clearInterval(t) }
  }, [flush, syncMs])

  /** Save on the device, then try to send. Resolves 'sent' or 'queued'. */
  const send = useCallback(async (p: Omit<Pending, 'id' | 'at' | 'device'>): Promise<'sent' | 'queued'> => {
    const item: Pending = { ...p, id: newId(), at: new Date().toISOString(), device: deviceInfo() }
    const q = [...readQueue(judgeId), item]
    writeQueue(judgeId, q)
    setQueue(q)
    // flush() may be mid-run; wait for it, then run once more so this item is tried.
    while (busy.current) await new Promise((r) => setTimeout(r, 50))
    await flush()
    return readQueue(judgeId).some((x) => x.id === item.id) ? 'queued' : 'sent'
  }, [flush, judgeId])

  return { sent, queue, send }
}
export type AppFeedbackState = ReturnType<typeof useAppFeedback>

/** The header button. Renders nothing while the setting is off. */
export function FeedbackButton({ onClick }: { onClick: () => void }) {
  const { c } = useCfg()
  if (!c.appFeedback.enabled) return null
  return <button className="fb-btn" onClick={onClick} data-tour="feedback-btn" aria-label={c.appFeedback.buttonLabel} title={c.appFeedback.buttonLabel}><span className="fb-ico" aria-hidden="true">💬</span><span className="fb-label">{c.appFeedback.buttonLabel}</span></button>
}

export function FeedbackModal({ state, screen, onClose }: { state: AppFeedbackState; screen: string; onClose: () => void }) {
  const { c, t } = useCfg()
  const f = c.appFeedback
  const [category, setCategory] = useState(f.categories[0]?.id ?? '')
  const [where, setWhere] = useState(screen)
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<'edit' | 'sending' | 'sent' | 'queued'>('edit')
  const catName = (id: string) => f.categories.find((x) => x.id === id)?.name ?? id
  const submit = async () => {
    setPhase('sending')
    const r = await state.send({ category, text: text.trim(), screen: where.trim().slice(0, 200) })
    setText('')
    setPhase(r)
  }
  const mine = [
    ...state.queue.map((p) => ({ id: p.id, at: p.at, category: p.category, text: p.text, waiting: true })),
    ...state.sent.filter((s) => !state.queue.some((p) => p.id === s.id)).map((s) => ({ id: s.id, at: s.at, category: s.category, text: s.text, waiting: false })),
  ]
  return (
    <Modal labelledBy="r1-fb-title" onClose={onClose} className="r1-fb">
      <div className="r1-modal-head">
        <h2 id="r1-fb-title">{f.title}</h2>
        <button className="secondary" onClick={onClose}>{t('appFeedbackCancel')}</button>
      </div>
      {phase === 'sent' || phase === 'queued' ? (
        <div role="status">
          <p>{phase === 'sent' ? f.thanks : t('appFeedbackQueued')}</p>
          <button className="secondary" onClick={() => setPhase('edit')}>{t('appFeedbackAnother')}</button>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void submit() }}>
          <label className="set-field"><span>{t('appFeedbackCategory')}</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {f.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select></label>
          <label className="set-field"><span>{t('appFeedbackScreen')}</span>
            <input type="text" value={where} maxLength={200} onChange={(e) => setWhere(e.target.value)} /></label>
          <label className="set-field"><span>{t('appFeedbackText')}</span>
            <textarea rows={5} required value={text} maxLength={f.maxLen} placeholder={f.placeholder} onChange={(e) => setText(e.target.value)} /></label>
          <span className="muted small">{t('teamFeedbackCount', { n: text.length, max: f.maxLen })} · {t('appFeedbackDevice')}</span>
          <div className="row">
            <button type="submit" className="primary compact" disabled={!text.trim() || phase === 'sending'}>{phase === 'sending' ? t('appFeedbackSending') : t('appFeedbackSend')}</button>
          </div>
        </form>
      )}
      <h3>{t('appFeedbackMine')}</h3>
      {mine.length === 0 ? <p className="muted">{t('appFeedbackNone')}</p> : (
        <ul className="fb-list">
          {mine.map((m) => (
            <li key={m.id}>
              <span className="muted small">{m.at.slice(0, 16).replace('T', ' ')} UTC · {catName(m.category)}{m.waiting ? ` · ${t('appFeedbackWaiting')}` : ''}</span>
              <p>{m.text}</p>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
