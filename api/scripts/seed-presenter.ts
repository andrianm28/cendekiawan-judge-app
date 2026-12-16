// Sets (or rotates) ONLY the read-only stage presenter PIN. Judge and operator PINs are not touched.
//
//   TABLE_NAME=<table> npm run seed:presenter > ../../gf/presenter-pin.txt && chmod 600 ../../gf/presenter-pin.txt
//
// The PIN is printed once on stdout (send it to a mode-600 file, never the terminal); only a salted hash is stored.
// PRESENTER_PIN=<4-8 digits> chooses the PIN; it must differ from every judge PIN and the operator PIN.

import { randomInt } from 'node:crypto'
import { hashPin, verifyPin } from '../src/auth'
import { dynamoStore } from '../src/dynamoStore'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')
const pin = process.env.PRESENTER_PIN ?? String(randomInt(10_000_000, 100_000_000))
if (!/^\d{4,8}$/.test(pin)) throw new Error('PRESENTER_PIN must be 4 to 8 digits')

const store = dynamoStore(table)
const admin = await store.getAdminPinHash()
const committee = await store.getCommitteePinHash()
const taken = (await store.getJudges()).some((j) => verifyPin(pin, j.pinHash)) || (admin !== undefined && verifyPin(pin, admin)) || (committee !== undefined && verifyPin(pin, committee))
if (taken) throw new Error('That PIN is already used by a judge, the operator or the committee viewer; run again')
await store.putPresenterPinHash(hashPin(pin))
console.log(`Presenter (stage laptop, read-only): ${pin}`)
