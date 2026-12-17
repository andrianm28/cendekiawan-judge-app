// Event configuration: validation, change classification and the helpers screens and API share. Pure: no I/O.

import { DEFAULT_TEXTS, type TextKey } from './texts'
import { round1Card } from '../finale/domain/config'
import type { ConfigError, EventConfig, StoredConfig } from './types'

const ID = /^[a-z0-9][a-z0-9_-]{0,29}$/
const KEY = /^[a-z][a-z0-9_]{0,19}$/
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const TOP = ['event', 'brand', 'categories', 'teams', 'judges', 'pitch', 'rubric', 'awards', 'deliberation', 'texts', 'limits', 'timing', 'csv']

/**
 * Check a configuration (typically imported JSON). Missing `texts` entries take the default; every other
 * field is required. Returns every error with a path such as `teams[3].category`.
 */
export function validateConfig(raw: unknown): { config?: EventConfig; errors: ConfigError[] } {
  const errors: ConfigError[] = []
  const err = (path: string, message: string) => void errors.push({ path, message })
  if (!isObj(raw)) return { errors: [{ path: '', message: 'The configuration must be a JSON object' }] }
  for (const k of Object.keys(raw)) if (!TOP.includes(k)) err(k, 'Unknown field')

  const text = (o: Obj, k: string, path: string, opts: { optional?: boolean; max?: number } = {}): string => {
    const v = o[k]
    if (typeof v !== 'string') { err(`${path}${k}`, 'Must be text'); return '' }
    const t = v.trim()
    if (!t && !opts.optional) err(`${path}${k}`, 'Must not be empty')
    if (t.length > (opts.max ?? 300)) err(`${path}${k}`, `At most ${opts.max ?? 300} characters`)
    return t
  }
  const int = (o: Obj, k: string, path: string, min: number, max: number): number => {
    const v = o[k]
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) { err(`${path}${k}`, `Must be a whole number from ${min} to ${max}`); return min }
    return v
  }
  const bool = (o: Obj, k: string, path: string): boolean => {
    if (typeof o[k] !== 'boolean') { err(`${path}${k}`, 'Must be true or false'); return false }
    return o[k] as boolean
  }
  const section = (k: string): Obj => {
    const v = raw[k]
    if (!isObj(v)) { err(k, 'Missing or not an object'); return {} }
    return v
  }
  const list = (k: string, min: number, max: number, o: Obj = raw, path = ''): unknown[] => {
    const v = o[k]
    if (!Array.isArray(v) || v.length < min || v.length > max) { err(`${path}${k}`, `Must be a list of ${min} to ${max} items`); return [] }
    return v
  }
  const url = (o: Obj, k: string, path: string, max: number): string => {
    const v = text(o, k, path, { optional: true, max })
    if (v && !/^https:\/\//i.test(v)) err(`${path}${k}`, 'Must start with https:// or be empty')
    return v
  }
  const path_ = (o: Obj, k: string, path: string): string => {
    const v = text(o, k, path, { optional: true, max: 300 })
    if (v && !/^(\/|https:\/\/)/.test(v)) err(`${path}${k}`, 'Must be a path starting with / or an https:// URL, or empty')
    return v
  }

  // limits first: other checks use them
  const lm = section('limits')
  const limits = {
    maxTeams: int(lm, 'maxTeams', 'limits.', 1, 200), maxJudges: int(lm, 'maxJudges', 'limits.', 1, 100),
    maxText: int(lm, 'maxText', 'limits.', 20, 400), maxUrl: int(lm, 'maxUrl', 'limits.', 50, 2000),
    pinLength: int(lm, 'pinLength', 'limits.', 4, 8), sessionDays: int(lm, 'sessionDays', 'limits.', 1, 3650),
    loginMaxFailures: int(lm, 'loginMaxFailures', 'limits.', 1, 1000), loginWindowMinutes: int(lm, 'loginWindowMinutes', 'limits.', 1, 1440),
    minPanel: int(lm, 'minPanel', 'limits.', 1, 20),
  }

  const ev = section('event')
  const eventOut = {
    name: text(ev, 'name', 'event.', { max: 120 }), title: text(ev, 'title', 'event.', { max: 60 }),
    subtitle: text(ev, 'subtitle', 'event.', { optional: true, max: 200 }), dateRange: text(ev, 'dateRange', 'event.', { optional: true, max: 80 }),
    venue: text(ev, 'venue', 'event.', { optional: true, max: 120 }), timezone: text(ev, 'timezone', 'event.', { optional: true, max: 60 }),
    days: [] as EventConfig['event']['days'],
  }
  const seenDay = new Set<string>()
  eventOut.days = list('days', 0, 14, ev, 'event.').map((d, i) => {
    const o = isObj(d) ? d : {}
    const p = `event.days[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenDay.has(id)) err(`${p}id`, `Duplicate day id ${id}`)
    seenDay.add(id)
    const date = text(o, 'date', p, { optional: true, max: 10 })
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) err(`${p}date`, 'Use YYYY-MM-DD or leave empty')
    return { id, label: text(o, 'label', p, { max: 60 }), date, note: text(o, 'note', p, { optional: true, max: 300 }) }
  })

  const br = section('brand')
  const brand = {
    logo: path_(br, 'logo', 'brand.'), logoAlt: text(br, 'logoAlt', 'brand.', { optional: true, max: 80 }),
    printLogo: path_(br, 'printLogo', 'brand.'), judgeBriefPdf: path_(br, 'judgeBriefPdf', 'brand.'), judgeBriefVideo: path_(br, 'judgeBriefVideo', 'brand.'),
    partnerLogos: list('partnerLogos', 0, 6, br, 'brand.').map((l, i) => {
      const o = isObj(l) ? l : {}
      return { src: path_(o, 'src', `brand.partnerLogos[${i}].`), alt: text(o, 'alt', `brand.partnerLogos[${i}].`, { optional: true, max: 80 }) }
    }),
  }

  const seenCat = new Set<string>()
  const categories = list('categories', 1, 30).map((c, i) => {
    const o = isObj(c) ? c : {}
    const p = `categories[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenCat.has(id)) err(`${p}id`, `Duplicate category id ${id}`)
    seenCat.add(id)
    return { id, name: text(o, 'name', p, { max: 80 }), image: path_(o, 'image', p) }
  })

  const cardErrors: string[] = []
  const seenTeam = new Set<string>()
  const teams = list('teams', 1, limits.maxTeams).map((t, i) => {
    const o = isObj(t) ? t : {}
    const p = `teams[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenTeam.has(id)) err(`${p}id`, `Duplicate team id ${id}`)
    seenTeam.add(id)
    const category = text(o, 'category', p, { max: 30 })
    if (category && !seenCat.has(category)) err(`${p}category`, `Unknown category ${category}`)
    const m = limits.maxText
    const inputTextUrl = o.inputTextUrl === undefined ? '' : url(o, 'inputTextUrl', p, limits.maxUrl)
    const card = round1Card(o.round1Card, `${p}round1Card`, cardErrors)
    return {
      id, order: int(o, 'order', p, 1, 10000), category, university: text(o, 'university', p, { max: m }),
      universityFull: text(o, 'universityFull', p, { optional: true, max: m }), teamName: text(o, 'teamName', p, { max: m }),
      appName: text(o, 'appName', p, { max: m }), appUrl: url(o, 'appUrl', p, limits.maxUrl),
      deckUrl: url(o, 'deckUrl', p, limits.maxUrl), videoUrl: url(o, 'videoUrl', p, limits.maxUrl),
      ...(inputTextUrl ? { inputTextUrl } : {}),
      ...(card ? { round1Card: card } : {}),
    }
  })

  for (const e of cardErrors) { const i = e.indexOf(': '); err(i < 0 ? e : e.slice(0, i), i < 0 ? 'Invalid Round 1 card' : e.slice(i + 2)) }

  const seenJudge = new Set<string>()
  const judges = list('judges', 0, limits.maxJudges).map((j, i) => {
    const o = isObj(j) ? j : {}
    const p = `judges[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenJudge.has(id)) err(`${p}id`, `Duplicate judge id ${id}`)
    seenJudge.add(id)
    const category = text(o, 'category', p, { optional: true, max: 30 })
    if (category && !seenCat.has(category)) err(`${p}category`, `Unknown category ${category}`)
    return { id, name: text(o, 'name', p, { max: 60 }), title: text(o, 'title', p, { optional: true, max: 80 }), category, absent: o.absent === true }
  })

  const pt = section('pitch')
  const pitch = { seconds: int(pt, 'seconds', 'pitch.', 10, 7200), warnSeconds: int(pt, 'warnSeconds', 'pitch.', 0, 3600), pausable: bool(pt, 'pausable', 'pitch.') }
  if (pitch.warnSeconds > pitch.seconds) err('pitch.warnSeconds', 'Cannot be longer than the pitch')

  const ru = section('rubric')
  const ln = Array.isArray(ru.levelNames) ? ru.levelNames : []
  if (ln.length !== 4 || ln.some((x) => typeof x !== 'string' || !x.trim() || x.length > 30)) err('rubric.levelNames', 'Four non-empty names of at most 30 characters')
  const seenKey = new Set<string>()
  const critRaw = Array.isArray(ru.criteria) ? ru.criteria : (err('rubric.criteria', 'Must be a list'), [])
  if (critRaw.length < 1 || critRaw.length > 30) err('rubric.criteria', 'Between 1 and 30 criteria')
  const criteria = critRaw.map((c: unknown, i: number) => {
    const o = isObj(c) ? c : {}
    const p = `rubric.criteria[${i}].`
    const key = text(o, 'key', p, { max: 20 })
    if (key && !KEY.test(key)) err(`${p}key`, 'Start with a letter; then a-z, 0-9 and _')
    if (seenKey.has(key)) err(`${p}key`, `Duplicate key ${key}`)
    seenKey.add(key)
    const lv = isObj(o.levels) ? o.levels : (err(`${p}levels`, 'Missing'), {})
    const levels = Object.fromEntries(['1', '2', '3', '4'].map((l) => [l, text(lv, l, `${p}levels.`, { max: 300 })])) as EventConfig['rubric']['criteria'][number]['levels']
    let guide: EventConfig['rubric']['criteria'][number]['stageGuide']
    if (o.stageGuide !== undefined) {
      const g = isObj(o.stageGuide) ? o.stageGuide : (err(`${p}stageGuide`, 'Must be an object'), {})
      const gt = (k: string) => text(g, k, `${p}stageGuide.`, { optional: true, max: 700 })
      guide = { asks: gt('asks'), look: gt('look'), decide: gt('decide'), tip: gt('tip') }
    }
    return {
      key, name: text(o, 'name', p, { max: 60 }), segment: text(o, 'segment', p, { max: 60 }), segmentTime: text(o, 'segmentTime', p, { optional: true, max: 30 }),
      question: text(o, 'question', p, { max: 300 }), subtotal: text(o, 'subtotal', p, { optional: true, max: 12 }), points: int(o, 'points', p, 1, 1000), levels,
      ...(guide ? { stageGuide: guide } : {}),
    }
  })
  const tieHelp = Array.isArray(ru.tieHelpKeys) ? ru.tieHelpKeys : (err('rubric.tieHelpKeys', 'Must be a list of criterion keys'), [])
  tieHelp.forEach((k, i) => { if (typeof k !== 'string' || !seenKey.has(k)) err(`rubric.tieHelpKeys[${i}]`, 'Must be a criterion key') })
  const rubric = {
    levelNames: ln as EventConfig['rubric']['levelNames'], criteria, noteMaxLen: int(ru, 'noteMaxLen', 'rubric.', 0, 2000),
    showWeights: bool(ru, 'showWeights', 'rubric.'), tieHelpKeys: tieHelp as string[],
  }

  const aw = section('awards')
  const mode = aw.mode === 'category-winners' || aw.mode === 'overall-top-n' ? aw.mode : (err('awards.mode', "Must be 'category-winners' or 'overall-top-n'"), 'category-winners')
  const seenAward = new Set<string>()
  const awardId = (id: string, p: string) => {
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenAward.has(id)) err(`${p}id`, `Duplicate award id ${id}`)
    seenAward.add(id)
  }
  const ranks = list('ranks', 1, 30, aw, 'awards.').map((r, i) => {
    const o = isObj(r) ? r : {}
    const p = `awards.ranks[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    awardId(id, p)
    return { id, name: text(o, 'name', p, { max: 80 }) }
  })
  const manual = list('manual', 0, 10, aw, 'awards.').map((r, i) => {
    const o = isObj(r) ? r : {}
    const p = `awards.manual[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    awardId(id, p)
    return { id, name: text(o, 'name', p, { max: 80 }) }
  })
  if (mode === 'overall-top-n' && ranks.length > teams.length) err('awards.ranks', 'More awards than teams')
  if (mode === 'category-winners' && ranks.length < categories.length) err('awards.ranks', `Category winners mode needs one award per category (${categories.length})`)
  const announce = aw.announce === 'last-first' || aw.announce === 'first-first' ? aw.announce : (err('awards.announce', "Must be 'last-first' or 'first-first'"), 'last-first')
  const awards = { mode, ranks, announce, manual } as EventConfig['awards']

  const dl = section('deliberation')
  const deliberation = {
    windowText: text(dl, 'windowText', 'deliberation.', { optional: true, max: 80 }), startTime: text(dl, 'startTime', 'deliberation.', { optional: true, max: 10 }),
    endTime: text(dl, 'endTime', 'deliberation.', { optional: true, max: 10 }), tieBreaks: bool(dl, 'tieBreaks', 'deliberation.'),
  }

  const tx = section('texts')
  for (const k of Object.keys(tx)) if (!(k in DEFAULT_TEXTS)) err(`texts.${k}`, 'Unknown text')
  const texts: Record<string, string> = { ...DEFAULT_TEXTS }
  for (const k of Object.keys(DEFAULT_TEXTS) as TextKey[]) {
    if (k in tx) {
      const v = tx[k]
      if (typeof v !== 'string' || v.length > 600) err(`texts.${k}`, 'Must be text of at most 600 characters')
      else if (!v.trim() && !EMPTY_OK.includes(k)) err(`texts.${k}`, 'Must not be empty')
      else texts[k] = v
    }
  }

  const tm = section('timing')
  const timing = {
    syncMs: int(tm, 'syncMs', 'timing.', 500, 60000), pollMs: int(tm, 'pollMs', 'timing.', 500, 60000), stageMs: int(tm, 'stageMs', 'timing.', 250, 60000),
    requestTimeoutMs: int(tm, 'requestTimeoutMs', 'timing.', 1000, 60000), liveMs: int(tm, 'liveMs', 'timing.', 5000, 600000),
  }
  const cs = section('csv')
  const fname = (k: string) => {
    const v = text(cs, k, 'csv.', { max: 80 })
    if (v && !/^[\w. -]+\.csv$/i.test(v)) err(`csv.${k}`, 'Must be a plain file name ending in .csv')
    return v
  }
  const csv = { scoresFilename: fname('scoresFilename'), resultsFilename: fname('resultsFilename'), backupFilename: fname('backupFilename') }

  if (errors.length) return { errors }
  return { config: { event: eventOut, brand, categories, teams, judges, pitch, rubric, awards, deliberation, texts, limits, timing, csv }, errors }
}

/** Texts that may be saved empty. */
const EMPTY_OK: string[] = ['loginHint']

/** Config without the judges, as the server stores it. */
export const withoutJudges = (c: EventConfig): StoredConfig['config'] => {
  const { judges: _judges, ...rest } = c
  void _judges
  return rest
}

/**
 * What changes the meaning of scores already given: the rubric's keys, order and points, the teams' ids and
 * categories, the category ids and their order, and the award structure. Wording, names, links, texts,
 * limits and timing are free to change.
 */
export function structuralChange(a: Pick<EventConfig, 'rubric' | 'teams' | 'categories' | 'awards'>, b: Pick<EventConfig, 'rubric' | 'teams' | 'categories' | 'awards'>): string[] {
  const out: string[] = []
  const sig = (c: Pick<EventConfig, 'rubric'>) => JSON.stringify(c.rubric.criteria.map((x) => [x.key, x.points]))
  if (sig(a) !== sig(b)) out.push('rubric')
  const teamSig = (c: Pick<EventConfig, 'teams'>) => JSON.stringify([...c.teams].map((t) => [t.id, t.category]).sort())
  if (teamSig(a) !== teamSig(b)) out.push('teams')
  if (JSON.stringify(a.categories.map((c) => c.id)) !== JSON.stringify(b.categories.map((c) => c.id))) out.push('categories')
  if (a.awards.mode !== b.awards.mode || a.awards.ranks.length !== b.awards.ranks.length) out.push('awards')
  return out
}

/** Top-level sections whose JSON differs, for the audit log. */
export const changedSections = (a: EventConfig, b: EventConfig): string[] =>
  (Object.keys(b) as (keyof EventConfig)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))

// ---- helpers shared by screens and API ----

type Cfg = Pick<EventConfig, 'categories' | 'teams'>
export const categoryOf = (ev: Pick<EventConfig, 'categories'>, id: string) => ev.categories.find((c) => c.id === id)
/** Group number = position of the category + 1. 0 = unknown. */
export const groupOf = (ev: Pick<EventConfig, 'categories'>, id: string | undefined | ''): number => (id ? ev.categories.findIndex((c) => c.id === id) + 1 : 0)
export const categoryOfGroup = (ev: Pick<EventConfig, 'categories'>, group: number) => ev.categories[group - 1]
export const teamOf = (ev: Pick<EventConfig, 'teams'>, id: string | null | undefined) => (id ? ev.teams.find((t) => t.id === id) : undefined)
export const teamsIn = (ev: Cfg, category: string) => ev.teams.filter((t) => t.category === category)
export const awardName = (ev: Pick<EventConfig, 'awards'>, i: number): string => ev.awards.ranks[i]?.name ?? `Rank ${i + 1}`
export const text = (ev: Pick<EventConfig, 'texts'>, k: TextKey | string): string => ev.texts[k] ?? (DEFAULT_TEXTS as Record<string, string>)[k] ?? k
