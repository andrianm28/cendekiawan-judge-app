// Finale storage seam. One small key-value layer (rows pk/sk -> value) with two backends:
// in memory (tests, local runs) and DynamoDB (dynamoStore.ts, every pk starts with 'FIN#', so Round 1 rows are never touched).
import { randomUUID } from 'node:crypto'
import type { EvidenceBody, FinaleJudge, ProgressEvidence, SheetRecord, StoredFinaleConfig } from '../../../web/src/finale/domain/types'
import type { AuditEntry, LoginFailures } from '../store'

export interface FinJudge extends FinaleJudge { pinHash: string }

export interface Row { pk: string; sk: string; value: unknown }
export interface KV {
  get(pk: string, sk: string): Promise<unknown | undefined>
  put(pk: string, sk: string, value: unknown): Promise<void>
  del(pk: string, sk: string): Promise<void>
  list(pk: string): Promise<Row[]>
}

export const META = 'FIN#META'
export const SHEET = 'FIN#SHEET'
export const EVID = 'FIN#EVID'
export const AUDIT = 'FIN#AUDIT'
/** Every partition the finale owns; snapshot, restore and undo touch these and nothing else. */
export const FIN_PARTITIONS = [META, SHEET, EVID, AUDIT]

export interface FinStore {
  getConfig(): Promise<StoredFinaleConfig | undefined>
  putConfig(c: StoredFinaleConfig): Promise<void>
  getJudges(): Promise<FinJudge[]>
  putJudges(j: FinJudge[]): Promise<void>
  getAdminPinHash(): Promise<string | undefined>
  putAdminPinHash(h: string): Promise<void>
  getSheet(judgeId: string, teamId: string): Promise<SheetRecord | undefined>
  putSheet(s: SheetRecord): Promise<void>
  listSheets(): Promise<SheetRecord[]>
  getEvidence(judgeId: string, teamId: string): Promise<ProgressEvidence | undefined>
  putEvidence(e: ProgressEvidence): Promise<void>
  listEvidence(): Promise<ProgressEvidence[]>
  getLocked(): Promise<boolean>
  setLocked(l: boolean): Promise<void>
  getAbsent(): Promise<string[]>
  setAbsent(judgeId: string, absent: boolean): Promise<void>
  getManualOrder(): Promise<string[]>
  putManualOrder(ids: string[]): Promise<void>
  getLoginFailures(key: string): Promise<LoginFailures | undefined>
  putLoginFailures(key: string, f: LoginFailures): Promise<void>
  appendAudit(e: AuditEntry): Promise<void>
  listAudit(): Promise<AuditEntry[]>
  /** Every finale row, for the seed's backup file. */
  snapshot(): Promise<Row[]>
  /** Delete every finale row, then write these back (undo). With no rows it only deletes. */
  restore(rows: Row[]): Promise<void>
}

export type { EvidenceBody }

export function memoryKV(): KV {
  const m = new Map<string, Row>()
  const k = (pk: string, sk: string) => `${pk}\u0000${sk}`
  return {
    get: async (pk, sk) => structuredClone(m.get(k(pk, sk))?.value),
    put: async (pk, sk, value) => void m.set(k(pk, sk), { pk, sk, value: structuredClone(value) }),
    del: async (pk, sk) => void m.delete(k(pk, sk)),
    list: async (pk) => [...m.values()].filter((r) => r.pk === pk).sort((a, b) => a.sk.localeCompare(b.sk)).map((r) => structuredClone(r)),
  }
}

export function finStore(kv: KV): FinStore {
  const get = <T>(pk: string, sk: string) => kv.get(pk, sk) as Promise<T | undefined>
  const all = async <T>(pk: string) => (await kv.list(pk)).map((r) => r.value as T)
  return {
    getConfig: () => get(META, 'config'),
    putConfig: (c) => kv.put(META, 'config', c),
    getJudges: async () => (await get<FinJudge[]>(META, 'judges')) ?? [],
    putJudges: (j) => kv.put(META, 'judges', j),
    getAdminPinHash: () => get(META, 'admin'),
    putAdminPinHash: (h) => kv.put(META, 'admin', h),
    getSheet: (j, t) => get(SHEET, `${j}#${t}`),
    putSheet: (s) => kv.put(SHEET, `${s.judgeId}#${s.teamId}`, s),
    listSheets: () => all(SHEET),
    getEvidence: (j, t) => get(EVID, `${j}#${t}`),
    putEvidence: (e) => kv.put(EVID, `${e.judgeId}#${e.teamId}`, e),
    listEvidence: () => all(EVID),
    getLocked: async () => (await get<boolean>(META, 'locked')) ?? false,
    setLocked: (l) => kv.put(META, 'locked', l),
    getAbsent: async () => (await get<string[]>(META, 'absent')) ?? [],
    setAbsent: async (id, a) => {
      const cur = new Set((await get<string[]>(META, 'absent')) ?? [])
      if (a) cur.add(id)
      else cur.delete(id)
      await kv.put(META, 'absent', [...cur].sort())
    },
    getManualOrder: async () => (await get<string[]>(META, 'manual-order')) ?? [],
    putManualOrder: (ids) => kv.put(META, 'manual-order', ids),
    getLoginFailures: (key) => get(META, `wrong-pin#${key}`),
    putLoginFailures: (key, f) => kv.put(META, `wrong-pin#${key}`, f),
    appendAudit: (e) => kv.put(AUDIT, `${e.at}#${randomUUID()}`, e),
    listAudit: () => all(AUDIT),
    snapshot: async () => (await Promise.all(FIN_PARTITIONS.map((pk) => kv.list(pk)))).flat(),
    restore: async (rows) => {
      for (const pk of FIN_PARTITIONS) for (const r of await kv.list(pk)) await kv.del(pk, r.sk)
      for (const r of rows) {
        if (!FIN_PARTITIONS.includes(r.pk)) throw new Error(`Refusing to restore a row outside the finale partitions: ${r.pk}`)
        await kv.put(r.pk, r.sk, r.value)
      }
    },
  }
}

export const memoryFinStore = () => finStore(memoryKV())
