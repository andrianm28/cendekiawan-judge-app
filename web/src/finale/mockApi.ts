// In-memory Finale backend for tests and the no-server demo. The same main rules as api/src/finale/service.ts
// (subset per group, completeness, versions, lock, absent, facts-only for general judges), not a copy of its validation.
// Demo PINs: general judges 111111 222222 333333, technical judges 444444 (Ariel Yip) and 555555 (Andrian), operator 99999999.
import type { AdminState, AuditRow, ConfigReply, FinaleApi, JudgeState, Results } from './api'
import { defaultFinaleConfig, judgeView } from './domain/config'
import { computeFinaleResults, criteriaOf, evidenceFacts, isComplete, leaderboardCsv, sheetsCsv } from './domain/score'
import {
  FinaleApiError, type EvidenceBody, type FinaleConfig, type FinaleJudge, type LoginResult, type ProgressEvidence, type SheetBody, type SheetRecord, type StoredFinaleConfig,
} from './domain/types'

const DEMO_JUDGES: (FinaleJudge & { pin: string })[] = [
  { id: 'g1', name: 'General Judge 1', title: '', affiliation: '', group: 'general', pin: '111111' },
  { id: 'g2', name: 'General Judge 2', title: '', affiliation: '', group: 'general', pin: '222222' },
  { id: 'g3', name: 'General Judge 3', title: '', affiliation: '', group: 'general', pin: '333333' },
  { id: 'ariel', name: 'Ariel Yip', title: 'AWS Trainer', affiliation: 'AWS', group: 'technical', pin: '444444' },
  { id: 'andrian', name: 'Andrian', title: 'Technical judge', affiliation: 'Elitery', group: 'technical', pin: '555555' },
]

export interface MockFinaleApi extends FinaleApi {
  /** Test hook: every call fails like a dropped network while true. */
  offline: boolean
  /** Test hook: the server clock for deadline checks. */
  now: () => Date
}

export function createMockApi(init: { config?: FinaleConfig } = {}): MockFinaleApi {
  const config: StoredFinaleConfig = { version: 1, updatedAt: '2026-12-18T00:00:00Z', config: init.config ?? defaultFinaleConfig() }
  const cfg = () => config.config
  const sheets = new Map<string, SheetRecord>()
  const evidence = new Map<string, ProgressEvidence>()
  const absent = new Set<string>()
  let locked = false
  let manual: string[] = []
  const audit: AuditRow[] = []
  const bySession = (token: string) => {
    const [role, id] = token.split(':')
    return { role, id }
  }
  const make = (token = ''): MockFinaleApi => {
    const s = bySession(token)
    const guard = () => { if (api.offline) throw new TypeError('Failed to fetch') }
    const need = (...roles: string[]) => {
      guard()
      if (!roles.includes(s.role)) throw new FinaleApiError(s.role ? 403 : 401, s.role ? 'forbidden' : 'unauthorized', 'Not allowed')
    }
    const me = () => DEMO_JUDGES.find((j) => j.id === s.id)!
    const pub = (j: FinaleJudge & { pin?: string }): FinaleJudge => ({ id: j.id, name: j.name, title: j.title, affiliation: j.affiliation, group: j.group })
    const writable = (judgeId: string) => {
      if (locked) throw new FinaleApiError(423, 'locked', 'The Finale is locked. Not submitted.')
      if (cfg().deadline && api.now().getTime() > Date.parse(cfg().deadline!)) throw new FinaleApiError(423, 'deadline', 'The deadline has passed. Not submitted.')
      if (absent.has(judgeId)) throw new FinaleApiError(423, 'absent', 'You are marked absent. Not submitted.')
    }
    const api: MockFinaleApi = {
      offline: false,
      now: () => new Date(),
      withToken: (t) => { const n = make(t); n.now = () => api.now(); return Object.defineProperty(n, 'offline', { get: () => root.offline, set: (v: boolean) => { root.offline = v } }) },
      login: async (pin) => {
        guard()
        if (pin === '99999999') return { token: 'admin:admin', role: 'admin' } as LoginResult
        const j = DEMO_JUDGES.find((x) => x.pin === pin)
        if (!j) throw new FinaleApiError(401, 'bad_pin', 'Wrong PIN')
        return { token: `${j.group === 'technical' ? 'technical' : 'judge'}:${j.id}`, role: j.group === 'technical' ? 'technical' : 'judge', judge: pub(j) }
      },
      publicConfig: async () => { guard(); return { eventName: cfg().eventName, title: cfg().title } },
      config: async (): Promise<ConfigReply> => {
        need('judge', 'technical', 'admin')
        return s.role === 'admin' ? structuredClone(config) : { version: config.version, updatedAt: config.updatedAt, config: judgeView(cfg(), me().group) }
      },
      state: async (): Promise<JudgeState> => {
        need('judge', 'technical')
        const j = me()
        const all = [...evidence.values()]
        return structuredClone({
          configVersion: config.version, serverTime: api.now().toISOString(), locked, deadline: cfg().deadline, judge: pub(j), absent: absent.has(j.id), finalists: cfg().finalists,
          sheets: [...sheets.values()].filter((x) => x.judgeId === j.id),
          ...(j.group === 'technical' ? { evidence: all.filter((x) => x.judgeId === j.id) } : { facts: evidenceFacts(all) }),
        })
      },
      saveScore: async (teamId, body: SheetBody) => {
        need('judge', 'technical')
        const j = me()
        writable(j.id)
        const allowed = new Set(criteriaOf(cfg(), j.group).map((x) => x.key))
        if (Object.keys(body.sheet).some((k) => !allowed.has(k))) throw new FinaleApiError(400, 'bad_sheet', 'Criterion not scored by your group')
        if (body.status === 'submitted' && !isComplete(cfg(), j.group, body.sheet)) throw new FinaleApiError(400, 'incomplete', 'Score every criterion before you submit')
        const cur = sheets.get(`${j.id}#${teamId}`)
        if (cur && body.version <= cur.version) throw new FinaleApiError(409, 'stale', 'A newer version exists', structuredClone(cur))
        const rec: SheetRecord = { ...body, judgeId: j.id, teamId, updatedAt: api.now().toISOString() }
        sheets.set(`${j.id}#${teamId}`, rec)
        return structuredClone(rec)
      },
      saveEvidence: async (teamId, body: EvidenceBody) => {
        need('technical')
        const j = me()
        writable(j.id)
        const cur = evidence.get(`${j.id}#${teamId}`)
        if (cur && body.version <= cur.version) throw new FinaleApiError(409, 'stale', 'A newer version exists', structuredClone(cur))
        const rec: ProgressEvidence = { ...body, teamId, judgeId: j.id, updatedAt: api.now().toISOString() }
        evidence.set(`${j.id}#${teamId}`, rec)
        return structuredClone(rec)
      },
      adminState: async (): Promise<AdminState> => {
        need('admin')
        return structuredClone({
          configVersion: config.version, serverTime: api.now().toISOString(), locked, deadline: cfg().deadline, finalists: cfg().finalists, judges: DEMO_JUDGES.map(pub),
          absent: [...absent], sheets: [...sheets.values()], evidence: [...evidence.values()], manualOrder: manual,
        })
      },
      results: async (): Promise<Results> => {
        need('admin')
        return { ...computeFinaleResults(cfg(), DEMO_JUDGES.map(pub), [...absent], [...sheets.values()], [...evidence.values()], manual), locked }
      },
      setLocked: async (l, force) => {
        need('admin')
        const r = computeFinaleResults(cfg(), DEMO_JUDGES.map(pub), [...absent], [...sheets.values()], [...evidence.values()], manual)
        if (l && !force && r.provisional) throw new FinaleApiError(409, 'incomplete', `${r.expected - r.submitted} sheets are still missing.`)
        locked = l
        return { locked }
      },
      setAbsent: async (id, a) => { need('admin'); if (a) absent.add(id); else absent.delete(id); return {} },
      putManualOrder: async (order) => { need('admin'); manual = order; return {} },
      correctScore: async (judgeId, teamId, body) => {
        need('admin')
        const cur = sheets.get(`${judgeId}#${teamId}`)
        const rec: SheetRecord = { ...body, status: 'submitted', version: (cur?.version ?? 0) + 1, judgeId, teamId, updatedAt: api.now().toISOString() }
        sheets.set(`${judgeId}#${teamId}`, rec)
        audit.push({ at: rec.updatedAt, actor: 'admin', action: 'correct_score', detail: { judgeId, teamId, reason: body.reason } })
        return rec
      },
      saveConfig: async (c) => { need('admin'); config.config = c; config.version++; return structuredClone(config) },
      exportCsv: async (kind) => {
        need('admin')
        const js = DEMO_JUDGES.map(pub)
        if (kind === 'sheets') return sheetsCsv(cfg(), js, [...sheets.values()])
        return leaderboardCsv(cfg(), computeFinaleResults(cfg(), js, [...absent], [...sheets.values()], [...evidence.values()], manual), [...evidence.values()])
      },
      audit: async () => { need('admin'); return [...audit] },
    }
    return api
  }
  const root = make()
  return root
}
