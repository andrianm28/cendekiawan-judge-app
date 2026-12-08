import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createMockApi } from './mockApi'
import { ConfigContext } from './config'
import { defaultConfig } from './domain/defaults'
import { RubricForm } from './RubricForm'

describe('screens read their strings from the configuration', () => {
  it('RubricForm shows the configured criteria, level names, weights and note label', () => {
    const config = defaultConfig()
    config.rubric.levelNames = ['Weak', 'Okay', 'Strong', 'Superb']
    config.rubric.criteria = [10, 30].map((points, i) => ({
      key: `x${i}`, name: `Custom ${i}`, segment: 'Only', question: `Q${i}?`, points,
      levels: { '1': `a${i}`, '2': `b${i}`, '3': `c${i}`, '4': `d${i}` },
    }))
    config.texts.noteLabel = 'Say it in one line'
    const html = renderToStaticMarkup(
      <ConfigContext.Provider value={{ config, version: 1 }}>
        <RubricForm sheet={{ x0: 3 }} note="" disabled={false} onPick={() => undefined} onNote={() => undefined} />
      </ConfigContext.Provider>,
    )
    for (const s of ['Custom 0', 'Custom 1', 'Superb', 'Weak', 'Say it in one line', 'Only']) expect(html).toContain(s)
    // Weights are never shown to judges, whatever showWeights says.
    expect(html).not.toContain('25%')
    expect(html).not.toContain('75%')
    expect(html).not.toContain('Real problem')
    expect((html.match(/role="radiogroup"/g) ?? []).length).toBe(2)
    config.rubric.showWeights = false
    config.rubric.noteMaxLen = 0
    const quiet = renderToStaticMarkup(
      <ConfigContext.Provider value={{ config, version: 2 }}>
        <RubricForm sheet={{}} note="" disabled={false} onPick={() => undefined} onNote={() => undefined} />
      </ConfigContext.Provider>,
    )
    expect(quiet).not.toContain('25%')
    expect(quiet).not.toContain('Say it in one line')
  })

  it('the login screen gets the event name from the server, so renaming the event changes it', async () => {
    const base = createMockApi()
    const admin = base.withToken((await base.login('99999999')).token)
    const before = await base.publicConfig()
    const cur = (await admin.config()).config
    await admin.saveConfig({ ...cur, eventName: 'Spring Cup', texts: { ...cur.texts, loginTitle: 'Type your code' } })
    const after = await base.publicConfig()
    expect(before.eventName).not.toBe('Spring Cup')
    expect(after.eventName).toBe('Spring Cup')
    expect(after.texts.loginTitle).toBe('Type your code')
  })
})

describe('deadline in Malaysia time', () => {
  it('shows the UTC deadline as MYT (UTC+8)', async () => {
    const { toMyt } = await import('./logic')
    expect(toMyt('2026-12-08T04:00:00Z')).toBe('2026-12-08 12:00 MYT')
    expect(toMyt('2026-12-08T20:30:00Z')).toBe('2026-12-09 04:30 MYT')
    expect(toMyt('')).toBe('')
  })
})

describe('judge deadline line', () => {
  it('formats MYT, time left and the lock rule', async () => {
    const { fmtMyt, timeLeft } = await import('./logic')
    const { deadlineLocks } = await import('./domain/config')
    expect(fmtMyt('2026-12-10T10:00:00Z')).toBe('Thu 10 Dec 18:00')
    expect(timeLeft(2 * 86400_000 + 3 * 3600_000)).toBe('2d 3h')
    expect(timeLeft(65 * 60_000)).toBe('1h 5m')
    expect(timeLeft(12 * 60_000)).toBe('12m')
    const at = Date.parse('2026-12-10T10:00:00Z')
    expect(deadlineLocks({ judgeDeadlineAt: '2026-12-10T10:00:00Z', lockAtDeadline: false }, at + 1)).toBe(false)
    expect(deadlineLocks({ judgeDeadlineAt: '2026-12-10T10:00:00Z', lockAtDeadline: true }, at - 1)).toBe(false)
    expect(deadlineLocks({ judgeDeadlineAt: '2026-12-10T10:00:00Z', lockAtDeadline: true }, at)).toBe(true)
  })
})
