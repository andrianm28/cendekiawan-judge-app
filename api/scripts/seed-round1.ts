// Creates the Round 1 operator PIN and, optionally, loads the roster into the DynamoDB table.
//
//   TABLE_NAME=cendekiawan-judge npm run seed:round1
//   TABLE_NAME=... ROSTER=roster.json npm run seed:round1     (roster.json = { entries, judges })
//
// ADMIN_PIN (4-8 digits) is used if set, otherwise an 8-digit PIN is generated. With ROSTER the
// roster is imported and each judge's random PIN (limits.pinLength digits from the configuration) is printed ONCE; only salted hashes are stored.
// Without ROSTER, import later from the operator screen (PUT /r1/admin/import).

import { readFileSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { hashPin } from '../src/auth'
import { Round1Service } from '../src/round1/service'
import { dynamoR1Store } from '../src/round1/store'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')
// Technical constant: the generated operator PIN has 8 digits (the longest the login accepts).
const adminPin = process.env.ADMIN_PIN ?? String(randomInt(10_000_000, 100_000_000))
if (!/^\d{4,8}$/.test(adminPin)) throw new Error('ADMIN_PIN must be 4 to 8 digits')

const store = dynamoR1Store(table)
await store.putAdminPinHash(hashPin(adminPin))
console.log(`Round 1 operator PIN: ${adminPin}`)

if (process.env.ROSTER) {
  const roster = JSON.parse(readFileSync(process.env.ROSTER, 'utf8')) as { entries: unknown; judges: unknown }
  const service = new Round1Service(store, 'seed-only-secret-not-used-for-tokens!!')
  const r = await service.importRoster({ role: 'admin', sub: 'admin', exp: 0 }, { ...roster, force: true })
  console.log(`Imported ${r.entries} entries. Judge PINs (shown once):`)
  for (const j of r.judges) console.log(`  ${j.id}  ${j.name}: ${j.pin}`)
}
