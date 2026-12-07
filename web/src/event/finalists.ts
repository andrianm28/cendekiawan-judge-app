// Import of finalists from CSV or JSON, including the CSV the Round 1 exporter writes
// (web/src/round1/domain/exportCsv.ts: Rank, Entry, Team, App, University, Category, Final, Judges done, ...).
// Pure: returns teams (and any new categories); the operator reviews them in Settings before saving.

import type { Category, EventConfig, Team } from './types'

export interface ImportOptions {
  /** Column name (as in the file's header) per team field, overriding the automatic match. */
  mapping?: Partial<Record<FinalistField, string>>
  /** Unknown category values create new categories instead of being reported. */
  createCategories?: boolean
  /** Limit to the first N rows after sorting by Rank (e.g. the Top 10); 0 = all. */
  top?: number
}

export const FINALIST_FIELDS = ['rank', 'id', 'teamName', 'appName', 'university', 'universityFull', 'category', 'appUrl', 'deckUrl', 'videoUrl', 'order'] as const
export type FinalistField = (typeof FINALIST_FIELDS)[number]

/** Header names (lower-cased, spaces removed) that mean each field. Round 1's default headers come first. */
const SYNONYMS: Record<FinalistField, string[]> = {
  rank: ['rank', 'position', '#'],
  id: ['entry', 'entryid', 'id', 'teamid'],
  teamName: ['team', 'teamname', 'team_name'],
  appName: ['app', 'appname', 'app_name', 'application', 'project'],
  university: ['university', 'organisation', 'organization', 'affiliation', 'institution'],
  universityFull: ['universityfull', 'organisationfull', 'universitylong'],
  category: ['category', 'categoryid', 'theme', 'track'],
  appUrl: ['appurl', 'app_url', 'applink', 'link', 'url'],
  deckUrl: ['deckurl', 'deck_url', 'deck'],
  videoUrl: ['videourl', 'video_url', 'video'],
  order: ['order', 'showcaseorder', 'runningorder'],
}

export interface ImportResult {
  teams: Team[]
  newCategories: Category[]
  /** Header name -> field, as matched. */
  mapped: Partial<Record<FinalistField, string>>
  problems: string[]
}

/** Minimal RFC 4180 CSV reader (quotes, doubled quotes, CRLF). */
export function parseCsv(textIn: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const s = textIn.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c !== '')) rows.push(row)
  return rows
}

/** The Round 1 CSV writer prefixes text cells that start with = + - @ with a quote; undo that. */
const clean = (v: string): string => v.trim().replace(/^'(?=[=+\-@\t\r])/, '')
const norm = (h: string) => h.toLowerCase().replace(/[\s_-]/g, '')
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'category'

/** Parse a JSON array (of team-like objects) or a CSV text into records keyed by header. */
function toRecords(input: string): { headers: string[]; rows: Record<string, string>[] } {
  const t = input.trim()
  if (t.startsWith('[') || t.startsWith('{')) {
    const data = JSON.parse(t) as unknown
    const arr = Array.isArray(data) ? data : (data as { teams?: unknown; entries?: unknown }).teams ?? (data as { entries?: unknown }).entries
    if (!Array.isArray(arr)) throw new Error('JSON must be a list of teams, or an object with "teams" or "entries"')
    const rows = arr.map((o) => Object.fromEntries(Object.entries(o as Record<string, unknown>).map(([k, v]) => [k, v == null ? '' : String(v)])))
    return { headers: [...new Set(rows.flatMap((r) => Object.keys(r)))], rows }
  }
  const [head, ...body] = parseCsv(t)
  if (!head) throw new Error('The file is empty')
  const headers = head.map((h) => h.trim())
  return { headers, rows: body.map((r) => Object.fromEntries(headers.map((h, i) => [h, clean(r[i] ?? '')]))) }
}

export function importFinalists(input: string, ev: Pick<EventConfig, 'categories' | 'limits'>, opts: ImportOptions = {}): ImportResult {
  const problems: string[] = []
  let parsed
  try { parsed = toRecords(input) } catch (e) { return { teams: [], newCategories: [], mapped: {}, problems: [(e as Error).message] } }
  const { headers, rows } = parsed
  const mapped: Partial<Record<FinalistField, string>> = {}
  for (const f of FINALIST_FIELDS) {
    const want = opts.mapping?.[f]
    const hit = want ? headers.find((h) => h === want) : headers.find((h) => SYNONYMS[f].includes(norm(h)))
    if (want && !hit) problems.push(`Column "${want}" not found`)
    if (hit) mapped[f] = hit
  }
  for (const f of ['teamName', 'appName'] as const) if (!mapped[f]) problems.push(`No column found for ${f}; map one`)
  if (!mapped.teamName && mapped.appName) mapped.teamName = mapped.appName
  if (!mapped.appName && mapped.teamName) mapped.appName = mapped.teamName
  if (problems.some((p) => p.startsWith('No column') && !mapped.teamName)) return { teams: [], newCategories: [], mapped, problems }

  const get = (r: Record<string, string>, f: FinalistField) => (mapped[f] ? r[mapped[f]!] ?? '' : '')
  let list = rows.map((r, i) => ({ r, i, rank: Number(get(r, 'rank')) }))
  if (mapped.rank) list = list.filter((x) => Number.isFinite(x.rank) && x.rank > 0).sort((a, b) => a.rank - b.rank || a.i - b.i)
  if (opts.top && opts.top > 0) list = list.slice(0, opts.top)

  const cats = new Map(ev.categories.map((c) => [c.id, c]))
  const byName = new Map(ev.categories.map((c) => [c.name.toLowerCase(), c]))
  const newCategories: Category[] = []
  const used = new Set<string>()
  const teams: Team[] = list.map(({ r }, n) => {
    const raw = get(r, 'category')
    let category = ''
    if (raw) {
      const hit = cats.get(raw.toLowerCase()) ?? byName.get(raw.toLowerCase()) ?? newCategories.find((c) => c.name.toLowerCase() === raw.toLowerCase())
      if (hit) category = hit.id
      else if (opts.createCategories) {
        let id = slug(raw)
        while (cats.has(id) || newCategories.some((c) => c.id === id)) id = `${id.slice(0, 27)}-${newCategories.length + 2}`
        newCategories.push({ id, name: raw, image: '' })
        category = id
      } else problems.push(`Row ${n + 1}: unknown category "${raw}"`)
    } else problems.push(`Row ${n + 1}: no category`)
    let id = get(r, 'id') ? slug(get(r, 'id')) : ''
    if (!id || used.has(id)) id = `t${String(n + 1).padStart(2, '0')}`
    while (used.has(id)) id = `${id}x`.slice(0, 30)
    used.add(id)
    const order = Number(get(r, 'order'))
    const url = (v: string) => (/^https:\/\//i.test(v) ? v.slice(0, ev.limits.maxUrl) : '')
    return {
      id, order: Number.isInteger(order) && order > 0 ? order : n + 1, category,
      university: get(r, 'university').slice(0, ev.limits.maxText) || 'University', universityFull: get(r, 'universityFull').slice(0, ev.limits.maxText),
      teamName: get(r, 'teamName').slice(0, ev.limits.maxText), appName: (get(r, 'appName') || get(r, 'teamName')).slice(0, ev.limits.maxText),
      appUrl: url(get(r, 'appUrl')), deckUrl: url(get(r, 'deckUrl')), videoUrl: url(get(r, 'videoUrl')),
    }
  })
  if (teams.length === 0) problems.push('No teams found in the file')
  if (teams.some((t) => !t.teamName)) problems.push('Some rows have no team name')
  return { teams, newCategories, mapped, problems }
}

/** Apply an import to a configuration: teams replaced, new categories appended (unused ones dropped when asked). */
export function applyFinalists(ev: EventConfig, r: ImportResult, opts: { dropUnusedCategories?: boolean } = {}): EventConfig {
  const next = structuredClone(ev)
  next.categories = [...next.categories, ...r.newCategories]
  next.teams = r.teams
  if (opts.dropUnusedCategories) {
    const used = new Set(r.teams.map((t) => t.category))
    next.categories = next.categories.filter((c) => used.has(c.id))
    next.judges = next.judges.map((j) => (j.category && !used.has(j.category) ? { ...j, category: '' } : j))
  }
  return next
}
