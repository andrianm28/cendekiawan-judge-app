import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ConfigContext } from './config'
import { validateConfig, withDefaults } from './domain/config'
import { defaultConfig } from './domain/defaults'
import { deckEmbed, videoEmbed } from './domain/embed'
import { DEFAULT_GUIDE } from './domain/guide'
import { Viewer } from './Viewer'
import { Guide, GuideBody, GuideVideo, StatusPanel } from './JudgeHome'
import { judgeStatus, type LocalSheets } from './logic'
import type { Entry } from './types'

describe('video link to embed', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=42', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=42'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://drive.google.com/file/d/1AbC_dEf-123/view?usp=sharing', 'https://drive.google.com/file/d/1AbC_dEf-123/preview'],
    ['https://drive.google.com/open?id=1AbC_dEf-123', 'https://drive.google.com/file/d/1AbC_dEf-123/preview'],
    ['https://vimeo.com/123456789', 'https://player.vimeo.com/video/123456789'],
    ['https://vimeo.com/123456789/abcdef0123', 'https://player.vimeo.com/video/123456789?h=abcdef0123'],
    ['https://player.vimeo.com/video/123456789?h=abc123', 'https://player.vimeo.com/video/123456789?h=abc123'],
  ])('%s', (url, src) => expect(videoEmbed(url)).toMatchObject({ kind: 'frame', src }))

  it('plays a direct video file in a video element, also with a query string', () => {
    expect(videoEmbed('https://bucket.s3.ap-southeast-3.amazonaws.com/t1/demo.MP4?X-Amz-Signature=abc')).toMatchObject({ kind: 'video', host: 'file' })
    expect(videoEmbed('https://cdn.example.com/a.webm')).toMatchObject({ kind: 'video' })
  })

  it('never embeds a non-https link, a link with credentials, or an unknown page', () => {
    for (const bad of ['http://youtu.be/dQw4w9WgXcQ', 'javascript:alert(1)', 'https://user:pw@youtu.be/dQw4w9WgXcQ', 'https://example.com/watch', 'not a url', '', 'https://evil.example/https://youtu.be/dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ']) {
      expect(videoEmbed(bad).kind).toBe('none')
    }
  })

  it('rejects ids that could break out of the embed path', () => {
    expect(videoEmbed('https://www.youtube.com/watch?v=../../x"onload=1').kind).toBe('none')
    expect(videoEmbed('https://vimeo.com/123456789/zz"x').src).toBe('https://player.vimeo.com/video/123456789')
  })
})

describe('deck link to embed', () => {
  it('uses the PDF viewer for a .pdf link', () => {
    expect(deckEmbed('https://example.com/decks/team-1.pdf')).toMatchObject({ kind: 'pdf', src: 'https://example.com/decks/team-1.pdf' })
  })
  it('uses the Drive preview and the Slides embed', () => {
    expect(deckEmbed('https://drive.google.com/file/d/1AbC_dEf-123/view')).toMatchObject({ kind: 'frame', src: 'https://drive.google.com/file/d/1AbC_dEf-123/preview' })
    expect(deckEmbed('https://docs.google.com/presentation/d/1AbC_dEf-123/edit#slide=1')).toMatchObject({ kind: 'frame', src: 'https://docs.google.com/presentation/d/1AbC_dEf-123/embed' })
  })
  it('falls back to none for other pages and non-https links', () => {
    expect(deckEmbed('https://example.com/deck').kind).toBe('none')
    expect(deckEmbed('http://example.com/a.pdf').kind).toBe('none')
  })
})

const entry = (id: string): Entry => ({ id, teamName: `T${id}`, appName: `App ${id}`, university: 'U', category: 'health', appUrl: '', deckUrl: 'https://x.example/d.pdf', videoUrl: 'https://x.example/v.mp4' })
const rubric = defaultConfig().rubric
const full = Object.fromEntries(rubric.criteria.map((c) => [c.key, 3 as const])) as Record<string, 3>

describe('judge status', () => {
  const entries = ['a', 'b', 'c', 'd'].map(entry)
  const sheets: LocalSheets = {
    a: { sheet: full, note: '', status: 'submitted', version: 2, synced: true },
    b: { sheet: { d1: 2 }, note: '', status: 'draft', version: 1, synced: true },
    c: { sheet: {}, note: '', status: 'draft', version: 1, synced: true },
  }
  it('counts submitted, draft and not started, and lists to-do first', () => {
    const s = judgeStatus(rubric, entries, sheets)
    expect(s).toMatchObject({ assigned: 4, submitted: 1, draft: 1, todo: 2 })
    expect(s.rows.map((r) => r.entry.id)).toEqual(['c', 'd', 'b', 'a'])
  })
  it('only ever covers the entries and sheets it is given: a sheet for an unassigned team is ignored', () => {
    const s = judgeStatus(rubric, entries.slice(0, 1), { ...sheets, zzz: { sheet: full, note: '', status: 'submitted', version: 1, synced: true } })
    expect(s).toMatchObject({ assigned: 1, submitted: 1, draft: 0, todo: 0 })
    expect(JSON.stringify(s)).not.toContain('zzz')
  })
  it('the panel shows the counts only; the countdown is its own bar', () => {
    const config = defaultConfig()
    const html = renderToStaticMarkup(<ConfigContext.Provider value={{ config, version: 1 }}><StatusPanel status={judgeStatus(rubric, entries, sheets)} /></ConfigContext.Provider>)
    expect(html).toContain('Not started')
    expect(html).not.toContain('Judging closes')
  })
})

describe('guide', () => {
  it('shows the configured English guide, with no language toggle', () => {
    const config = defaultConfig()
    config.guide.en[0].title = 'Custom first section'
    const html = renderToStaticMarkup(<ConfigContext.Provider value={{ config, version: 1 }}><Guide sections={config.guide} /></ConfigContext.Provider>)
    expect(html).toContain('Custom first section')
    expect(html).not.toContain('aria-pressed')
    expect(html).not.toMatch(/Bahasa|Indonesia/)
    expect(DEFAULT_GUIDE.en.length).toBeGreaterThan(3)
  })
  it('renders bullets and paragraphs as text, never as HTML', () => {
    const html = renderToStaticMarkup(<GuideBody body={'Hello <b>x</b>\n- one\n- two'} />)
    expect(html).toContain('Hello &lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>')
  })
})

describe('configuration of home, guide and viewer', () => {
  it('an older stored configuration without them gets the defaults', () => {
    const old = { ...(defaultConfig() as unknown as Record<string, unknown>) }
    for (const k of ['home', 'guide', 'viewer']) delete old[k]
    const r = validateConfig(old)
    expect(r.errors).toEqual([])
    expect(r.config?.viewer.enabled).toBe(true)
    expect(r.config?.guide.en.length).toBeGreaterThan(3)
  })
  it('rejects a bad language, an empty section and unknown fields', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    const paths = validateConfig({ ...c, home: { extra: 1 }, viewer: { enabled: 'yes' }, guide: { en: [{ title: '', body: 'x' }], fr: [] } }).errors.map((e) => e.path)
    expect(paths).toEqual(expect.arrayContaining(['home.extra', 'viewer.enabled', 'guide.en[0].title', 'guide.fr']))
  })
  it('a stored configuration with the old Indonesian guide, defaultLang and language texts still validates and drops them', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    const r = validateConfig({ ...c, home: { showGuide: true, showStatus: true, defaultLang: 'id' }, guide: { en: [{ title: 'A', body: 'b' }], id: [{ title: 'Judul', body: 'x' }] },
      texts: { ...(c.texts as object), langEn: 'English', langId: 'Bahasa Indonesia', langLabel: 'Guide language' } })
    expect(r.errors).toEqual([])
    expect(JSON.stringify(r.config)).not.toMatch(/Judul|Bahasa|defaultLang/)
  })
})

describe('viewer buttons', () => {
  const html = (e: Entry) => renderToStaticMarkup(<ConfigContext.Provider value={{ config: defaultConfig(), version: 1 }}><Viewer entry={e} /></ConfigContext.Provider>)
  it('shows the app link as a chip in the same row, opening a new tab', () => {
    const out = html({ ...entry('1'), appUrl: 'https://app.example/x' })
    expect(out).toMatch(/<a class="chip" href="https:\/\/app\.example\/x" target="_blank" rel="noopener noreferrer"[^>]*>App<\/a>/)
    expect(out.match(/r1-viewer-tabs/g)).toHaveLength(1)
    expect(out).not.toContain('r1-links')
    expect(out).not.toContain('class="secondary"')
  })
  it('hides the app button when there is no app link', () => {
    expect(html(entry('1'))).not.toContain('>App<')
  })
})

describe('guide video and old stored configuration', () => {
  const view = (home: Partial<ReturnType<typeof defaultConfig>['home']>, viewer = true) => {
    const config = defaultConfig(); config.home = { ...config.home, ...home }; config.viewer.enabled = viewer
    return renderToStaticMarkup(<ConfigContext.Provider value={{ config, version: 1 }}><GuideVideo /></ConfigContext.Provider>)
  }
  it('is hidden while the link is empty (the default)', () => {
    expect(defaultConfig().home.guideVideoUrl).toBe('')
    expect(view({})).toBe('')
  })
  it('shows the default button text, or the admin title, when a link is set', () => {
    expect(view({ guideVideoUrl: 'https://x.example/g.mp4' })).toContain('Watch the 4-minute guide')
    expect(view({ guideVideoUrl: 'https://x.example/g.mp4', guideVideoTitle: 'Start here' })).toContain('Start here')
  })
  it('falls back to a new-tab link when the in-app viewer is off', () => {
    expect(view({ guideVideoUrl: 'https://x.example/g.mp4' }, false)).toMatch(/<a [^>]*href="https:\/\/x\.example\/g\.mp4"[^>]*target="_blank"/)
  })
  it('validates the link: https only; an old home without the keys is fine', () => {
    const c = defaultConfig() as unknown as Record<string, unknown>
    expect(validateConfig({ ...c, home: { showGuide: true, showStatus: true } }).errors).toEqual([])
    expect(validateConfig({ ...c, home: { showGuide: true, showStatus: true, guideVideoUrl: 'http://x.example/a.mp4' } }).errors.map((e) => e.path)).toEqual(['home.guideVideoUrl'])
    expect(validateConfig({ ...c, home: { showGuide: true, showStatus: true, guideVideoUrl: 'https://x.example/a.mp4', guideVideoTitle: 'T' } }).config?.home.guideVideoUrl).toBe('https://x.example/a.mp4')
  })
  it('withDefaults fills missing texts, home keys and sections of an old config', () => {
    const old = JSON.parse(JSON.stringify(defaultConfig())) as Record<string, Record<string, unknown>>
    delete old.texts.countdownTitle; delete old.texts.tourTake; old.home = { showGuide: false, showStatus: true }
    for (const k of ['viewer', 'tour', 'guide', 'judgeDeadlineAt', 'lockAtDeadline']) delete old[k]
    const c = withDefaults(old as never)
    expect(c.texts.countdownTitle).toBe(defaultConfig().texts.countdownTitle)
    expect(c.texts.tourTake).toBe(defaultConfig().texts.tourTake)
    expect(c.home).toEqual({ showGuide: false, showStatus: true, guideVideoUrl: '', guideVideoTitle: '', judgeOrder: 'shuffle' })
    expect(c.viewer.enabled).toBe(true)
    expect(c.tour.steps.length).toBeGreaterThan(5)
  })
})

describe('home.judgeOrder', () => {
  it('accepts shuffle and alpha, refuses anything else', () => {
    const c = defaultConfig()
    expect(validateConfig({ ...c, home: { ...c.home, judgeOrder: 'alpha' } }).config?.home.judgeOrder).toBe('alpha')
    expect(validateConfig({ ...c, home: { ...c.home, judgeOrder: 'rank' } }).errors.map((e) => e.path)).toEqual(['home.judgeOrder'])
  })
})
