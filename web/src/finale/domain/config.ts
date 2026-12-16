// Finale configuration: defaults, validation, and the judge-facing view (no weights).
// Everything event-specific lives here as data; the service and screens read it from the stored config.
import { FINALE_CRITERIA } from './rubric'
import type { ExcludedPair, FinaleConfig, FinaleCriterion, Finalist, JudgeFinaleConfig, Level, Round1Card } from './types'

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
  criteria: FINALE_CRITERIA.map((c) => ({ ...c, levels: { ...c.levels } })),
  finalists: placeholderFinalists(),
  deadline: null,
  liveDemoKey: 'a1',
  backupVideoCap: 2,
  // Final rubric 16 Dec 2026: Partly verified caps B1 and B2 at 3, Not verified at 2. Applied to each score when results are computed.
  validation: { capCriteria: ['b1', 'b2'], caps: { partly: 3, not_verified: 2 } },
  // Tie-break: A1 Live demo, then B1, then the judges' top-3 tally entered as the operator's order (manual); the operator decides the rest.
  tieBreak: ['a1', 'b1', 'manual'],
  excluded: [],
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
      if (key && name && typeof weight === 'number') {
        criteria.push({
          key, name, weight,
          question: str(x.question, 300) ?? '', segment: str(x.segment, 80) ?? 'Finale',
          levels: { 1: String(lv['1'] ?? ''), 2: String(lv['2'] ?? ''), 3: String(lv['3'] ?? ''), 4: String(lv['4'] ?? '') },
          ...(str(x.how, 2000) ? { how: x.how as string } : {}),
        })
      }
    })
  }
  const weightSum = criteria.reduce((a, x) => a + x.weight, 0)
  if (criteria.length && Math.abs(weightSum - 100) > 1e-6) errors.push(`criteria: the weights must add up to 100 (now ${weightSum})`)
  const keys = new Set(criteria.map((x) => x.key))
  const keyRef = (v: unknown, at: string) => {
    if (typeof v !== 'string' || !keys.has(v)) errors.push(`${at}: must be one of the criterion keys`)
    return String(v)
  }
  const liveDemoKey = keyRef(c.liveDemoKey, 'liveDemoKey')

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

  const vd = isObj(c.validation) ? c.validation : {}
  const capCriteria = Array.isArray(vd.capCriteria) ? vd.capCriteria.map(String) : []
  if (!Array.isArray(vd.capCriteria)) errors.push('validation.capCriteria: a list of criterion keys')
  capCriteria.forEach((k, i) => { if (!keys.has(k)) errors.push(`validation.capCriteria[${i}]: not a criterion key`) })
  const capsRaw = isObj(vd.caps) ? vd.caps : {}
  const lvl = (v: unknown, at: string): Level => { if (v !== 1 && v !== 2 && v !== 3 && v !== 4) { errors.push(`${at}: 1 to 4`); return 3 } return v }
  const caps = { partly: lvl(capsRaw.partly, 'validation.caps.partly'), not_verified: lvl(capsRaw.not_verified, 'validation.caps.not_verified') }
  const validation = { capCriteria, caps }

  const tie = Array.isArray(c.tieBreak) ? c.tieBreak : []
  tie.forEach((t, i) => { if (t !== 'manual' && !keys.has(String(t))) errors.push(`tieBreak[${i}]: a criterion key or manual`) })
  if (!Array.isArray(c.tieBreak)) errors.push('tieBreak: a list')

  const excluded: ExcludedPair[] = []
  if (c.excluded !== undefined && !Array.isArray(c.excluded)) errors.push('excluded: a list of { judgeId, teamId }')
  else (Array.isArray(c.excluded) ? c.excluded : []).forEach((x, i) => {
    const at = `excluded[${i}]`
    if (!isObj(x) || typeof x.judgeId !== 'string' || !ID_RE.test(x.judgeId) || typeof x.teamId !== 'string') return void errors.push(`${at}: needs judgeId and teamId`)
    if (!finalists.some((f) => f.id === x.teamId)) return void errors.push(`${at}.teamId: not a finalist`)
    if (!excluded.some((e) => e.judgeId === x.judgeId && e.teamId === x.teamId)) excluded.push({ judgeId: x.judgeId, teamId: x.teamId })
  })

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
    criteria, validation, finalists: finalists.sort((a, b) => a.order - b.order), deadline, liveDemoKey,
    backupVideoCap: (bvc === 1 || bvc === 2 || bvc === 3 || bvc === 4 ? bvc : 2) as Level,
    tieBreak: tie.map(String), excluded,
    noteMaxLen: int(c.noteMaxLen, 'noteMaxLen', 0, 2000), commentMaxLen: int(c.commentMaxLen, 'commentMaxLen', 0, 2000),
    sessionDays: int(c.sessionDays, 'sessionDays', 1, 14), loginMaxFailures: int(c.loginMaxFailures, 'loginMaxFailures', 3, 1000),
    loginWindowMinutes: int(c.loginWindowMinutes, 'loginWindowMinutes', 1, 1440),
  }
  return errors.length ? { errors } : { config: out, errors }
}

/** True when the criteria (keys, order, weights), the validator caps or the finalists changed: that changes what submitted sheets mean. */
export const scoringChanged = (a: FinaleConfig, b: FinaleConfig): boolean =>
  JSON.stringify([a.criteria.map((x) => [x.key, x.weight]), a.validation, a.liveDemoKey, a.finalists.map((f) => f.id)]) !==
  JSON.stringify([b.criteria.map((x) => [x.key, x.weight]), b.validation, b.liveDemoKey, b.finalists.map((f) => f.id)])

/** The configuration a judge may see: no weights, no tie-break rule, no conflict exclusions. */
export function judgeView(c: FinaleConfig): JudgeFinaleConfig {
  /* eslint-disable @typescript-eslint/no-unused-vars */
  const { criteria, tieBreak, backupVideoCap, excluded, ...rest } = c
  return { ...rest, criteria: criteria.map(({ weight: _w, ...x }) => x) }
}
