// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EventCtx } from '../event/context'
import { validateConfig } from '../event/config'
import { FINALE_UM_DEC_2026 as fin } from '../event/presets/finale-um-dec-2026'
import { UM_OCT_2026 } from '../event/presets/um-oct-2026'
import { GRAND_FINALE_DEC_2026 } from '../event/presets/grand-finale-dec-2026'
import { FINALE_CRITERIA } from '../finale/domain/rubric'
import type { EventConfig } from '../event/types'
import { ScoreForm } from './ScoreForm'

afterEach(cleanup)

const view = (ev: EventConfig) => render(
  <EventCtx.Provider value={{ ev, version: 1, reload: () => undefined }}>
    <ScoreForm team={ev.teams[0]} record={undefined} locked={false} onChange={() => undefined} onBack={() => undefined} />
  </EventCtx.Provider>,
)

describe('finale criterion guide', () => {
  it('has a guide for each of the 8 criteria and keeps levels, ids and points as in the rubric', () => {
    expect(fin.rubric.criteria.map((c) => c.key)).toEqual(['a1', 'a2', 'b1', 'b2', 'b3', 'b4', 'c1', 'c2'])
    for (const c of fin.rubric.criteria) {
      expect(c.stageGuide?.asks && c.stageGuide.look && c.stageGuide.decide && c.stageGuide.tip).toBeTruthy()
      const src = FINALE_CRITERIA.find((x) => x.key === c.key)!
      expect(c.points).toBe(src.weight)
      expect(c.levels).toEqual({ 1: src.levels[1], 2: src.levels[2], 3: src.levels[3], 4: src.levels[4] })
    }
  })
  it('never mentions weights, ties, validators or AI', () => {
    const all = JSON.stringify(fin.rubric.criteria.map((c) => c.stageGuide)).toLowerCase()
    for (const w of ['weight', 'tie', 'validator', 'verified', 'kiro', ' ai check', 'points']) expect(all).not.toContain(w)
  })
  it('keeps the judges rules', () => {
    const g = (k: string) => JSON.stringify(fin.rubric.criteria.find((c) => c.key === k)!.stageGuide)
    expect(g('a1')).toContain('2 at most')
    expect(g('a2')).toContain('6:00')
    expect(g('b1')).toContain('count the same')
    expect(g('b1')).not.toContain('0:45')
    expect(g('b2')).toContain('One improvement only')
    expect(g('b4')).toContain('Bedrock')
  })
  it('survives the config validator', () => {
    const { judges, ...stored } = fin
    const r = validateConfig({ ...stored, judges })
    expect(r.errors).toEqual([])
    expect(r.config!.rubric.criteria.map((c) => c.stageGuide)).toEqual(fin.rubric.criteria.map((c) => c.stageGuide))
  })
  it('rejects a guide that is not an object', () => {
    const { judges, ...stored } = fin
    const bad = structuredClone(stored)
    ;(bad.rubric.criteria[0] as unknown as { stageGuide: unknown }).stageGuide = 'x'
    expect(validateConfig({ ...bad, judges }).errors.map((e) => e.path)).toContain('rubric.criteria[0].stageGuide')
  })
  it('is collapsed by default and opens and closes with the Guide button', () => {
    view(fin)
    const btns = screen.getAllByRole('button', { name: 'Guide' })
    expect(btns).toHaveLength(8)
    expect(btns[0].getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('.guide-panel')).toBeNull()
    fireEvent.click(btns[0])
    expect(btns[0].getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelectorAll('.guide-panel')).toHaveLength(1)
    expect(document.querySelector('.guide-panel')!.textContent).toContain('How to decide between levels')
    fireEvent.click(btns[0])
    expect(document.querySelector('.guide-panel')).toBeNull()
  })
  it('Round 1 style presets show no guide button', () => {
    for (const ev of [UM_OCT_2026, GRAND_FINALE_DEC_2026]) {
      view(ev)
      expect(screen.queryByRole('button', { name: /guide/i })).toBeNull()
      cleanup()
    }
  })
})
