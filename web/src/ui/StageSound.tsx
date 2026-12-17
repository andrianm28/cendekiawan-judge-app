import { useEffect, useRef, useState } from 'react'
import { elapsedSeconds, type TimerClock } from '../domain/runOrder'
import { initialCue, loadSound, playCue, saveSound, stepCue } from './stageSound'

/**
 * Corner toggle plus the audio cues for the stage timer. Off by default, remembered on this device.
 * Turning it on plays a test beep, which is also the tap browsers need to allow audio.
 */
export function StageSound({ clock, runKey, limit }: { clock: TimerClock | null; runKey: string | null; limit: number }) {
  const [on, setOn] = useState(loadSound)
  const [now, setNow] = useState(Date.now())
  const cue = useRef(initialCue())
  const onRef = useRef(on)
  onRef.current = on
  const running = !!clock && clock.pausedAt === null

  useEffect(() => {
    setNow(Date.now())
    if (!running) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [running, clock?.startedAt, clock?.pausedMs])

  useEffect(() => {
    const left = clock ? limit - elapsedSeconds(clock, now) : null
    const r = stepCue(cue.current, clock ? runKey : null, left, !!clock && clock.pausedAt !== null)
    cue.current = r.state
    if (r.cue && onRef.current) playCue(r.cue)
  }, [clock, runKey, limit, now])

  const toggle = () => {
    const next = !on
    setOn(next)
    saveSound(next)
    if (next) playCue('test')
  }
  return (
    <button type="button" className="stage-sound" onClick={(e) => { e.stopPropagation(); toggle() }} onDoubleClick={(e) => e.stopPropagation()} aria-pressed={on}>
      {on ? '🔊 Sound on' : '🔇 Sound off'}
    </button>
  )
}
