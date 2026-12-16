// Sets (or rotates) ONLY the read-only committee viewer PIN. Judge and operator PINs are not touched.
//
//   TABLE_NAME=<table> npm run seed:committee > ../../gf/committee-pin.txt && chmod 600 ../../gf/committee-pin.txt
//
// The PIN is printed once on stdout (send it to a mode-600 file, never the terminal); only a salted hash is stored.
// COMMITTEE_PIN=<4-8 digits> chooses the PIN; it must differ from every judge PIN and the operator PIN.

import { randomInt } from 'node:crypto'
import { hashPin, verifyPin } from '../src/auth'
import { dynamoStore } from '../src/dynamoStore'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')
const pin = process.env.COMMITTEE_PIN ?? String(randomInt(10_000_000, 100_000_000))
if (!/^\d{4,8}$/.test(pin)) throw new Error('COMMITTEE_PIN must be 4 to 8 digits')

const store = dynamoStore(table)
const admin = await store.getAdminPinHash()
const presenter = await store.getPresenterPinHash()
const taken = (await store.getJudges()).some((j) => verifyPin(pin, j.pinHash)) || (admin !== undefined && verifyPin(pin, admin)) || (presenter !== undefined && verifyPin(pin, presenter))
if (taken) throw new Error('That PIN is already used by a judge or the operator; run again')
await store.putCommitteePinHash(hashPin(pin))
console.log(`Committee (read-only viewer): ${pin}`)
