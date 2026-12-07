// Scores live on the tablet first (IndexedDB) so a dropped Wi-Fi never loses a tap.
// The sync (src/sync) pushes records with synced === false and adopts newer server copies.

import { openDB, type IDBPDatabase } from 'idb'
import { EMPTY_DELIBERATION, type Deliberation } from '../domain/deliberation'
import type { PartialSheet } from '../event/rubric'
import type { TieBreaks } from '../domain/ties'

export type ScoreStatus = 'draft' | 'submitted'

export interface ScoreRecord {
  teamId: string
  judgeId: string
  sheet: PartialSheet
  note: string
  status: ScoreStatus
  version: number
  updatedAt: string
  synced: boolean
}

const DB_NAME = 'cendekiawan-judge'

const STORE = 'scores'
const META = 'meta'

export class ScoreStore {
  private db: IDBPDatabase

  private constructor(db: IDBPDatabase) {
    this.db = db
  }

  static async open(name = DB_NAME): Promise<ScoreStore> {
    const db = await openDB(name, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const s = db.createObjectStore(STORE, { keyPath: ['judgeId', 'teamId'] })
          s.createIndex('judgeId', 'judgeId')
        }
        if (oldVersion < 2) db.createObjectStore(META)
      },
    })
    return new ScoreStore(db)
  }

  get(judgeId: string, teamId: string): Promise<ScoreRecord | undefined> {
    return this.db.get(STORE, [judgeId, teamId])
  }

  listForJudge(judgeId: string): Promise<ScoreRecord[]> {
    return this.db.getAllFromIndex(STORE, 'judgeId', judgeId)
  }

  listAll(): Promise<ScoreRecord[]> {
    return this.db.getAll(STORE)
  }

  /** Save a change; bumps the version and marks it for sync. */
  async save(
    judgeId: string,
    teamId: string,
    change: Partial<Pick<ScoreRecord, 'sheet' | 'note' | 'status'>>,
    now: Date = new Date(),
  ): Promise<ScoreRecord> {
    const tx = this.db.transaction(STORE, 'readwrite')
    const prev: ScoreRecord | undefined = await tx.store.get([judgeId, teamId])
    const next: ScoreRecord = {
      teamId,
      judgeId,
      // Keys in a stable (sorted) order whatever the tap order, so every copy of a sheet is byte-equal; for the
      // UM rubric this is the old CRITERIA order. Keys outside the rubric are dropped on upload (sync.ts).
      sheet: Object.fromEntries(Object.entries({ ...prev?.sheet, ...change.sheet }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
      note: change.note ?? prev?.note ?? '',
      status: change.status ?? prev?.status ?? 'draft',
      version: (prev?.version ?? 0) + 1,
      updatedAt: now.toISOString(),
      synced: false,
    }
    await tx.store.put(next)
    await tx.done
    return next
  }

  /** Mark a record uploaded, unless the judge changed it again while the upload was in flight. */
  async markSynced(judgeId: string, teamId: string, version: number): Promise<void> {
    const tx = this.db.transaction(STORE, 'readwrite')
    const r: ScoreRecord | undefined = await tx.store.get([judgeId, teamId])
    if (r && r.version === version) await tx.store.put({ ...r, synced: true })
    await tx.done
  }

  /**
   * Take the server's copy when it is newer than ours (an operator correction, or the
   * judge's sheet from another tablet). `force` takes it regardless, for closed groups.
   */
  async adopt(server: Omit<ScoreRecord, 'synced'>, force = false): Promise<boolean> {
    const tx = this.db.transaction(STORE, 'readwrite')
    const local: ScoreRecord | undefined = await tx.store.get([server.judgeId, server.teamId])
    const take = force ? !local || local.version !== server.version || !local.synced : !local || server.version > local.version
    if (take) await tx.store.put({ ...server, synced: true })
    await tx.done
    return take
  }

  async getDeliberation(): Promise<Deliberation> {
    return (await this.db.get(META, 'deliberation')) ?? EMPTY_DELIBERATION
  }

  async saveDeliberation(d: Deliberation): Promise<void> {
    await this.db.put(META, d, 'deliberation')
  }

  /** The server's event-data id this tablet's records belong to (null before any reset). */
  async getEpoch(): Promise<string | null> {
    return (await this.db.get(META, 'epoch')) ?? null
  }

  /** The operator reset the event data: drop every local record and start over under the new epoch. */
  async resetTo(epoch: string | null): Promise<void> {
    const tx = this.db.transaction([STORE, META], 'readwrite')
    await tx.objectStore(STORE).clear()
    await tx.objectStore(META).clear()
    await tx.objectStore(META).put(epoch, 'epoch')
    await tx.done
  }

  async getTieBreaks(): Promise<TieBreaks> {
    return (await this.db.get(META, 'tiebreaks')) ?? {}
  }

  async saveTieBreaks(t: TieBreaks): Promise<void> {
    await this.db.put(META, t, 'tiebreaks')
  }

  close(): void {
    this.db.close()
  }
}
