// Idempotent finale seed: loads the finale configuration, the finalists, the judges (general and technical) and the operator PIN.
// Pure apart from the FinStore, so it is tested on the memory store. The script scripts/seed-finale.ts runs it against DynamoDB.
//
// Idempotent means: running it twice with the same input changes nothing and issues no new PIN.
//  - the configuration is written only when it differs from the stored one (version + 1); refused once sheets exist unless force;
//  - a judge that already exists keeps its PIN (name, title, affiliation and group may be updated, a group change needs force once sheets exist);
//  - only new judges get a random PIN, returned once; only salted hashes are stored;
//  - the operator PIN is set only when none exists (or when `rotateAdmin` is true).
import { randomInt } from 'node:crypto'
import { defaultFinaleConfig, validateFinaleConfig } from '../../../web/src/finale/domain/config'
import type { FinaleConfig, JudgeGroup } from '../../../web/src/finale/domain/types'
import { hashPin, verifyPin } from '../auth'
import type { FinJudge, FinStore } from './store'

export interface SeedJudge { id: string; name: string; title?: string; affiliation?: string; group: JudgeGroup; pin?: string; /** An AI judge: technical group, marked in the operator views. */ ai?: boolean }
export interface SeedInput {
  /** Overrides on top of the default configuration (criteria, weights, groups, combine, progress, tieBreak, deadline ...). */
  config?: Partial<FinaleConfig>
  /** The 10 finalists in presentation order. */
  finalists: FinaleConfig['finalists']
  judges: SeedJudge[]
}
export interface SeedResult { configChanged: boolean; version: number; newPins: { id: string; name: string; group: JudgeGroup; pin: string }[]; adminPin?: string; kept: string[]; notInInput: string[] }

const pin = (n = 6) => String(randomInt(10 ** (n - 1), 10 ** n))

export async function seedFinale(
  store: FinStore, input: SeedInput, opts: { force?: boolean; rotateAdmin?: boolean; adminPin?: string; now?: () => Date } = {},
): Promise<SeedResult> {
  const now = opts.now ?? (() => new Date())
  const { config, errors } = validateFinaleConfig({ ...defaultFinaleConfig(), ...input.config, finalists: input.finalists })
  if (!config) throw new Error(`Bad finale configuration:\n- ${errors.join('\n- ')}`)
  if (!input.judges.length) throw new Error('At least one judge is needed')
  const ids = new Set<string>()
  for (const j of input.judges) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(j.id) || ids.has(j.id)) throw new Error(`Bad or duplicate judge id: ${j.id}`)
    ids.add(j.id)
    if (j.group !== 'general' && j.group !== 'technical') throw new Error(`Judge ${j.id}: group must be general or technical`)
    if (j.ai && j.group !== 'technical') throw new Error(`Judge ${j.id}: an AI judge must be in the technical group`)
    if (j.pin !== undefined && !/^\d{4,8}$/.test(j.pin)) throw new Error(`Judge ${j.id}: pin must be 4 to 8 digits`)
  }
  const sheets = (await store.listSheets()).length
  const cur = await store.getConfig()
  const guard = (what: string) => { if (sheets > 0 && !opts.force) throw new Error(`${sheets} sheets exist; changing ${what} needs force`) }

  let configChanged = false
  let version = cur?.version ?? 0
  if (!cur || JSON.stringify(cur.config) !== JSON.stringify(config)) {
    if (cur) guard('the configuration')
    version = (cur?.version ?? 0) + 1
    await store.putConfig({ version, updatedAt: now().toISOString(), config })
    configChanged = true
  }

  const existing = await store.getJudges()
  const next: FinJudge[] = [...existing]
  const newPins: SeedResult['newPins'] = []
  const kept: string[] = []
  for (const j of input.judges) {
    const i = next.findIndex((x) => x.id === j.id)
    const base = { id: j.id, name: j.name, title: j.title ?? '', affiliation: j.affiliation ?? '', group: j.group, ...(j.ai ? { ai: true } : {}) }
    if (i >= 0) {
      if (next[i].group !== j.group) guard(`the group of ${j.id}`)
      next[i] = { ...next[i], ...base }
      kept.push(j.id)
    } else {
      let p = j.pin ?? pin()
      const taken = (x: string) => next.some((n) => verifyPin(x, n.pinHash))
      if (taken(p)) { if (j.pin) throw new Error(`Judge ${j.id}: that PIN is already used`); do p = pin(); while (taken(p)) }
      next.push({ ...base, pinHash: hashPin(p) })
      newPins.push({ id: j.id, name: j.name, group: j.group, pin: p })
    }
  }
  // Two judges must never share a PIN: login would pick the first match.
  const pins = new Set(newPins.map((p) => p.pin))
  if (pins.size !== newPins.length) throw new Error('Two new judges got the same PIN; run again')
  if (JSON.stringify(next) !== JSON.stringify(existing)) await store.putJudges(next)

  let adminPin: string | undefined
  if (opts.rotateAdmin || !(await store.getAdminPinHash())) {
    adminPin = opts.adminPin ?? pin(8)
    if (!/^\d{4,8}$/.test(adminPin)) throw new Error('The operator PIN must be 4 to 8 digits')
    await store.putAdminPinHash(hashPin(adminPin))
  }
  return { configChanged, version, newPins, adminPin, kept, notInInput: existing.filter((x) => !ids.has(x.id)).map((x) => x.id) }
}
