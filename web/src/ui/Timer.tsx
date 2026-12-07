import { useEffect, useState } from 'react'
import { elapsedSeconds, type TimerClock } from '../domain/runOrder'
import { text as tx } from '../event/config'
import { useEvent } from '../event/context'
import { fmt as fill } from '../event/texts'

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/**
 * Pitch timer (config.pitch.seconds; amber at pitch.warnSeconds left): a reminder for the judge, not an enforcer.
 * With `clock` (on this device's clock, or null when not started) it follows the
 * operator's timer, including a pause between the deck and the video, and has no
 * buttons; without it the judge taps to start and reset.
 */
export function Timer({ clock: driven }: { clock?: TimerClock | null }) {
  const ev = useEvent()
  const LIMIT = ev.pitch.seconds
  const minutes = Math.round(LIMIT / 6) / 10
  const [own, setOwn] = useState<number | null>(null)
  const clock = driven === undefined ? (own === null ? null : { startedAt: own, pausedAt: null, pausedMs: 0 }) : driven
  const running = !!clock && clock.pausedAt === null
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    setNow(Date.now())
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [running, clock?.startedAt, clock?.pausedAt, clock?.pausedMs])

  if (!clock) {
    if (driven === null) return <span className="timer idle" title={tx(ev, 'timerOperator')}>⏱ {fmt(LIMIT)}</span>
    return <button className="timer" onClick={() => setOwn(Date.now())} aria-label={fill(tx(ev, 'timerStart'), { minutes })}>⏱ {fmt(LIMIT)}</button>
  }
  const left = LIMIT - elapsedSeconds(clock, now)
  const paused = clock.pausedAt !== null
  const cls = paused ? 'timer paused' : left <= 0 ? 'timer over' : left <= ev.pitch.warnSeconds ? 'timer warn' : 'timer on'
  const text = `${paused ? '⏸ ' : ''}${left >= 0 ? fmt(left) : `+${fmt(-left)}`}`
  if (driven !== undefined) return <span className={cls} aria-live="off" title={paused ? tx(ev, 'paused') : undefined}>{text}</span>
  return (
    <button className={cls} onClick={() => setOwn(null)} aria-label={tx(ev, 'timerReset')} aria-live="off">{text}</button>
  )
}
