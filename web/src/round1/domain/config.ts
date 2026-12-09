// Round 1 configuration: validation, change classification and the few helpers the UI and API share.
// The shape and the seed values are in ./defaults. Pure: no I/O.

import { GUIDE_SOURCES, type GuideSource } from './criterionGuide'
import { GUIDE_LANGS } from './guide'
import {
  CSV_HEADER_KEYS, DEFAULT_CONFIG, DEFAULT_TEXTS, defaultConfig,
  type CriterionConfig, type Round1Config, type StageConfig, type TextKey,
} from './defaults'

export interface ConfigError { path: string; message: string }

/** A stored configuration: versioned, bumped by every successful update. */
export interface StoredConfig { version: number; updatedAt: string; config: Round1Config }

/** What the login screen may read without a PIN. */
export interface PublicConfig {
  eventName: string
  roundTitle: string
  subtitle: string
  pinLength: number
  /** Google OAuth client id (public by design); '' hides the Google button. */
  googleClientId: string
  texts: Pick<Round1Config['texts'], 'loginTitle' | 'loginHint' | 'loginButton' | 'loginChecking' | 'loginGoogleOr' | 'loginGoogleFailed' | 'wrongPin' | 'unreachable' | 'pinDelete'>
}

export const publicConfig = (c: Round1Config, envClientId = ''): PublicConfig => ({
  eventName: c.eventName, roundTitle: c.roundTitle, subtitle: c.subtitle, pinLength: c.limits.pinLength, googleClientId: c.sso.clientId || envClientId,
  texts: {
    loginTitle: c.texts.loginTitle, loginHint: c.texts.loginHint, loginButton: c.texts.loginButton, loginChecking: c.texts.loginChecking, loginGoogleOr: c.texts.loginGoogleOr, loginGoogleFailed: c.texts.loginGoogleFailed,
    wrongPin: c.texts.wrongPin, unreachable: c.texts.unreachable, pinDelete: c.texts.pinDelete,
  },
})

const ID = /^[a-z0-9][a-z0-9_-]{0,29}$/
const KEY = /^[a-z][a-z0-9_]{0,19}$/
const ENTRY_FIELDS = ['university', 'teamName', 'appName', 'category'] as const
const JUDGE_FIELDS = ['affiliation', 'title', 'name'] as const

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Check a configuration (typically imported JSON). Missing `texts` and `csv.headers` entries take the
 * default; every other field is required. Returns every error, with a path such as `stages[1].cutN`.
 */
export function validateConfig(raw: unknown): { config?: Round1Config; errors: ConfigError[] } {
  const errors: ConfigError[] = []
  const err = (path: string, message: string) => void errors.push({ path, message })
  if (!isObj(raw)) return { errors: [{ path: '', message: 'The configuration must be a JSON object' }] }
  const known = Object.keys(DEFAULT_CONFIG)
  for (const k of Object.keys(raw)) if (!known.includes(k)) err(k, 'Unknown field')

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
  const section = (k: string): Obj => {
    const v = raw[k]
    if (!isObj(v)) { err(k, 'Missing or not an object'); return {} }
    return v
  }
  const list = (k: string, min: number, max: number): unknown[] => {
    const v = raw[k]
    if (!Array.isArray(v) || v.length < min || v.length > max) { err(k, `Must be a list of ${min} to ${max} items`); return [] }
    return v
  }
  const date = (k: string): string => {
    const v = text(raw, k, '', { optional: true, max: 40 })
    if (v && Number.isNaN(Date.parse(v))) err(k, 'Must be an ISO date-time such as 2026-12-08T04:00:00Z, or empty')
    return v
  }

  const eventName = text(raw, 'eventName', '', { max: 120 })
  const roundTitle = text(raw, 'roundTitle', '', { max: 120 })
  const subtitle = text(raw, 'subtitle', '', { optional: true, max: 200 })
  const deadlineAt = date('deadlineAt')
  const announceAt = date('announceAt')
  // Added later: a stored configuration without these two fields keeps the defaults.
  const judgeDeadlineAt = raw.judgeDeadlineAt === undefined ? DEFAULT_CONFIG.judgeDeadlineAt : date('judgeDeadlineAt')
  const lockAtDeadline = raw.lockAtDeadline === undefined ? DEFAULT_CONFIG.lockAtDeadline : raw.lockAtDeadline
  if (typeof lockAtDeadline !== 'boolean') err('lockAtDeadline', 'Must be true or false')

  const isZone = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true } catch { return false } }
  const eventTimezone = raw.eventTimezone === undefined ? DEFAULT_CONFIG.eventTimezone : text(raw, 'eventTimezone', '', { max: 60 })
  if (!isZone(eventTimezone)) err('eventTimezone', 'Must be an IANA time zone such as Asia/Kuala_Lumpur')
  const judgeSettings: Round1Config['judgeSettings'] = {}
  const js = raw.judgeSettings === undefined ? {} : raw.judgeSettings
  if (!isObj(js)) err('judgeSettings', 'Must be an object keyed by judge id')
  else for (const [id, v] of Object.entries(js)) {
    const p = `judgeSettings.${id}.`
    const o = isObj(v) ? { timezone: '', deadlineAt: '', ...v } : (err(`judgeSettings.${id}`, 'Must be an object'), {})
    if (!ID.test(id)) err(`judgeSettings.${id}`, 'Not a valid judge id')
    const timezone = text(o, 'timezone', p, { optional: true, max: 60 })
    if (timezone && !isZone(timezone)) err(`${p}timezone`, 'Must be an IANA time zone such as America/Los_Angeles, or empty')
    const deadlineAt = text(o, 'deadlineAt', p, { optional: true, max: 40 })
    if (deadlineAt && Number.isNaN(Date.parse(deadlineAt))) err(`${p}deadlineAt`, 'Must be an ISO date-time such as 2026-12-10T10:00:00Z, or empty')
    judgeSettings[id] = { timezone, deadlineAt }
  }

  const seenCat = new Set<string>()
  const categories = list('categories', 1, 30).map((c, i) => {
    const o = isObj(c) ? c : {}
    const p = `categories[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenCat.has(id)) err(`${p}id`, `Duplicate category id ${id}`)
    seenCat.add(id)
    return { id, name: text(o, 'name', p, { max: 60 }) }
  })

  const cr = section('conflictRule')
  const enabled = cr.enabled
  if (typeof enabled !== 'boolean') err('conflictRule.enabled', 'Must be true or false')
  const entryField = ENTRY_FIELDS.includes(cr.entryField as never) ? (cr.entryField as (typeof ENTRY_FIELDS)[number]) : (err('conflictRule.entryField', `One of ${ENTRY_FIELDS.join(', ')}`), 'university')
  const judgeField = JUDGE_FIELDS.includes(cr.judgeField as never) ? (cr.judgeField as (typeof JUDGE_FIELDS)[number]) : (err('conflictRule.judgeField', `One of ${JUDGE_FIELDS.join(', ')}`), 'affiliation')

  const seenStage = new Set<string>()
  const stages: StageConfig[] = list('stages', 1, 5).map((s, i) => {
    const o = isObj(s) ? s : {}
    const p = `stages[${i}].`
    const id = text(o, 'id', p, { max: 30 })
    if (id && !ID.test(id)) err(`${p}id`, 'Use lower-case letters, digits, - and _')
    if (seenStage.has(id)) err(`${p}id`, `Duplicate stage id ${id}`)
    seenStage.add(id)
    const source = o.source === 'all' || o.source === 'shortlist-of-previous' ? o.source : (err(`${p}source`, "Must be 'all' or 'shortlist-of-previous'"), 'all')
    if (i === 0 && source !== 'all') err(`${p}source`, 'The first stage must use all entries')
    if (i > 0 && source !== 'shortlist-of-previous') err(`${p}source`, 'Later stages must use the previous stage\'s shortlist')
    return { id, name: text(o, 'name', p, { max: 60 }), cutN: int(o, 'cutN', p, 1, 1000), kPerEntry: int(o, 'kPerEntry', p, 1, 20), source }
  })
  stages.forEach((s, i) => { if (i > 0 && s.cutN > stages[i - 1].cutN) err(`stages[${i}].cutN`, `Cannot be larger than the previous stage's cut (${stages[i - 1].cutN})`) })

  const ru = section('rubric')
  const ln = Array.isArray(ru.levelNames) ? ru.levelNames : []
  if (ln.length !== 4 || ln.some((x) => typeof x !== 'string' || !x.trim() || x.length > 30)) err('rubric.levelNames', 'Four non-empty names of at most 30 characters')
  const seenKey = new Set<string>()
  const critRaw = Array.isArray(ru.criteria) ? ru.criteria : (err('rubric.criteria', 'Must be a list'), [])
  if (critRaw.length < 1 || critRaw.length > 30) err('rubric.criteria', 'Between 1 and 30 criteria')
  const criteria: CriterionConfig[] = critRaw.map((c: unknown, i: number) => {
    const o = isObj(c) ? c : {}
    const p = `rubric.criteria[${i}].`
    const key = text(o, 'key', p, { max: 20 })
    if (key && !KEY.test(key)) err(`${p}key`, 'Start with a letter; then a-z, 0-9 and _')
    if (seenKey.has(key)) err(`${p}key`, `Duplicate key ${key}`)
    seenKey.add(key)
    const lv = isObj(o.levels) ? o.levels : (err(`${p}levels`, 'Missing'), {})
    const levels = Object.fromEntries(['1', '2', '3', '4'].map((l) => [l, text(lv, l, `${p}levels.`, { max: 300 })])) as CriterionConfig['levels']
    const out: CriterionConfig = {
      key, name: text(o, 'name', p, { max: 60 }), segment: text(o, 'segment', p, { max: 60 }), question: text(o, 'question', p, { max: 300 }),
      points: int(o, 'points', p, 1, 1000), levels,
    }
    // Optional: a rubric stored before the scoring guide existed has none (the popup then falls back to the seed).
    if (o.guide !== undefined) {
      const g = isObj(o.guide) ? o.guide : (err(`${p}guide`, 'Must be an object'), {})
      for (const k of Object.keys(g)) if (!['asks', 'tip', 'evidence4', 'how', 'sources'].includes(k)) err(`${p}guide.${k}`, 'Unknown field')
      out.guide = {
        asks: text(g, 'asks', `${p}guide.`, { optional: true, max: 400 }),
        tip: text(g, 'tip', `${p}guide.`, { optional: true, max: 600 }),
        evidence4: text(g, 'evidence4', `${p}guide.`, { optional: true, max: 400 }),
        how: text(g, 'how', `${p}guide.`, { optional: true, max: 800 }),
        sources: [],
      }
      const src = g.sources
      if (!Array.isArray(src) || src.length > 3 || src.some((x) => !(GUIDE_SOURCES as readonly unknown[]).includes(x)) || new Set(src).size !== src.length) err(`${p}guide.sources`, "A list of up to 3 of 'deck', 'video', 'app'")
      else out.guide.sources = src as GuideSource[]
    }
    return out
  })
  const noteMaxLen = int(ru, 'noteMaxLen', 'rubric.', 0, 2000)
  if (typeof ru.showWeights !== 'boolean') err('rubric.showWeights', 'Must be true or false')

  // Added later: a stored configuration without home, guide or viewer keeps the defaults.
  const optSection = (k: string): Obj | undefined => {
    if (raw[k] === undefined) return undefined
    return section(k)
  }
  const hm = optSection('home')
  const home = { ...DEFAULT_CONFIG.home }
  if (hm) {
    for (const k of ['showGuide', 'showStatus'] as const) {
      if (hm[k] === undefined) continue
      if (typeof hm[k] !== 'boolean') err(`home.${k}`, 'Must be true or false')
      else home[k] = hm[k]
    }
    // Team order on a judge's list: a stable per-judge shuffle, or A-Z by team name. Never the screening order.
    if (hm.judgeOrder !== undefined) {
      if (hm.judgeOrder !== 'shuffle' && hm.judgeOrder !== 'alpha') err('home.judgeOrder', 'Must be shuffle or alpha')
      else home.judgeOrder = hm.judgeOrder
    }
    // Optional: an https link (mp4, YouTube, Drive, Vimeo) or empty. Empty hides the card.
    for (const [k, max] of [['guideVideoUrl', 500], ['guideVideoTitle', 80]] as const) {
      if (hm[k] === undefined) continue
      const v = text(hm, k, 'home.', { optional: true, max })
      if (k === 'guideVideoUrl' && v && !/^https:\/\/[^\s/]+/i.test(v)) err('home.guideVideoUrl', 'Must be an https link, or empty')
      home[k] = v
    }
    // defaultLang is a legacy field (the guide is English only): accepted and dropped.
    for (const k of Object.keys(hm)) if (!(k in DEFAULT_CONFIG.home) && k !== 'defaultLang') err(`home.${k}`, 'Unknown field')
  }
  const vw = optSection('viewer')
  const viewer = { ...DEFAULT_CONFIG.viewer }
  if (vw) {
    if (vw.enabled !== undefined) {
      if (typeof vw.enabled !== 'boolean') err('viewer.enabled', 'Must be true or false')
      else viewer.enabled = vw.enabled
    }
    for (const k of Object.keys(vw)) if (!(k in DEFAULT_CONFIG.viewer)) err(`viewer.${k}`, 'Unknown field')
  }
  const tr = optSection('tour')
  const tour = structuredClone(DEFAULT_CONFIG.tour)
  if (tr) {
    for (const k of Object.keys(tr)) if (k !== 'enabled' && k !== 'steps') err(`tour.${k}`, 'Unknown field')
    if (tr.enabled !== undefined) { if (typeof tr.enabled !== 'boolean') err('tour.enabled', 'Must be true or false'); else tour.enabled = tr.enabled }
    if (tr.steps !== undefined) {
      if (!Array.isArray(tr.steps) || tr.steps.length < 1 || tr.steps.length > 30) err('tour.steps', 'Must be a list of 1 to 30 steps')
      else {
        tour.steps = tr.steps.map((x: unknown, i: number) => {
          const o = isObj(x) ? x : {}
          const p = `tour.steps[${i}].`
          const target = text(o, 'target', p, { optional: true, max: 30 })
          if (target && !/^[a-z][a-z-]*$/.test(target)) err(`${p}target`, 'Lower-case letters and - only, or empty')
          return { title: text(o, 'title', p, { max: 80 }), body: text(o, 'body', p, { max: 1000 }), target }
        })
      }
    }
  }
  // Added later: a stored configuration without these sections keeps the defaults.
  const bool = (o: Obj, k: string, path: string): boolean | undefined => {
    if (o[k] === undefined) return undefined
    if (typeof o[k] !== 'boolean') { err(`${path}${k}`, 'Must be true or false'); return undefined }
    return o[k] as boolean
  }
  const teamFeedback = { ...DEFAULT_CONFIG.teamFeedback }
  const tf = optSection('teamFeedback')
  if (tf) {
    for (const k of Object.keys(tf)) if (!(k in DEFAULT_CONFIG.teamFeedback)) err(`teamFeedback.${k}`, 'Unknown field')
    teamFeedback.enabled = bool(tf, 'enabled', 'teamFeedback.') ?? teamFeedback.enabled
    teamFeedback.required = bool(tf, 'required', 'teamFeedback.') ?? teamFeedback.required
    if (tf.label !== undefined) teamFeedback.label = text(tf, 'label', 'teamFeedback.', { max: 120 })
    if (tf.placeholder !== undefined) teamFeedback.placeholder = text(tf, 'placeholder', 'teamFeedback.', { optional: true, max: 300 })
    if (tf.maxLen !== undefined) teamFeedback.maxLen = int(tf, 'maxLen', 'teamFeedback.', 1, 5000)
  }
  const quickFacts = { ...DEFAULT_CONFIG.quickFacts }
  const qf = optSection('quickFacts')
  if (qf) {
    for (const k of Object.keys(qf)) if (!(k in DEFAULT_CONFIG.quickFacts)) err(`quickFacts.${k}`, 'Unknown field')
    quickFacts.enabled = bool(qf, 'enabled', 'quickFacts.') ?? quickFacts.enabled
    if (qf.title !== undefined) quickFacts.title = text(qf, 'title', 'quickFacts.', { max: 60 })
    if (qf.maxItems !== undefined) quickFacts.maxItems = int(qf, 'maxItems', 'quickFacts.', 1, 20)
    if (qf.maxLen !== undefined) quickFacts.maxLen = int(qf, 'maxLen', 'quickFacts.', 5, 300)
  }
  const sso = { ...DEFAULT_CONFIG.sso }
  const so = optSection('sso')
  if (so) {
    for (const k of Object.keys(so)) if (!(k in DEFAULT_CONFIG.sso)) err(`sso.${k}`, 'Unknown field')
    if (so.clientId !== undefined) {
      sso.clientId = text(so, 'clientId', 'sso.', { optional: true, max: 200 })
      if (sso.clientId && !/^[\w-]+(\.[\w-]+)*\.apps\.googleusercontent\.com$/.test(sso.clientId)) err('sso.clientId', 'Must look like 123-abc.apps.googleusercontent.com, or be empty')
    }
    if (so.allowedDomain !== undefined) {
      sso.allowedDomain = text(so, 'allowedDomain', 'sso.', { max: 100 }).toLowerCase()
      if (sso.allowedDomain && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(sso.allowedDomain)) err('sso.allowedDomain', 'A domain such as eliteacademy.id')
    }
    sso.operatorPinEnabled = bool(so, 'operatorPinEnabled', 'sso.') ?? sso.operatorPinEnabled
    if (!sso.operatorPinEnabled && !sso.clientId) err('sso.operatorPinEnabled', 'Set a Google client id before switching the operator PIN off, or nobody could sign in as operator')
  }
  const appFeedback = structuredClone(DEFAULT_CONFIG.appFeedback)
  const af = optSection('appFeedback')
  if (af) {
    for (const k of Object.keys(af)) if (!(k in DEFAULT_CONFIG.appFeedback)) err(`appFeedback.${k}`, 'Unknown field')
    appFeedback.enabled = bool(af, 'enabled', 'appFeedback.') ?? appFeedback.enabled
    for (const k of ['buttonLabel', 'title', 'thanks'] as const) if (af[k] !== undefined) appFeedback[k] = text(af, k, 'appFeedback.', { max: k === 'thanks' ? 300 : 80 })
    if (af.placeholder !== undefined) appFeedback.placeholder = text(af, 'placeholder', 'appFeedback.', { optional: true, max: 300 })
    if (af.maxLen !== undefined) appFeedback.maxLen = int(af, 'maxLen', 'appFeedback.', 1, 10000)
    if (af.categories !== undefined) {
      const cats = af.categories
      if (!Array.isArray(cats) || cats.length < 1 || cats.length > 12) err('appFeedback.categories', 'Must be a list of 1 to 12 categories')
      else {
        appFeedback.categories = cats.map((x: unknown, i: number) => {
          const o = isObj(x) ? x : {}
          const id = text(o, 'id', `appFeedback.categories[${i}].`, { max: 30 })
          if (id && !ID.test(id)) err(`appFeedback.categories[${i}].id`, 'Lower-case letters, digits, - and _')
          return { id, name: text(o, 'name', `appFeedback.categories[${i}].`, { max: 40 }) }
        })
        if (new Set(appFeedback.categories.map((x) => x.id)).size !== appFeedback.categories.length) err('appFeedback.categories', 'Category ids must be unique')
      }
    }
  }

  const gd = optSection('guide')
  const guide = structuredClone(DEFAULT_CONFIG.guide)
  if (gd) {
    // A legacy `id` list (Indonesian guide) is accepted and dropped: the guide is English only.
    for (const k of Object.keys(gd)) if (!(GUIDE_LANGS as readonly string[]).includes(k) && k !== 'id') err(`guide.${k}`, 'Unknown language')
    for (const lang of GUIDE_LANGS) {
      if (gd[lang] === undefined) continue
      const arr = gd[lang]
      if (!Array.isArray(arr) || arr.length > 30) { err(`guide.${lang}`, 'Must be a list of at most 30 sections'); continue }
      guide[lang] = arr.map((x: unknown, i: number) => {
        const o = isObj(x) ? x : {}
        const p = `guide.${lang}[${i}].`
        return { title: text(o, 'title', p, { max: 80 }), body: text(o, 'body', p, { max: 1500 }) }
      })
    }
  }

  const tx = section('texts')
  // Legacy language-toggle texts are accepted and dropped.
  for (const k of Object.keys(tx)) if (!(k in DEFAULT_TEXTS) && !['langEn', 'langId', 'langLabel'].includes(k)) err(`texts.${k}`, 'Unknown text')
  const texts = { ...DEFAULT_TEXTS } as Record<TextKey, string>
  for (const k of Object.keys(DEFAULT_TEXTS) as TextKey[]) {
    if (k in tx) {
      const v = tx[k]
      if (typeof v !== 'string' || v.length > 400) err(`texts.${k}`, 'Must be text of at most 400 characters')
      else if (!v.trim() && k !== 'loginHint') err(`texts.${k}`, 'Must not be empty')
      else texts[k] = v
    }
  }
  if (texts.resetPhrase === texts.resetLockedPhrase) err('texts.resetLockedPhrase', 'Must differ from resetPhrase')

  const li = section('limits')
  const limits = {
    maxEntries: int(li, 'maxEntries', 'limits.', 1, 5000), maxJudges: int(li, 'maxJudges', 'limits.', 1, 500),
    maxText: int(li, 'maxText', 'limits.', 20, 2000), maxUrl: int(li, 'maxUrl', 'limits.', 50, 2000),
    pinLength: int(li, 'pinLength', 'limits.', 4, 8), sessionDays: int(li, 'sessionDays', 'limits.', 1, 3650),
    loginMaxFailures: int(li, 'loginMaxFailures', 'limits.', 3, 1000),
    // Optional so a configuration saved before this limit existed still validates.
    loginGlobalMaxFailures: li.loginGlobalMaxFailures === undefined ? 500 : int(li, 'loginGlobalMaxFailures', 'limits.', 10, 100000), loginWindowMinutes: int(li, 'loginWindowMinutes', 'limits.', 1, 1440),
  }
  if (limits.loginGlobalMaxFailures < limits.loginMaxFailures) err('limits.loginGlobalMaxFailures', 'Must be at least limits.loginMaxFailures')
  const ti = section('timing')
  const timing = {
    syncMs: int(ti, 'syncMs', 'timing.', 1000, 600000), pollMs: int(ti, 'pollMs', 'timing.', 2000, 600000),
    requestTimeoutMs: int(ti, 'requestTimeoutMs', 'timing.', 2000, 120000), tokenCheckMs: int(ti, 'tokenCheckMs', 'timing.', 5000, 3600000),
  }

  const cs = section('csv')
  const filename = text(cs, 'filename', 'csv.', { max: 80 })
  if (filename && !/^[\w.-]+\.csv$/.test(filename)) err('csv.filename', 'A plain file name ending in .csv')
  const hd = isObj(cs.headers) ? cs.headers : (err('csv.headers', 'Missing'), {})
  for (const k of Object.keys(hd)) if (!(CSV_HEADER_KEYS as readonly string[]).includes(k)) err(`csv.headers.${k}`, 'Unknown header')
  const headers = { ...DEFAULT_CONFIG.csv.headers }
  for (const k of CSV_HEADER_KEYS) if (k in hd) headers[k] = text(hd, k, 'csv.headers.', { max: 80 })

  if (errors.length) return { errors }
  return {
    errors,
    config: {
      eventName, roundTitle, subtitle, deadlineAt, announceAt, judgeDeadlineAt, lockAtDeadline: lockAtDeadline as boolean, eventTimezone, judgeSettings, categories,
      conflictRule: { enabled: enabled as boolean, entryField, judgeField }, stages,
      rubric: { levelNames: ln.map((x) => (x as string).trim()) as Round1Config['rubric']['levelNames'], criteria, noteMaxLen, showWeights: ru.showWeights as boolean },
      home, guide, viewer, tour, teamFeedback, quickFacts, sso, appFeedback, texts, limits, timing, csv: { filename, headers },
    },
  }
}

/**
 * Whether two configurations score differently: the rubric's criteria (keys, order, points) or the stages
 * (ids, cut, k, source). Wording, labels, dates, categories and limits never change a score.
 */
export function scoringChanged(a: Round1Config, b: Round1Config): boolean {
  const crit = (c: Round1Config) => JSON.stringify(c.rubric.criteria.map((x) => [x.key, x.points]))
  return crit(a) !== crit(b) || JSON.stringify(a.stages) !== JSON.stringify(b.stages)
}

/** Top-level sections that differ, for the audit log. */
export const changedSections = (a: Round1Config, b: Round1Config): string[] =>
  (Object.keys(a) as (keyof Round1Config)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))

/** True when the judge deadline has passed and the operator chose to refuse scores after it. */
export const deadlineLocks = (c: Pick<Round1Config, 'judgeDeadlineAt' | 'lockAtDeadline'> & Partial<Pick<Round1Config, 'judgeSettings'>>, now: number, judgeId?: string): boolean => {
  const at = effectiveDeadline(c, judgeId)
  return c.lockAtDeadline && at !== '' && now >= Date.parse(at)
}

/** The judge's own deadline when the operator set one, else the global judge deadline ('' = none). */
export const effectiveDeadline = (c: Pick<Round1Config, 'judgeDeadlineAt'> & Partial<Pick<Round1Config, 'judgeSettings'>>, judgeId?: string): string =>
  (judgeId && c.judgeSettings?.[judgeId]?.deadlineAt) || c.judgeDeadlineAt

/** The judge's IANA zone: their own when set, else the event zone. */
export const judgeZone = (c: Pick<Round1Config, 'eventTimezone'> & Partial<Pick<Round1Config, 'judgeSettings'>>, judgeId?: string): string =>
  (judgeId && c.judgeSettings?.[judgeId]?.timezone) || c.eventTimezone || DEFAULT_CONFIG.eventTimezone

/**
 * A stored configuration may predate newer keys. Fill every missing key from the defaults (texts, home,
 * viewer, tour, guide, deadline fields) so an old configuration can never leave the app with undefined text.
 */
export function withDefaults(c: Round1Config): Round1Config {
  const d = defaultConfig()
  return {
    ...c,
    judgeDeadlineAt: c.judgeDeadlineAt ?? d.judgeDeadlineAt, lockAtDeadline: c.lockAtDeadline ?? d.lockAtDeadline,
    eventTimezone: c.eventTimezone ?? d.eventTimezone, judgeSettings: c.judgeSettings ?? d.judgeSettings,
    sso: { ...d.sso, ...c.sso },
    home: { ...d.home, ...c.home }, guide: c.guide ?? d.guide, viewer: { ...d.viewer, ...c.viewer }, tour: c.tour ?? d.tour,
    texts: { ...d.texts, ...c.texts },
  }
}

export const stageOf = (c: Round1Config, id: string): StageConfig | undefined => c.stages.find((s) => s.id === id)
export { defaultConfig }

/**
 * A stored configuration saved before a section, text or CSV header existed lacks it: fill the defaults.
 * Everything the operator saved wins; only missing pieces are added. Pure.
 */
export function withFeedbackDefaults(c: Round1Config): Round1Config {
  const d = defaultConfig()
  return {
    ...c,
    teamFeedback: { ...d.teamFeedback, ...c.teamFeedback },
    quickFacts: { ...d.quickFacts, ...c.quickFacts },
    sso: { ...d.sso, ...c.sso },
    appFeedback: { ...d.appFeedback, ...c.appFeedback },
    texts: { ...d.texts, ...c.texts },
    csv: { ...c.csv, headers: { ...d.csv.headers, ...c.csv?.headers } },
  }
}
