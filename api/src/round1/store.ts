// Round 1 storage seam: in-memory for tests and local runs, DynamoDB (pk prefix 'R1#') in AWS.

import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { randomUUID } from 'node:crypto'
import type { Assignments, Entry, Judge, StoredSheet } from '../../../web/src/round1/domain/types'
import type { AuditEntry, LoginFailures } from '../store'

export interface R1Judge extends Judge {
  pinHash: string
}

export interface R1Store {
  getEntries(): Promise<Entry[]>
  getJudges(): Promise<R1Judge[]>
  /** Replace the roster. */
  putRoster(entries: Entry[], judges: R1Judge[]): Promise<void>
  getAdminPinHash(): Promise<string | undefined>
  putAdminPinHash(hash: string): Promise<void>

  getAssignments(): Promise<{ assignments: Assignments; k: number } | undefined>
  putAssignments(a: { assignments: Assignments; k: number }): Promise<void>

  getSheet(judgeId: string, entryId: string): Promise<StoredSheet | undefined>
  putSheet(s: StoredSheet): Promise<void>
  listSheets(): Promise<StoredSheet[]>

  getAbsent(): Promise<string[]>
  setAbsent(judgeId: string, absent: boolean): Promise<void>
  getLocked(): Promise<boolean>
  setLocked(locked: boolean): Promise<void>

  getLoginFailures(): Promise<LoginFailures | undefined>
  putLoginFailures(f: LoginFailures): Promise<void>

  appendAudit(e: AuditEntry): Promise<void>
  listAudit(): Promise<AuditEntry[]>

  getEpoch(): Promise<string | null>
  archive(epoch: string, snapshot: Record<string, unknown>): Promise<void>
  /** Delete sheets, assignments, absent marks, lock and audit; keep the roster and PINs. Sets a new epoch. */
  resetEventData(epoch: string): Promise<void>
}

export function memoryR1Store(): R1Store {
  let entries: Entry[] = []
  let judges: R1Judge[] = []
  let adminPin: string | undefined
  let asg: { assignments: Assignments; k: number } | undefined
  const sheets = new Map<string, StoredSheet>()
  const absent = new Set<string>()
  let locked = false
  let failures: LoginFailures | undefined
  const audit: AuditEntry[] = []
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
    getAdminPinHash: async () => adminPin,
    putAdminPinHash: async (h) => void (adminPin = h),
    getAssignments: async () => clone(asg),
    putAssignments: async (a) => void (asg = clone(a)),
    getSheet: async (j, e) => clone(sheets.get(`${j}#${e}`)),
    putSheet: async (s) => void sheets.set(`${s.judgeId}#${s.entryId}`, clone(s)),
    listSheets: async () => [...sheets.values()].map(clone),
    getAbsent: async () => [...absent].sort(),
    setAbsent: async (j, a) => void (a ? absent.add(j) : absent.delete(j)),
    getLocked: async () => locked,
    setLocked: async (l) => void (locked = l),
    getLoginFailures: async () => clone(failures),
    putLoginFailures: async (f) => void (failures = clone(f)),
    appendAudit: async (e) => void audit.push(clone(e)),
    listAudit: async () => audit.map(clone),
    getEpoch: async () => epoch,
    archive: async (e, s) => void archives.set(e, clone(s)),
    resetEventData: async (e) => {
      sheets.clear()
      absent.clear()
      asg = undefined
      locked = false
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
  return {
    getEntries: async () => (await get<Entry[]>(META, 'entries')) ?? [],
    getJudges: async () => (await get<R1Judge[]>(META, 'judges')) ?? [],
    putRoster: async (e, j) => {
      await put(META, 'entries', e)
      await put(META, 'judges', j)
    },
    getAdminPinHash: () => get<string>(META, 'admin'),
    putAdminPinHash: (h) => put(META, 'admin', h),
    getAssignments: () => get(META, 'assignments'),
    putAssignments: (a) => put(META, 'assignments', a),
    getSheet: (j, e) => get<StoredSheet>('R1#SHEET', `${j}#${e}`),
    putSheet: (s) => put('R1#SHEET', `${s.judgeId}#${s.entryId}`, s),
    listSheets: () => query<StoredSheet>('R1#SHEET'),
    getAbsent: async () => (await get<string[]>(META, 'absent')) ?? [],
    setAbsent: async (j, a) => {
      const cur = new Set((await get<string[]>(META, 'absent')) ?? [])
      if (a) cur.add(j)
      else cur.delete(j)
      await put(META, 'absent', [...cur].sort())
    },
    getLocked: async () => (await get<boolean>(META, 'locked')) ?? false,
    setLocked: (l) => put(META, 'locked', l),
    getLoginFailures: () => get<LoginFailures>(META, 'wrong-pin-count'),
    putLoginFailures: (f) => put(META, 'wrong-pin-count', f),
    appendAudit: (e) => put('R1#AUDIT', `${e.at}#${randomUUID()}`, e),
    listAudit: () => query<AuditEntry>('R1#AUDIT'),
    getEpoch: async () => (await get<string>(META, 'epoch')) ?? null,
    archive: (epoch, snapshot) => put('R1#ARCHIVE', epoch, JSON.stringify(snapshot)),
    resetEventData: async (epoch) => {
      // New epoch first, so an upload racing the deletes is stamped with the old epoch and ignored.
      await put(META, 'epoch', epoch)
      for (const pk of ['R1#SHEET', 'R1#AUDIT']) for (const r of await rows(pk)) await del(pk, r.sk)
      await del(META, 'assignments')
      await del(META, 'absent')
      await del(META, 'locked')
    },
  }
}
