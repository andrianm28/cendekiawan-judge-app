import { describe, expect, it } from 'vitest'
import { initialCue, stepCue, type CueState } from './stageSound'

/** Feed a list of [left, paused] samples for one run; return the cues fired. */
const run = (samples: [number, boolean?][], key = 'f1@a', from: CueState = initialCue()) => {
  let s = from
  const out: (string | null)[] = []
  for (const [left, paused] of samples) {
    const r = stepCue(s, key, left, !!paused)
    s = r.state
    out.push(r.cue)
  }
  return { out, s }
}

describe('stage timer cues', () => {
  it('fires warn at 60, warn2 at 15 and end at 0, once each', () => {
    const { out } = run([[62], [60], [59], [16], [15], [15], [14], [1], [0], [0]])
    expect(out.filter(Boolean)).toEqual(['warn', 'warn2', 'end'])
  })
  it('loaded at 40 s: no 60 s beep, still 15 s and end', () => {
    expect(run([[40], [16], [15], [0]]).out.filter(Boolean)).toEqual(['warn2', 'end'])
  })
  it('a jump from 70 to 10 plays the 15 s cue only', () => {
    expect(run([[70], [10], [9]]).out.filter(Boolean)).toEqual(['warn2'])
  })
  it('fires once at 60 and once at 0, not on repeated samples', () => {
    const { out } = run([[62], [61], [60], [60], [60], [59], [16], [0], [0], [-3]])
    expect(out.filter(Boolean)).toEqual(['warn', 'end'])
    expect(out[2]).toBe('warn')
    expect(out[7]).toBe('end')
  })
  it('does not re-fire when the value wobbles around 60 (poll jitter)', () => {
    expect(run([[62], [60], [61], [60], [61], [60]]).out.filter(Boolean)).toEqual(['warn'])
  })
  it('stays silent when loaded under 15 s, but still sounds the end', () => {
    expect(run([[14], [13], [1], [0]]).out.filter(Boolean)).toEqual(['end'])
  })
  it('stays silent when loaded already at 0 or over', () => {
    expect(run([[0], [-1], [-2]]).out.filter(Boolean)).toEqual([])
  })
  it('does not fire while paused', () => {
    expect(run([[62], [60, true], [60, true]]).out.filter(Boolean)).toEqual([])
  })
  it('resets with a new clock (reset) or a new team, so cues fire again', () => {
    const a = run([[62], [60]])
    expect(stepCue(a.s, null, null, false).state).toEqual(initialCue())
    expect(run([[62], [60]], 'f1@a', stepCue(a.s, null, null, false).state).out.filter(Boolean)).toEqual(['warn'])
    expect(run([[62], [60]], 'f2@b', a.s).out.filter(Boolean)).toEqual(['warn'])
  })
  it('a jump past 60 straight to 0 plays only the end tone', () => {
    expect(run([[70], [0]]).out.filter(Boolean)).toEqual(['end'])
  })
})
