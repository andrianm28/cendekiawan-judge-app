// Local-first sync for a judge's device, like web/src/sync: every tap is saved on the device first
// (localStorage), a sync round then uploads waiting sheets and takes the server's view.
import { applyEdit, mergeServer, waiting, type LocalSheet, type LocalSheets } from './logic'
import type { Round1Api } from './api'
import { ApiError, type Entry, type R1Judge, type SheetRecord } from './types'
import type { R1PartialSheet } from './domain/types'

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

interface Saved { epoch: string | null; sheets: LocalSheets }

export class SheetStore {
  private readonly kv: KV
  private readonly judgeId: string
  /** One store per judge and stage: sheets of different stages never mix. */
  constructor(kv: KV, judgeId: string, stageId: string) { this.kv = kv; this.judgeId = `${judgeId}:${stageId}` }
  private get k() { return `r1-sheets:${this.judgeId}` }
  load(): Saved {
    try { return (JSON.parse(this.kv.getItem(this.k) ?? 'null') as Saved | null) ?? { epoch: null, sheets: {} } } catch { return { epoch: null, sheets: {} } }
  }
  save(s: Saved) { try { this.kv.setItem(this.k, JSON.stringify(s)) } catch { /* storage full or private mode: the sheet stays in memory */ } }
  edit(entryId: string, change: { sheet?: R1PartialSheet; note?: string; feedback?: string; status?: 'draft' | 'submitted' }): LocalSheets {
    const s = this.load()
    s.sheets = { ...s.sheets, [entryId]: applyEdit(s.sheets[entryId], change) }
    this.save(s)
    return s.sheets
  }
  /** The server refused this version (round locked). Keep it unsynced and visible; never show it as submitted. */
  markRefused(entryId: string, version: number) {
    const s = this.load()
    const cur = s.sheets[entryId]
    if (cur && cur.version === version) { s.sheets = { ...s.sheets, [entryId]: { ...cur, refused: true } }; this.save(s) }
  }
  /** Mark synced only if the sheet was not edited again while the upload was in flight. */
  markSynced(entryId: string, version: number) {
    const s = this.load()
    const cur = s.sheets[entryId]
    if (cur && cur.version === version) { s.sheets = { ...s.sheets, [entryId]: { ...cur, synced: true } }; this.save(s) }
  }
}

export interface SyncResult {
  online: boolean
  sheets: LocalSheets
  waiting: number
  locked: boolean
  /** The operator marked this judge absent: the server refuses their writes. */
  absent: boolean
  judge?: R1Judge
  /** Version of the configuration the server runs; the app reloads the config when it changes. */
  configVersion?: number
  entries?: Entry[]
  /** Sheets with unsynced edits that the server copy replaced (operator correction). */
  replaced: string[]
  rejected: number
  error?: string
}

export async function syncJudge(api: Round1Api, store: SheetStore, stageId: string): Promise<SyncResult> {
  const offline = (e: unknown, locked = false): SyncResult => {
    const sheets = store.load().sheets
    return { online: false, sheets, waiting: waiting(sheets).length, locked, absent: false, replaced: [], rejected: 0, error: e instanceof ApiError && e.status === 401 ? 'unauthorized' : e instanceof Error ? e.message : String(e) }
  }
  try {
    const state = await api.judgeState(stageId)
    let saved = store.load()
    // After an operator reset the local sheets belong to the old data: drop them.
    if (saved.epoch !== null && saved.epoch !== state.epoch) saved = { epoch: state.epoch, sheets: {} }
    const merged = mergeServer(saved.sheets, state.sheets, state.locked)
    store.save({ epoch: state.epoch, sheets: merged.sheets })
    let rejected = 0
    let locked = state.locked
    const replaced = [...merged.replaced]
    for (const id of waiting(merged.sheets)) {
      const mine = store.load().sheets[id] as LocalSheet
      if (mine.refused) continue
      try {
        await api.saveScore(stageId, id, { sheet: mine.sheet, note: mine.note, feedback: mine.feedback ?? '', status: mine.status, version: mine.version })
        store.markSynced(id, mine.version)
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        if (e.status === 423 && e.code === 'absent') {
          rejected++ // an absent judge's writes are refused until the operator marks them present
        } else if (e.status === 409 || e.status === 423) {
          // The server copy wins; a locked round freezes everything.
          if (e.status === 423) { locked = true; if (!e.current) store.markRefused(id, mine.version) }
          if (e.current) {
            const s = store.load()
            const r = mergeServer(s.sheets, [e.current as SheetRecord], true)
            store.save({ ...s, sheets: r.sheets })
            replaced.push(id)
          }
        } else if (e.status === 401) throw e
        else rejected++ // 400/403/404: the server will never take this sheet; keep it and go on
      }
    }
    const sheets = store.load().sheets
    return { online: true, sheets, waiting: waiting(sheets).length, locked, absent: state.absent === true, judge: state.judge, configVersion: state.configVersion, entries: state.entries, replaced: [...new Set(replaced)], rejected }
  } catch (e) {
    return offline(e)
  }
}
