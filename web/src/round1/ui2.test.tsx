// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfigContext } from './config'
import { CriterionGuideModal } from './CriterionGuide'
import { validateConfig } from './domain/config'
import { criterionGuide } from './domain/criterionGuide'
import { defaultConfig, type Round1Config } from './domain/defaults'
import { Countdown, countdownParts } from './JudgeHome'
import { Modal } from './Modal'
import { RubricForm } from './RubricForm'
import { Tour, isTourDone, useTour } from './Tour'
import type { Entry } from './types'

afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear() })

const wrap = (config: Round1Config, node: React.ReactNode) => <ConfigContext.Provider value={{ config, version: 1 }}>{node}</ConfigContext.Provider>
const entry: Entry = { id: 'e1', teamName: 'T', appName: 'A', university: 'U', category: 'health', appUrl: 'https://app.example/x', deckUrl: 'https://x.example/d.pdf', videoUrl: 'https://x.example/v.mp4' }

describe('countdown', () => {
  it('splits a span into days, hours, minutes and seconds', () => {
    expect(countdownParts(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000)).toEqual({ d: 2, h: 3, m: 4, s: 5 })
    expect(countdownParts(-5000)).toEqual({ d: 0, h: 0, m: 0, s: 0 })
  })
  it('ticks every second, reads the configured deadline, and says Judging closed after it', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'))
    const config = defaultConfig()
    config.judgeDeadlineAt = '2030-01-01T00:00:03Z'
    const { container } = render(wrap(config, <Countdown />))
    expect(container.querySelector('.r1-cd')?.textContent).toBe('00d00h00m03s')
    expect(container.textContent).toContain('MYT')
    act(() => { vi.advanceTimersByTime(1000) })
    expect(container.querySelector('.r1-cd')?.textContent).toBe('00d00h00m02s')
    act(() => { vi.advanceTimersByTime(2000) })
    expect(container.textContent).toContain('Judging closed')
    expect(container.querySelector('.r1-cd')).toBeNull()
  })
  it('shows nothing without a deadline', () => {
    const config = defaultConfig()
    config.judgeDeadlineAt = ''
    expect(render(wrap(config, <Countdown />)).container.textContent).toBe('')
  })
})

describe('modal', () => {
  const open = (onClose = vi.fn()) => {
    render(<div><button>opener</button><Modal labelledBy="t" onClose={onClose}><h2 id="t">Title</h2><button>one</button><button>two</button></Modal></div>)
    return onClose
  }
  it('moves focus in, traps Tab, closes on Esc and on a tap outside', () => {
    const onClose = open()
    const one = screen.getByText('one'), two = screen.getByText('two')
    expect(document.activeElement).toBe(one)
    two.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(one)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(two)
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement!)
    expect(onClose).toHaveBeenCalledTimes(2)
    fireEvent.mouseDown(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('criterion scoring guide', () => {
  it('every default criterion has what it asks, how to assess, sources and the evidence for a 4', () => {
    for (const cr of defaultConfig().rubric.criteria) {
      const g = criterionGuide(cr)
      expect(g.asks).not.toBe('')
      expect(g.how).not.toBe('')
      expect(g.evidence4).not.toBe('')
      expect(g.sources.length).toBeGreaterThan(0)
    }
  })
  it('the popup shows levels 1-4, how to assess, the evidence for a 4, the source buttons, and never a weight', () => {
    const config = defaultConfig()
    const cr = config.rubric.criteria[0]
    const onView = vi.fn()
    const { container } = render(wrap(config, <CriterionGuideModal criterion={cr} entry={entry} onClose={() => undefined} onView={onView} />))
    for (const l of ['1', '2', '3', '4']) expect(container.textContent).toContain(cr.levels[l as '1'])
    expect(container.textContent).toContain('Poor')
    expect(container.textContent).toContain(criterionGuide(cr).evidence4)
    expect(container.textContent).toContain('How to find the evidence')
    expect(container.textContent).not.toMatch(/\d+(\.\d)?\s?%|weight|points/i)
    fireEvent.click(screen.getByText('Deck (PDF)'))
    expect(onView).toHaveBeenCalledWith('deck')
    fireEvent.click(screen.getByText('Demo video'))
    expect(onView).toHaveBeenCalledWith('video')
  })
  it('the App source is a new-tab link, and a source with no link is not offered', () => {
    const config = defaultConfig()
    const cr = config.rubric.criteria.find((x) => x.key === 'd3')!
    render(wrap(config, <CriterionGuideModal criterion={cr} entry={{ ...entry, deckUrl: '' }} onClose={() => undefined} onView={() => undefined} />))
    const app = screen.getByText('App') as HTMLAnchorElement
    expect(app.getAttribute('href')).toBe('https://app.example/x')
    expect(app.getAttribute('target')).toBe('_blank')
    expect(screen.queryByText('Deck (PDF)')).toBeNull()
  })
  it('a rubric stored without guides falls back to the seed, then to the question', () => {
    expect(criterionGuide({ key: 'd1', question: 'Q?' }).asks).toContain('real problem')
    expect(criterionGuide({ key: 'zz', question: 'Q?' })).toMatchObject({ asks: 'Q?', sources: [] })
  })
  it('the rubric form has an info button per criterion that opens its guide', () => {
    const config = defaultConfig()
    const onInfo = vi.fn()
    render(wrap(config, <RubricForm sheet={{}} note="" disabled={false} onPick={() => undefined} onNote={() => undefined} onInfo={onInfo} />))
    const buttons = screen.getAllByRole('button', { name: /^Scoring guide for / })
    expect(buttons).toHaveLength(8)
    fireEvent.click(buttons[2])
    expect(onInfo).toHaveBeenCalledWith(config.rubric.criteria[2].key)
  })
  it('validates the guide: unknown source, unknown field, and accepts a rubric without a guide', () => {
    const c = defaultConfig()
    expect(validateConfig(c).errors).toEqual([])
    const bad = structuredClone(c) as unknown as { rubric: { criteria: { guide: Record<string, unknown> }[] } }
    bad.rubric.criteria[0].guide.sources = ['deck', 'tv']
    bad.rubric.criteria[1].guide.weight = 5
    const paths = validateConfig(bad).errors.map((e) => e.path)
    expect(paths).toEqual(expect.arrayContaining(['rubric.criteria[0].guide.sources', 'rubric.criteria[1].guide.weight']))
    const old = structuredClone(c) as unknown as { rubric: { criteria: Record<string, unknown>[] } }
    old.rubric.criteria.forEach((x) => delete x.guide)
    expect(validateConfig(old).errors).toEqual([])
  })
})

describe('guided tour', () => {
  const config = defaultConfig()
  it('covers the whole judge journey, in English, without weights', () => {
    const all = config.tour.steps.map((s) => `${s.title} ${s.body}`).join(' ').toLowerCase()
    for (const w of ['pin', 'guide', 'status', 'countdown', 'team', 'deck', 'video', 'app', 'criteri', 'submit', 'offline', 'sync', 'deadline', 'change a score']) expect(all).toContain(w)
    expect(all).not.toMatch(/weight|\d%/)
    expect(all).not.toMatch(/\b(yang|dan|tidak|nilai)\b/)
  })
  it('moves with Next, Back and the arrow keys, finishes, and can be skipped with Esc or Skip', () => {
    const onClose = vi.fn()
    render(wrap(config, <Tour steps={config.tour.steps} onClose={onClose} />))
    const total = config.tour.steps.length
    expect(screen.getByText(`Guided tour · Step 1 of ${total}`)).toBeTruthy()
    expect((screen.getByText('Back') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Next'))
    expect(screen.getByText(`Guided tour · Step 2 of ${total}`)).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog').firstElementChild!, { key: 'ArrowRight' })
    expect(screen.getByText(`Guided tour · Step 3 of ${total}`)).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('dialog').firstElementChild!, { key: 'ArrowLeft' })
    expect(screen.getByText(`Guided tour · Step 2 of ${total}`)).toBeTruthy()
    for (let i = 2; i < total; i++) fireEvent.click(screen.getByText('Next'))
    fireEvent.click(screen.getByText('Finish'))
    expect(onClose).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByText('Skip tour'))
    expect(onClose).toHaveBeenLastCalledWith(false)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenLastCalledWith(false)
  })
  it('highlights the screen part a step names, when it is on screen', () => {
    const steps = [{ title: 'S', body: 'b', target: 'status' }]
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { container, unmount } = render(wrap(config, <><div data-tour="status" id="x" /><Tour steps={steps} onClose={() => undefined} /></>))
    expect(container.querySelector('#x')?.classList.contains('tour-hl')).toBe(true)
    expect(scroll).toHaveBeenCalled()
    unmount()
  })
  it('remembers that a judge finished it, per judge, and can replay', () => {
    function Probe({ id }: { id: string }) {
      const t = useTour(id)
      return <><span data-testid="s">{String(t.done)}/{String(t.open)}</span><button onClick={t.start}>start</button><button onClick={() => t.close(true)}>fin</button></>
    }
    render(<Probe id="j1" />)
    expect(screen.getByTestId('s').textContent).toBe('false/false')
    fireEvent.click(screen.getByText('start'))
    expect(screen.getByTestId('s').textContent).toBe('false/true')
    fireEvent.click(screen.getByText('fin'))
    expect(screen.getByTestId('s').textContent).toBe('true/false')
    expect(isTourDone('j1')).toBe(true)
    expect(isTourDone('j2')).toBe(false)
    fireEvent.click(screen.getByText('start'))
    expect(screen.getByTestId('s').textContent).toBe('true/true')
  })
  it('validates tour settings', () => {
    const c = structuredClone(config) as unknown as { tour: { steps: Record<string, unknown>[] } }
    c.tour.steps[0].target = 'Bad Target!'
    c.tour.steps[1].title = ''
    const paths = validateConfig(c).errors.map((e) => e.path)
    expect(paths).toEqual(expect.arrayContaining(['tour.steps[0].target', 'tour.steps[1].title']))
    const older = structuredClone(config) as unknown as Record<string, unknown>
    delete older.tour
    expect(validateConfig(older).errors).toEqual([])
    expect(validateConfig(older).config?.tour.steps.length).toBeGreaterThan(8)
  })
})
