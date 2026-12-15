// Local-first sync for a judge's device. Every tap is saved on the device first (localStorage); a sync round then
// uploads waiting items and takes the server's view. A sheet the server refuses (locked, deadline, absent) stays on the
// device marked `refused` and is NEVER shown as submitted.
import type { FinaleApi, JudgeState } from './api'
import { FinaleApiError, type EvidenceBody, type EvidenceFacts, type Finalist, type FinaleJudge, type PartialSheet, type ProgressEvidence, type SheetRecord } from './domain/types'
import { emptySide } from './domain/types'
import { isLevel } from './domain/score'

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export type SheetData = { sheet: PartialSheet; note: string; backupVideo: boolean; status: 'draft' | 'submitted'; reasons?: Record<string, string> }
export type EvidenceData = Omit<EvidenceBody, 'version'>
/** An item as held on the device: the data, its version, and whether the server has this version. */
export type Local<T> = T & { version: number; synced: boolean; refused?: boolean }
export type LocalSheet = Local<SheetData>
export type LocalEvidence = Local<EvidenceData>
export interface Saved { sheets: Record<string, LocalSheet>; evidence: Record<string, LocalEvidence> }

export const emptyEvidence = (): EvidenceData => ({ baseline: emptySide(), final: emptySide(), rating: null, comment: '', coachedClosely: false })

/** A judge's edit: bumps the version and marks it unsynced; changing a submitted sheet makes it a draft again. */
export function editSheet(prev: LocalSheet | undefined, change: Partial<SheetData>): LocalSheet {
  const base: LocalSheet = prev ?? { sheet: {}, note: '', backupVideo: false, status: 'draft', version: 0, synced: true }
  const status = change.status ?? (base.status === 'submitted' ? 'draft' : base.status)
  return { sheet: { ...base.sheet, ...change.sheet }, note: change.note ?? base.note, backupVideo: change.backupVideo ?? base.backupVideo, status, ...(change.reasons || base.reasons ? { reasons: { ...base.reasons, ...change.reasons } } : {}), version: base.version + 1, synced: false }
}
export function editEvidence(prev: LocalEvidence | undefined, change: Partial<EvidenceData>): LocalEvidence {
  const base: LocalEvidence = prev ?? { ...emptyEvidence(), version: 0, synced: true }
  return { ...base, ...change, refused: undefined, version: base.version + 1, synced: false }
}

/**
 * Merge the server's items into the device's:
 * - locked: the server copy always wins; no local copy: take the server's;
 * - local synced: take the server's when newer; local has unsynced edits: keep them unless the server holds an equal or newer version (listed in `replaced`).
 */
export function mergeServer<T extends { version: number }>(local: Record<string, Local<T>>, server: (T & { teamId: string })[], locked: boolean) {
  const out = { ...local }
  const replaced: string[] = []
  for (const r of server) {
    const mine = out[r.teamId]
    const incoming = { ...r, synced: true } as unknown as Local<T>
    if (!mine) { out[r.teamId] = incoming; continue }
    if (mine.refused && r.version < mine.version) continue // keep the refused edit visible as Not submitted
    const take = locked ? r.version !== mine.version || !mine.synced : mine.synced ? r.version > mine.version : r.version >= mine.version
    if (!take) continue
    if (!mine.synced) replaced.push(r.teamId)
    out[r.teamId] = incoming
  }
  return { items: out, replaced }
}

export const waiting = <T>(items: Record<string, Local<T>>): string[] => Object.keys(items).filter((id) => !items[id].synced && !items[id].refused)
export const refusedIds = <T>(items: Record<string, Local<T>>): string[] => Object.keys(items).filter((id) => items[id].refused === true)

export class LocalStore {
  private readonly kv: KV
  private readonly key: string
  constructor(kv: KV, judgeId: string) { this.kv = kv; this.key = `fin-local:${judgeId}` }
  load(): Saved {
    try {
      const s = JSON.parse(this.kv.getItem(this.key) ?? 'null') as Partial<Saved> | null
      return { sheets: s?.sheets ?? {}, evidence: s?.evidence ?? {} }
    } catch { return { sheets: {}, evidence: {} } }
  }
  save(s: Saved) { try { this.kv.setItem(this.key, JSON.stringify(s)) } catch { /* storage full or private mode: it stays in memory */ } }
  editSheet(teamId: string, change: Partial<SheetData>): Saved {
    const s = this.load()
    s.sheets = { ...s.sheets, [teamId]: editSheet(s.sheets[teamId], change) }
    this.save(s)
    return s
  }
  editEvidence(teamId: string, change: Partial<EvidenceData>): Saved {
    const s = this.load()
    s.evidence = { ...s.evidence, [teamId]: editEvidence(s.evidence[teamId], change) }
    this.save(s)
    return s
  }
  private mark(kind: 'sheets' | 'evidence', teamId: string, version: number, patch: { synced?: true; refused?: true }) {
    const s = this.load()
    const cur = s[kind][teamId]
    if (cur && cur.version === version) { (s[kind] as Record<string, unknown>)[teamId] = { ...cur, ...patch }; this.save(s) }
  }
  /** Mark synced only if the item was not edited again while the upload was in flight. */
  markSynced(kind: 'sheets' | 'evidence', teamId: string, version: number) { this.mark(kind, teamId, version, { synced: true }) }
  markRefused(kind: 'sheets' | 'evidence', teamId: string, version: number) { this.mark(kind, teamId, version, { refused: true }) }
}

export type TeamStatus = 'todo' | 'draft' | 'submitted' | 'refused'
export const teamStatus = (cfg: { criteria: { key: string }[] }, s: LocalSheet | undefined): { status: TeamStatus; scored: number } => {
  const scored = s ? cfg.criteria.filter((x) => isLevel(s.sheet[x.key])).length : 0
  if (!s) return { status: 'todo', scored }
  if (s.refused) return { status: 'refused', scored }
  if (s.status === 'submitted') return { status: 'submitted', scored }
  return { status: scored > 0 || s.note || s.backupVideo ? 'draft' : 'todo', scored }
}

export interface SyncResult {
  online: boolean
  saved: Saved
  waiting: number
  /** Items the server refused: kept on the device, never counted as submitted. */
  refused: number
  locked: boolean
  absent: boolean
  deadline: string | null
  judge?: FinaleJudge
  configVersion?: number
  finalists?: Finalist[]
  facts?: EvidenceFacts[]
  /** Teams where unsynced edits were replaced by the server copy (an operator correction). */
  replaced: string[]
  error?: string
}

const count = (s: Saved) => waiting(s.sheets).length + waiting(s.evidence).length
const refusedCount = (s: Saved) => refusedIds(s.sheets).length + refusedIds(s.evidence).length

export async function syncJudge(api: FinaleApi, store: LocalStore): Promise<SyncResult> {
  const offline = (e: unknown): SyncResult => {
    const saved = store.load()
    return { online: false, saved, waiting: count(saved), refused: refusedCount(saved), locked: false, absent: false, deadline: null, replaced: [], error: e instanceof FinaleApiError && e.status === 401 ? 'unauthorized' : e instanceof Error ? e.message : String(e) }
  }
  try {
    const state: JudgeState = await api.state()
    const saved = store.load()
    const sh = mergeServer<SheetData & { version: number }>(saved.sheets, state.sheets, state.locked)
    const ev = mergeServer<EvidenceData & { version: number }>(saved.evidence, (state.evidence ?? []) as ProgressEvidence[], state.locked)
    store.save({ sheets: sh.items, evidence: ev.items })
    let locked = state.locked
    const replaced = [...sh.replaced, ...ev.replaced]
    const upload = async <T extends { version: number }>(kind: 'sheets' | 'evidence', send: (id: string, l: Local<T>) => Promise<unknown>) => {
      for (const id of waiting(store.load()[kind] as unknown as Record<string, Local<T>>)) {
        const mine = store.load()[kind][id] as unknown as Local<T>
        try {
          await send(id, mine)
          store.markSynced(kind, id, mine.version)
        } catch (e) {
          if (!(e instanceof FinaleApiError)) throw e
          if (e.status === 401) throw e
          if (e.status === 423) { locked = locked || e.code === 'locked'; store.markRefused(kind, id, mine.version) }
          else if (e.status === 409 && e.current) {
            const s = store.load()
            const r = mergeServer(s[kind] as unknown as Record<string, Local<T>>, [e.current as T & { teamId: string }], true)
            store.save({ ...s, [kind]: r.items })
            replaced.push(id)
          } else store.markRefused(kind, id, mine.version) // 400/404: the server will never take this version
        }
      }
    }
    await upload<SheetData & { version: number }>('sheets', (id, m) => api.saveScore(id, { sheet: m.sheet, note: m.note, backupVideo: m.backupVideo, status: m.status, ...(m.reasons ? { reasons: m.reasons } : {}), version: m.version }))
    if (state.evidence) {
      await upload<EvidenceData & { version: number }>('evidence', (id, m) => api.saveEvidence(id, { baseline: m.baseline, final: m.final, rating: m.rating, comment: m.comment, coachedClosely: m.coachedClosely, version: m.version }))
    }
    const done = store.load()
    return { online: true, saved: done, waiting: count(done), refused: refusedCount(done), locked, absent: state.absent, deadline: state.deadline, judge: state.judge, configVersion: state.configVersion, finalists: state.finalists, facts: state.facts, replaced: [...new Set(replaced)] }
  } catch (e) {
    return offline(e)
  }
}

export type { SheetRecord }
