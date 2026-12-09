// Round 1 storage seam: in-memory for tests and local runs, DynamoDB (pk prefix 'R1#') in AWS.

import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { randomUUID } from 'node:crypto'
import type { AppFeedback, Assignments, Entry, Judge, StoredSheet } from '../../../web/src/round1/domain/types'
import type { StoredConfig } from '../../../web/src/round1/domain/config'
import type { AuditEntry, LoginFailures } from '../store'

export interface R1Judge extends Judge {
  pinHash: string
}

export interface R1Store {
  getEntries(): Promise<Entry[]>
  getJudges(): Promise<R1Judge[]>
  /** Replace the roster. */
  putRoster(entries: Entry[], judges: R1Judge[]): Promise<void>
  /** Operator-only screening notes by entry id. Kept apart from the entries so no judge-facing read can carry them. */
  getNotes(): Promise<Record<string, string>>
  putNotes(n: Record<string, string>): Promise<void>
  getAdminPinHash(): Promise<string | undefined>
  putAdminPinHash(hash: string): Promise<void>

  /** The stored configuration, or undefined when the operator never saved one (then the defaults apply). */
  getConfig(): Promise<StoredConfig | undefined>
  putConfig(c: StoredConfig): Promise<void>

  getAssignments(stageId: string): Promise<{ assignments: Assignments; k: number } | undefined>
  putAssignments(stageId: string, a: { assignments: Assignments; k: number }): Promise<void>

  getSheet(stageId: string, judgeId: string, entryId: string): Promise<StoredSheet | undefined>
  putSheet(s: StoredSheet): Promise<void>
  /** Sheets of every stage. */
  listSheets(): Promise<StoredSheet[]>

  /** The entry ids that opened this stage (its frozen shortlist); undefined while the stage is not open. */
  getOpened(stageId: string): Promise<string[] | undefined>
  putOpened(stageId: string, entryIds: string[]): Promise<void>
  /** The operator's pick among the entries tied across this stage's cut line. */
  getResolution(stageId: string): Promise<string[] | undefined>
  putResolution(stageId: string, entryIds: string[]): Promise<void>

  getAbsent(): Promise<string[]>
  setAbsent(judgeId: string, absent: boolean): Promise<void>
  getLocked(stageId: string): Promise<boolean>
  setLocked(stageId: string, locked: boolean): Promise<void>

  /** Wrong-PIN counter for one key: 'global' (all sources) or 'src#<hash of the client IP>'. */
  getLoginFailures(key: string): Promise<LoginFailures | undefined>
  putLoginFailures(key: string, f: LoginFailures): Promise<void>
  /** Every stored counter (global and per source), for the operator status board. */
  listLoginFailures(): Promise<{ key: string; count: number; since: number }[]>

  /** App feedback from judges. Not touched by resetEventData: it is not event data. Idempotent by id. */
  putFeedback(f: AppFeedback): Promise<void>
  listFeedback(): Promise<AppFeedback[]>

  appendAudit(e: AuditEntry): Promise<void>
  listAudit(): Promise<AuditEntry[]>

  getEpoch(): Promise<string | null>
  archive(epoch: string, snapshot: Record<string, unknown>): Promise<void>
  /** Delete sheets, assignments, stage state (lock, opened, tie picks), absent marks and audit; keep the roster, PINs and configuration. Sets a new epoch. */
  resetEventData(epoch: string): Promise<void>
}

export function memoryR1Store(): R1Store {
  let entries: Entry[] = []
  let judges: R1Judge[] = []
  let adminPin: string | undefined
  let notes: Record<string, string> = {}
  let config: StoredConfig | undefined
  const stageRows = new Map<string, unknown>()
  const sheets = new Map<string, StoredSheet>()
  const absent = new Set<string>()
  const failures = new Map<string, LoginFailures>()
  const audit: AuditEntry[] = []
  const feedback = new Map<string, AppFeedback>()
  const archives = new Map<string, Record<string, unknown>>()
  let epoch: string | null = null
  const clone = <T>(x: T): T => structuredClone(x)
  return {
    getEntries: async () => clone(entries),
    getJudges: async () => clone(judges),
    putRoster: async (e, j) => {
      entries = clone(e)
      judges = clone(j)
    },
    getNotes: async () => clone(notes),
    putNotes: async (n) => void (notes = clone(n)),
    getAdminPinHash: async () => adminPin,
    putAdminPinHash: async (h) => void (adminPin = h),
    getConfig: async () => clone(config),
    putConfig: async (c) => void (config = clone(c)),
    getAssignments: async (st) => clone(stageRows.get(`assignments#${st}`) as { assignments: Assignments; k: number } | undefined),
    putAssignments: async (st, a) => void stageRows.set(`assignments#${st}`, clone(a)),
    getSheet: async (st, j, e) => clone(sheets.get(`${st}#${j}#${e}`)),
    putSheet: async (s) => void sheets.set(`${s.stageId}#${s.judgeId}#${s.entryId}`, clone(s)),
    getOpened: async (st) => clone(stageRows.get(`opened#${st}`) as string[] | undefined),
    putOpened: async (st, ids) => void stageRows.set(`opened#${st}`, clone(ids)),
    getResolution: async (st) => clone(stageRows.get(`resolution#${st}`) as string[] | undefined),
    putResolution: async (st, ids) => void stageRows.set(`resolution#${st}`, clone(ids)),
    listSheets: async () => [...sheets.values()].map(clone),
    getAbsent: async () => [...absent].sort(),
    setAbsent: async (j, a) => void (a ? absent.add(j) : absent.delete(j)),
    getLocked: async (st) => (stageRows.get(`locked#${st}`) as boolean | undefined) ?? false,
    setLocked: async (st, l) => void stageRows.set(`locked#${st}`, l),
    getLoginFailures: async (k) => clone(failures.get(k)),
    putLoginFailures: async (k, f) => void failures.set(k, clone(f)),
    listLoginFailures: async () => [...failures].map(([key, f]) => ({ key, count: f.count, since: f.since })),
    putFeedback: async (f) => void feedback.set(f.id, clone(f)),
    listFeedback: async () => [...feedback.values()].map(clone),
    appendAudit: async (e) => void audit.push(clone(e)),
    listAudit: async () => audit.map(clone),
    getEpoch: async () => epoch,
    archive: async (e, s) => void archives.set(e, clone(s)),
    resetEventData: async (e) => {
      sheets.clear()
      absent.clear()
      stageRows.clear()
      audit.length = 0
      epoch = e
    },
  }
}

export function dynamoR1Store(table: string, client = DynamoDBDocumentClient.from(new DynamoDBClient({}))): R1Store {
  const get = async <T>(pk: string, sk: string) =>
    ((await client.send(new GetCommand({ TableName: table, Key: { pk, sk }, ConsistentRead: true }))).Item?.value as T | undefined)
  const put = (pk: string, sk: string, value: unknown) =>
    client.send(new PutCommand({ TableName: table, Item: { pk, sk, value } })).then(() => undefined)
  const del = (pk: string, sk: string) => client.send(new DeleteCommand({ TableName: table, Key: { pk, sk } })).then(() => undefined)
  const rows = async (pk: string) => {
    const out: { sk: string; value: unknown }[] = []
    let start: Record<string, unknown> | undefined
    do {
      const r = await client.send(new QueryCommand({
        TableName: table, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': pk },
        ExclusiveStartKey: start, ConsistentRead: true,
      }))
      out.push(...(r.Items ?? []).map((i) => ({ sk: i.sk as string, value: i.value })))
      start = r.LastEvaluatedKey
    } while (start)
    return out
  }
  const query = async <T>(pk: string) => (await rows(pk)).map((r) => r.value as T)
  const META = 'R1#META'
  const STAGE = 'R1#STAGE'
  return {
    getEntries: async () => (await get<Entry[]>(META, 'entries')) ?? [],
    getJudges: async () => (await get<R1Judge[]>(META, 'judges')) ?? [],
    putRoster: async (e, j) => {
      await put(META, 'entries', e)
      await put(META, 'judges', j)
    },
    getNotes: async () => (await get<Record<string, string>>(META, 'notes')) ?? {},
    putNotes: (n) => put(META, 'notes', n),
    getAdminPinHash: () => get<string>(META, 'admin'),
    putAdminPinHash: (h) => put(META, 'admin', h),
    getConfig: () => get<StoredConfig>(META, 'config'),
    putConfig: (c) => put(META, 'config', c),
    getAssignments: (st) => get(STAGE, `assignments#${st}`),
    putAssignments: (st, a) => put(STAGE, `assignments#${st}`, a),
    getSheet: (st, j, e) => get<StoredSheet>('R1#SHEET', `${st}#${j}#${e}`),
    putSheet: (s) => put('R1#SHEET', `${s.stageId}#${s.judgeId}#${s.entryId}`, s),
    getOpened: (st) => get<string[]>(STAGE, `opened#${st}`),
    putOpened: (st, ids) => put(STAGE, `opened#${st}`, ids),
    getResolution: (st) => get<string[]>(STAGE, `resolution#${st}`),
    putResolution: (st, ids) => put(STAGE, `resolution#${st}`, ids),
    listSheets: () => query<StoredSheet>('R1#SHEET'),
    getAbsent: async () => (await get<string[]>(META, 'absent')) ?? [],
    setAbsent: async (j, a) => {
      const cur = new Set((await get<string[]>(META, 'absent')) ?? [])
      if (a) cur.add(j)
      else cur.delete(j)
      await put(META, 'absent', [...cur].sort())
    },
    getLocked: async (st) => (await get<boolean>(STAGE, `locked#${st}`)) ?? false,
    setLocked: (st, l) => put(STAGE, `locked#${st}`, l),
    getLoginFailures: (k) => get<LoginFailures>(META, k === 'global' ? 'wrong-pin-count' : `wrong-pin#${k}`),
    putLoginFailures: (k, f) => put(META, k === 'global' ? 'wrong-pin-count' : `wrong-pin#${k}`, f),
    listLoginFailures: async () => (await rows(META))
      .filter((r) => r.sk === 'wrong-pin-count' || r.sk.startsWith('wrong-pin#'))
      .map((r) => ({ key: r.sk === 'wrong-pin-count' ? 'global' : r.sk.slice('wrong-pin#'.length), ...(r.value as LoginFailures) })),
    putFeedback: (f) => put('R1#FEEDBACK', f.id, f),
    listFeedback: () => query<AppFeedback>('R1#FEEDBACK'),
    appendAudit: (e) => put('R1#AUDIT', `${e.at}#${randomUUID()}`, e),
    listAudit: () => query<AuditEntry>('R1#AUDIT'),
    getEpoch: async () => (await get<string>(META, 'epoch')) ?? null,
    archive: (epoch, snapshot) => put('R1#ARCHIVE', epoch, JSON.stringify(snapshot)),
    resetEventData: async (epoch) => {
      // New epoch first, so an upload racing the deletes is stamped with the old epoch and ignored.
      await put(META, 'epoch', epoch)
      for (const pk of ['R1#SHEET', 'R1#AUDIT', STAGE]) for (const r of await rows(pk)) await del(pk, r.sk)
      await del(META, 'absent')
    },
  }
}
