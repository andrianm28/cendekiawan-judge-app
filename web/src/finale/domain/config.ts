// Finale configuration: defaults, validation, and the judge-facing view (no weights).
// Everything event-specific lives here as data; the service and screens read it from the stored config.
import { defaultConfig as round1Default } from '../../round1/domain/defaults'
import { RUBRIC_SEED } from './rubric'
import type { FinaleConfig, FinaleCriterion, Finalist, JudgeFinaleConfig, Level, Round1Card } from './types'

/** The 5 criteria added for the finale. Level text and weights come from RUBRIC_SEED (finale-scoring-package.md). */
const NEW_CRITERIA: FinaleCriterion[] = [
  { key: 'pitch_delivery', name: 'Pitch and delivery', segment: 'Finale', origin: 'new', weight: 1, question: 'Was the message clear, and did the team finish by 6:00 with the demo and the close shown?',
    levels: { 1: '', 2: '', 3: '', 4: '' } },
  { key: 'live_demo', name: 'Live demo', segment: 'Finale', origin: 'new', weight: 1, question: 'Does the app work live, on stage, on the main flow including the improvement?',
    levels: { 1: '', 2: '', 3: '', 4: '' } },
  { key: 'progress', name: 'Progress since Round 1', segment: 'Finale', origin: 'new', weight: 1, question: 'How much better is the app than in Round 1, from what you see on stage?',
    levels: { 1: '', 2: '', 3: '', 4: '' } },
  { key: 'responsible_ai', name: 'Responsible AI and safety', segment: 'Finale', origin: 'new', weight: 1, question: 'What safety did you see on stage?',
    levels: { 1: '', 2: '', 3: '', 4: '' } },
  { key: 'tech_depth', name: 'Technical depth on AWS', segment: 'Finale', origin: 'new', weight: 1, question: 'How deep and sound is the use of AWS under the hood?',
    levels: { 1: '', 2: '', 3: '', 4: '' } },
]

/** Round 1 criteria that the finale merges into another one: Clear impact into Real problem, Usable in real life into Easy to use. */
const MERGED_AWAY = ['v1', 'd4', 'd5'] // d5 (Clear pitch) is merged with Stage delivery into pitch_delivery
const MERGED_TEXT: Record<string, { name: string; question: string }> = {
  d1: { name: 'Real problem and clear impact', question: 'Is it a real problem for real people, and does the team show how the app helps them?' },
  v2: { name: 'Easy to use and usable in real life', question: 'Could its intended user use it without help, and could a real organisation start using it?' },
}

/** The 5 Round 1 criteria that stay after the merges (Clear pitch goes into pitch_delivery) (same keys as Round 1), re-scored from the finale. Weights come from the seed. */
const roundOneCriteria = (): FinaleCriterion[] =>
  round1Default().rubric.criteria.filter((c) => !MERGED_AWAY.includes(c.key)).map((c) => ({
    key: c.key, name: MERGED_TEXT[c.key]?.name ?? c.name, question: MERGED_TEXT[c.key]?.question ?? c.question, segment: c.segment, origin: 'round1' as const, weight: 1,
    levels: { ...c.levels }, ...(c.guide?.how ? { how: c.guide.how } : {}),
  }))

/** Apply the scoring package: its level text, its "what to look for at the finale" notes and its recommended weights. */
const seeded = (c: FinaleCriterion): FinaleCriterion => {
  const r = RUBRIC_SEED[c.key]
  const finale = (['1', '2', '3', '4'] as const).map((l) => `${l}: ${r.evidence[l]}`).join('\n')
  return { ...c, levels: { ...r.levels }, weight: r.weight, how: `At the finale, look for:\n${finale}` }
}

/** The Round 1 card keeps only an https image link and one line (max 200 characters, no line breaks); any other field is dropped.
 *  Both empty (or no card) = no card. */
export function round1Card(v: unknown, at: string, errors: string[]): Round1Card | undefined {
  if (v === undefined || v === null) return undefined
  if (!isObj(v)) { errors.push(`${at}: must be an object with image and line`); return undefined }
  const image = typeof v.image === 'string' ? v.image.trim() : ''
  const line = typeof v.line === 'string' ? v.line.trim() : ''
  if ((v.image !== undefined && typeof v.image !== 'string') || (v.line !== undefined && typeof v.line !== 'string')) { errors.push(`${at}: image and line must be text`); return undefined }
  if (image && !/^https:\/\/\S{1,500}$/.test(image)) errors.push(`${at}.image: must be an https link`)
  if (line.length > 200 || /[\r\n]/.test(line)) errors.push(`${at}.line: one line, at most 200 characters`)
  if (!image && !line) return undefined
  return { image, line }
}

/** 10 placeholder finalists; the seed replaces them with the real Round 1 Top 10. */
const placeholderFinalists = (): Finalist[] =>
  Array.from({ length: 10 }, (_, i) => ({ id: `f${i + 1}`, teamName: `Finalist ${i + 1}`, appName: `App ${i + 1}`, university: 'TODO', order: i + 1 }))

export const defaultFinaleConfig = (): FinaleConfig => ({
  eventName: 'AWS CendekiAwan 2026',
  title: 'Grand Finale scorecard',
  levelNames: ['Weak', 'Fair', 'Good', 'Excellent'],
  criteria: [...roundOneCriteria(), ...NEW_CRITERIA].map(seeded),
  finalists: placeholderFinalists(),
  deadline: null,
  liveDemoKey: 'live_demo',
  progressKey: 'progress',
  backupVideoCap: 2,
  // Owner decision 2026-12-15: general judges score 8 criteria: Round 1 d1, d3, v2, v4 plus pitch_delivery, live_demo, progress, responsible_ai (the last two from the stage only). Technical judges score 5; live_demo, progress, responsible_ai are pooled over all judges.
  groups: { general: ['d1', 'd3', 'v2', 'v4', 'pitch_delivery', 'live_demo', 'progress', 'responsible_ai'], technical: ['d2', 'tech_depth', 'responsible_ai', 'progress', 'live_demo'] },
  combine: { mode: 'pooled', defaultShare: { general: 0.5, technical: 0.5 }, perCriterion: {} },
  // Package 3.6b: pooled average. 'judge' centering is the committee's Thursday decision; the board always shows the raw and the centered total side by side.
  severity: { centering: 'off' },
  // Owner decision 2026-12-15: the AI technical judge counts equally with the two human technical judges (set 'advisory' to keep it out of the score).
  aiJudge: { mode: 'equal' },
  progress: { mode: 'evidence', evidenceShare: 0.5 },
  // Package 1.5: Live Demo, then Progress, then the judges' paper top-3 tally entered as the manual order (manual).
  tieBreak: ['live_demo', 'progress', 'manual'],
  noteMaxLen: 300,
  commentMaxLen: 500,
  sessionDays: 2,
  loginMaxFailures: 10,
  loginWindowMinutes: 10,
})

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v : undefined)

/** Validate and normalise a configuration from the operator or a seed file. Returns every problem found. */
export function validateFinaleConfig(raw: unknown): { config?: FinaleConfig; errors: string[] } {
  const errors: string[] = []
  if (!isObj(raw)) return { errors: ['config must be an object'] }
  const d = defaultFinaleConfig()
  const c = { ...d, ...raw } as Record<string, unknown>

  const criteria: FinaleCriterion[] = []
  if (!Array.isArray(c.criteria) || c.criteria.length === 0) errors.push('criteria: at least one criterion is needed')
  else {
    const seen = new Set<string>()
    c.criteria.forEach((x, i) => {
      const at = `criteria[${i}]`
      if (!isObj(x)) return void errors.push(`${at}: must be an object`)
      const key = str(x.key, 40)
      if (!key || !KEY_RE.test(key)) errors.push(`${at}.key: a-z, 0-9, _ (starts with a letter)`)
      else if (seen.has(key)) errors.push(`${at}.key: duplicate ${key}`)
      else seen.add(key)
      const name = str(x.name, 80)
      if (!name?.trim()) errors.push(`${at}.name: required`)
      const weight = x.weight
      if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0 || weight > 1000) errors.push(`${at}.weight: a number above 0 (max 1000)`)
      const lv = isObj(x.levels) ? x.levels : {}
      for (const l of ['1', '2', '3', '4']) if (!str(lv[l], 600)?.trim()) errors.push(`${at}.levels.${l}: required text (max 600)`)
      if (x.origin !== 'round1' && x.origin !== 'new') errors.push(`${at}.origin: round1 or new`)
      if (key && name && typeof weight === 'number') {
        criteria.push({
          key, name, weight, origin: x.origin === 'round1' ? 'round1' : 'new',
          question: str(x.question, 300) ?? '', segment: str(x.segment, 80) ?? 'Finale',
          levels: { 1: String(lv['1'] ?? ''), 2: String(lv['2'] ?? ''), 3: String(lv['3'] ?? ''), 4: String(lv['4'] ?? '') },
          ...(str(x.how, 2000) ? { how: x.how as string } : {}),
        })
      }
    })
  }
  const keys = new Set(criteria.map((x) => x.key))
  const keyRef = (v: unknown, at: string) => {
    if (typeof v !== 'string' || !keys.has(v)) errors.push(`${at}: must be one of the criterion keys`)
    return String(v)
  }
  const liveDemoKey = keyRef(c.liveDemoKey, 'liveDemoKey')
  const progressKey = keyRef(c.progressKey, 'progressKey')

  const finalists: Finalist[] = []
  if (!Array.isArray(c.finalists) || c.finalists.length === 0) errors.push('finalists: at least one finalist is needed')
  else {
    const ids = new Set<string>()
    c.finalists.forEach((x, i) => {
      const at = `finalists[${i}]`
      if (!isObj(x)) return void errors.push(`${at}: must be an object`)
      const id = str(x.id, 40)
      if (!id || !ID_RE.test(id)) errors.push(`${at}.id: letters, digits, - and _`)
      else if (ids.has(id)) errors.push(`${at}.id: duplicate ${id}`)
      else ids.add(id)
      const teamName = str(x.teamName, 80)
      if (!teamName?.trim()) errors.push(`${at}.teamName: required`)
      const order = x.order
      if (typeof order !== 'number' || !Number.isInteger(order) || order < 1) errors.push(`${at}.order: a whole number from 1`)
      for (const u of ['appUrl', 'deckUrl', 'videoUrl']) if (x[u] !== undefined && !/^https:\/\/\S{1,500}$/.test(String(x[u]))) errors.push(`${at}.${u}: must be an https link`)
      const card = round1Card(x.round1Card, `${at}.round1Card`, errors)
      if (id && teamName && typeof order === 'number') {
        finalists.push({
          id, teamName, order, appName: str(x.appName, 80) ?? '', university: str(x.university, 120) ?? '',
          ...(str(x.category, 40) ? { category: x.category as string } : {}),
          ...(x.appUrl ? { appUrl: String(x.appUrl) } : {}), ...(x.deckUrl ? { deckUrl: String(x.deckUrl) } : {}), ...(x.videoUrl ? { videoUrl: String(x.videoUrl) } : {}),
          ...(card ? { round1Card: card } : {}),
        })
      }
    })
    if (new Set(finalists.map((f) => f.order)).size !== finalists.length) errors.push('finalists: every order number must be different')
  }

  const subset = (g: 'general' | 'technical') => {
    const raw = isObj(c.groups) ? c.groups[g] : undefined
    if (!Array.isArray(raw) || raw.length === 0) { errors.push(`groups.${g}: a list with at least one criterion key`); return [] as string[] }
    raw.forEach((k, i) => { if (!keys.has(String(k))) errors.push(`groups.${g}[${i}]: not a criterion key`) })
    return [...new Set(raw.map(String))]
  }
  const groups = { general: subset('general'), technical: subset('technical') }
  const shareOf = (v: unknown, at: string): { general: number; technical: number } => {
    const o = isObj(v) ? v : {}
    const g = o.general, t = o.technical
    if (typeof g !== 'number' || typeof t !== 'number' || g < 0 || t < 0 || !Number.isFinite(g + t) || g + t <= 0) { errors.push(`${at}: general and technical shares, not negative, not both 0`); return { general: 0.5, technical: 0.5 } }
    return { general: g, technical: t }
  }
  const cb = isObj(c.combine) ? c.combine : {}
  if (cb.mode !== 'pooled' && cb.mode !== 'panel') errors.push('combine.mode: pooled or panel')
  const perRaw = isObj(cb.perCriterion) ? cb.perCriterion : {}
  const perCriterion: Record<string, { general: number; technical: number }> = {}
  for (const [k, v] of Object.entries(perRaw)) {
    if (!keys.has(k)) errors.push(`combine.perCriterion.${k}: not a criterion key`)
    else perCriterion[k] = shareOf(v, `combine.perCriterion.${k}`)
  }
  const combine = { mode: cb.mode === 'panel' ? 'panel' as const : 'pooled' as const, defaultShare: shareOf(cb.defaultShare, 'combine.defaultShare'), perCriterion }

  const sv = isObj(c.severity) ? c.severity : {}
  if (sv.centering !== 'off' && sv.centering !== 'judge') errors.push('severity.centering: off or judge')
  const severity = { centering: sv.centering === 'judge' ? 'judge' as const : 'off' as const }

  const ai = isObj(c.aiJudge) ? c.aiJudge : {}
  if (ai.mode !== 'equal' && ai.mode !== 'advisory') errors.push('aiJudge.mode: equal or advisory')
  const aiJudge = { mode: ai.mode === 'advisory' ? 'advisory' as const : 'equal' as const }

  const p = isObj(c.progress) ? c.progress : {}
  const mode = p.mode
  if (mode !== 'evidence' && mode !== 'weighted') errors.push('progress.mode: evidence or weighted')
  const share = p.evidenceShare
  if (typeof share !== 'number' || !(share >= 0 && share <= 1)) errors.push('progress.evidenceShare: a number from 0 to 1')

  const tie = Array.isArray(c.tieBreak) ? c.tieBreak : []
  tie.forEach((t, i) => { if (t !== 'manual' && !keys.has(String(t))) errors.push(`tieBreak[${i}]: a criterion key or manual`) })
  if (!Array.isArray(c.tieBreak)) errors.push('tieBreak: a list')

  let deadline: string | null = null
  if (c.deadline !== null && c.deadline !== undefined) {
    if (typeof c.deadline !== 'string' || Number.isNaN(Date.parse(c.deadline))) errors.push('deadline: an ISO time or null')
    else deadline = new Date(c.deadline).toISOString()
  }
  const bvc = c.backupVideoCap
  if (bvc !== 1 && bvc !== 2 && bvc !== 3 && bvc !== 4) errors.push('backupVideoCap: 1 to 4')
  const ln = c.levelNames
  if (!Array.isArray(ln) || ln.length !== 4 || ln.some((x) => !str(x, 30))) errors.push('levelNames: four short names')
  const int = (v: unknown, at: string, min: number, max: number) => {
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) errors.push(`${at}: a whole number from ${min} to ${max}`)
    return Number(v)
  }
  const out: FinaleConfig = {
    eventName: str(c.eventName, 120) ?? d.eventName, title: str(c.title, 120) ?? d.title,
    levelNames: (Array.isArray(ln) && ln.length === 4 ? ln.map(String) : d.levelNames) as FinaleConfig['levelNames'],
    criteria, groups, combine, severity, aiJudge, finalists: finalists.sort((a, b) => a.order - b.order), deadline, liveDemoKey, progressKey,
    backupVideoCap: (bvc === 1 || bvc === 2 || bvc === 3 || bvc === 4 ? bvc : 2) as Level,
    progress: { mode: mode === 'weighted' ? 'weighted' : 'evidence', evidenceShare: typeof share === 'number' ? share : 0.5 },
    tieBreak: tie.map(String),
    noteMaxLen: int(c.noteMaxLen, 'noteMaxLen', 0, 2000), commentMaxLen: int(c.commentMaxLen, 'commentMaxLen', 0, 2000),
    sessionDays: int(c.sessionDays, 'sessionDays', 1, 14), loginMaxFailures: int(c.loginMaxFailures, 'loginMaxFailures', 3, 1000),
    loginWindowMinutes: int(c.loginWindowMinutes, 'loginWindowMinutes', 1, 1440),
  }
  return errors.length ? { errors } : { config: out, errors }
}

/** True when the criteria (keys, order, weights) or the finalists changed: that changes what submitted sheets mean. */
export const scoringChanged = (a: FinaleConfig, b: FinaleConfig): boolean =>
  JSON.stringify([a.criteria.map((x) => [x.key, x.weight]), a.progress, a.groups, a.combine, a.severity, a.aiJudge, a.progressKey, a.liveDemoKey, a.finalists.map((f) => f.id)]) !==
  JSON.stringify([b.criteria.map((x) => [x.key, x.weight]), b.progress, b.groups, b.combine, b.severity, b.aiJudge, b.progressKey, b.liveDemoKey, b.finalists.map((f) => f.id)])

/** The configuration a judge may see: no weights, combination rule, progress mode or tie-break rule. Criteria are the judge's group subset. */
export function judgeView(c: FinaleConfig, group: 'general' | 'technical' = 'general'): JudgeFinaleConfig {
  /* eslint-disable @typescript-eslint/no-unused-vars */
  const { criteria, progress, tieBreak, backupVideoCap, groups, combine, severity, aiJudge, ...rest } = c
  return { ...rest, criteria: criteria.filter((x) => groups[group].includes(x.key)).map(({ weight: _w, ...x }) => x) }
}
