// Writes judge accounts and the operator PIN into the DynamoDB table.
//
//   TABLE_NAME=cendekiawan-judge npm run seed
//
// The committee viewer PIN (read-only) is made too; send stdout to a mode-600 file, never the terminal.
// PINs come from JUDGE_PINS ("g1=1234,g2=5678,...") and ADMIN_PIN; any that are
// missing are generated and printed once. Only salted hashes are stored.
// Re-running keeps judge names already changed by the operator.

import { randomInt } from 'node:crypto'
import { defaultConfig, presetConfig } from '../../web/src/event/presets'
import { withoutJudges } from '../../web/src/event/config'
import { hashPin } from '../src/auth'
import { dynamoStore } from '../src/dynamoStore'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')

// PRESET=<id> chooses the seed event (default um-oct-2026); the judges come from it. A preset without judges
// (grand-finale-dec-2026) seeds only the operator PIN: add judges in Settings.
const preset = (process.env.PRESET && presetConfig(process.env.PRESET)) || defaultConfig()
const JUDGES = preset.judges

const given = Object.fromEntries(
  (process.env.JUDGE_PINS ?? '').split(',').filter(Boolean).map((p) => p.split('=').map((s) => s.trim())),
)
const pin = (len: number) => String(randomInt(10 ** (len - 1), 10 ** len))
const pins: Record<string, string> = {}
for (const j of JUDGES) pins[j.id] = given[j.id] ?? pin(6)
const adminPin = process.env.ADMIN_PIN ?? pin(8)
// The read-only committee viewer: its own 8-digit PIN (COMMITTEE_PIN to choose one). Skipped with NO_COMMITTEE=1.
const committeePin = process.env.NO_COMMITTEE === '1' ? undefined : process.env.COMMITTEE_PIN ?? pin(8)
if (committeePin && !/^\d{4,8}$/.test(committeePin)) throw new Error('COMMITTEE_PIN must be 4 to 8 digits')
if (new Set(Object.values(pins)).size < JUDGES.length || Object.values(pins).includes(adminPin) || (committeePin && (Object.values(pins).includes(committeePin) || committeePin === adminPin))) {
  throw new Error('PINs must be unique; run again')
}

const store = dynamoStore(table)
const before = new Map((await store.getJudges()).map((j) => [j.id, j]))
const existing = new Map([...before].map(([id, j]) => [id, j.name]))
if (process.env.PRESET && !(await store.getConfig())) await store.putConfig({ version: 1, updatedAt: new Date().toISOString(), config: withoutJudges(preset) })
// A preset without judges leaves the stored roster alone (judges are added in Settings).
if (JUDGES.length) await store.putJudges(JUDGES.map((j) => ({ id: j.id, name: before.get(j.id)?.name ?? j.name, title: before.get(j.id)?.title ?? j.title, category: j.category, pinHash: hashPin(pins[j.id]) })))
await store.putAdminPinHash(hashPin(adminPin))
if (committeePin) await store.putCommitteePinHash(hashPin(committeePin))

console.log('PINs (hand these out; they are not stored in plain text):')
for (const j of JUDGES) console.log(`  ${j.id}  ${existing.get(j.id) ?? j.name}: ${pins[j.id]}`)
console.log(`  Operator: ${adminPin}`)
if (committeePin) console.log(`  Committee (read-only viewer): ${committeePin}`)
