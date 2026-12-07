import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EventCtx } from './context'
import { presetConfig } from './presets'
import { UM_OCT_2026 } from './presets/um-oct-2026'
import type { EventConfig } from './types'
import { Api } from '../sync/api'
import { Login } from '../ui/Login'
import { ScoreForm } from '../ui/ScoreForm'
import { TeamList } from '../ui/TeamList'

const render = (ev: EventConfig, node: React.ReactNode) =>
  renderToStaticMarkup(<EventCtx.Provider value={{ ev, version: 1, reload: () => undefined }}>{node}</EventCtx.Provider>)

describe('screens read the event configuration', () => {
  it('login shows the configured event, venue, dates and texts', () => {
    const ev = presetConfig('grand-finale-dec-2026')!
    ev.texts.loginTitle = 'Masukkan PIN anda'
    ev.texts.loginHint = 'Ask the desk'
    const html = render(ev, <Login api={new Api('http://x')} onLogin={() => undefined} />)
    for (const s of ['CendekiAwan National Bedrock Hackathon', 'Grand Finale', 'The Gardens Ballroom, Mid Valley, Kuala Lumpur', '16–18 December 2026', 'Masukkan PIN anda', 'Ask the desk']) expect(html).toContain(s)
    expect(html).not.toContain('Universiti Malaya')
  })

  it('the UM preset still shows the 20 Oct 2026 login exactly as before', () => {
    const html = render(UM_OCT_2026, <Login api={new Api('http://x')} onLogin={() => undefined} />)
    for (const s of ['Grand Finale of AWS CendekiAwan Bedrock AI Solution', 'Universiti Malaya · Tuesday, 20 October 2026', 'Enter your PIN']) expect(html).toContain(s)
  })

  it('the score sheet follows the configured rubric, pitch length and level names', () => {
    const ev = presetConfig('grand-finale-dec-2026')!
    ev.pitch.seconds = 420
    ev.rubric.levelNames = ['Weak', 'Okay', 'Strong', 'Superb']
    ev.rubric.criteria = ev.rubric.criteria.slice(0, 2).map((c, i) => ({ ...c, name: `Custom ${i}`, segment: 'Only one' }))
    const html = render(ev, <ScoreForm team={ev.teams[0]} record={undefined} locked={false} onChange={() => undefined} onBack={() => undefined} />)
    for (const s of ['Custom 0', 'Custom 1', 'Superb', 'Only one', 'whole 7 minutes', 'Score all 2 criteria']) expect(html).toContain(s)
    expect(html).not.toContain('Real problem')
    expect((html.match(/role="radiogroup"/g) ?? []).length).toBe(2)
  })

  it('the team list counts the configured teams and pitch minutes', () => {
    const ev = presetConfig('grand-finale-dec-2026')!
    const judge = { id: 'j1', name: 'Judge One', group: 0, category: '' }
    const html = render(ev, <TeamList judge={judge} teams={ev.teams} records={[]} onOpen={() => undefined} onLogout={() => undefined} />)
    for (const s of ['All 10 teams', '0 of 10 submitted · up to 5 minutes each', 'Finalist 10']) expect(html).toContain(s)
  })
})
