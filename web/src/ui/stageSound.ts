/** Audio cues for the stage timer: pure trigger logic plus Web Audio beeps. No audio files. */

export const WARN_AT = 60
export const WARN2_AT = 15

export type CueState = { key: string | null; prev: number | null; warned: boolean; warned2: boolean; ended: boolean }
export const initialCue = (): CueState => ({ key: null, prev: null, warned: false, warned2: false, ended: false })

/**
 * Next cue state and the cue to play now, if any. `key` identifies one team run (team + start time);
 * a new key, or no running clock (`left` null), resets the flags. A cue fires only when the countdown
 * is seen crossing the line (so a page that loads already under 60 s stays silent), once per run,
 * and never while paused.
 */
export function stepCue(s: CueState, key: string | null, left: number | null, paused: boolean): { state: CueState; cue: 'warn' | 'warn2' | 'end' | null } {
  if (key === null || left === null) return { state: initialCue(), cue: null }
  const base = s.key === key ? s : { ...initialCue(), key }
  const prev = base.prev
  let { warned, warned2, ended } = base
  let cue: 'warn' | 'warn2' | 'end' | null = null
  if (!paused && prev !== null) {
    if (!ended && prev > 0 && left <= 0) { ended = true; warned = true; warned2 = true; cue = 'end' }
    else if (!warned2 && prev > WARN2_AT && left <= WARN2_AT && left > 0) { warned2 = true; warned = true; cue = 'warn2' }
    else if (!warned && prev > WARN_AT && left <= WARN_AT && left > 0) { warned = true; cue = 'warn' }
  }
  return { state: { key, prev: left, warned, warned2, ended }, cue }
}

type Ctx = AudioContext
let ctx: Ctx | null = null
const getCtx = (): Ctx | null => {
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!C) return null
      ctx = new C()
    }
    if (ctx.state === 'suspended') void ctx.resume().catch(() => { /* blocked: stay silent */ })
    return ctx
  } catch {
    return null
  }
}

/** One tone: `at` seconds from now, `dur` seconds long, with a short fade to avoid clicks. */
function tone(c: Ctx, freq: number, at: number, dur: number) {
  const o = c.createOscillator()
  const g = c.createGain()
  const t0 = c.currentTime + at
  o.frequency.value = freq
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g)
  g.connect(c.destination)
  o.start(t0)
  o.stop(t0 + dur + 0.05)
}

export function playCue(cue: 'test' | 'warn' | 'warn2' | 'end') {
  try {
    const c = getCtx()
    if (!c) return
    if (cue === 'end') tone(c, 660, 0, 1.5)
    else if (cue === 'warn2') tone(c, 1320, 0, 0.18)
    else if (cue === 'warn') { tone(c, 880, 0, 0.18); tone(c, 880, 0.3, 0.18) }
    else tone(c, 880, 0, 0.15)
  } catch {
    /* audio blocked or unsupported: stay silent */
  }
}

const KEY = 'stage-sound'
export const loadSound = () => { try { return localStorage.getItem(KEY) === 'on' } catch { return false } }
export const saveSound = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* storage blocked */ } }
