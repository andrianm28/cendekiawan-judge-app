// Loads the Grand Finale configuration, the 10 finalists, the judges (general + validators) and the operator PIN. NOT run by the PR.
// Touches only DynamoDB partitions that start with 'FIN#' (the finale). Round 1 and Grand Final rows are never read or written.
//
//   Rehearse (default, writes nothing; runs the seed on an in-memory copy of the finale rows):
//     TABLE_NAME=cendekiawan-judge SEED=finale-seed.json npm run seed:finale
//   Apply (first writes a backup of every FIN# row to BACKUP, default finale-backup-<time>.json, mode 600):
//     APPLY=1 TABLE_NAME=... SEED=finale-seed.json npm run seed:finale
//   Undo to the backup (deletes every FIN# row, then writes the backup back; an empty backup = remove the finale entirely):
//     UNDO=finale-backup-<time>.json CONFIRM=undo-finale TABLE_NAME=... npm run seed:finale
//
// Optional: FORCE=1 (allow changes once sheets exist), ADMIN_PIN=<4-8 digits>, ROTATE_ADMIN=1 (new operator PIN).
// New PINs are printed once; only salted hashes are stored. Running Apply twice with the same SEED changes nothing and prints no new PIN.
// Format of SEED: api/scripts/finale-seed.example.json.

import { readFileSync, writeFileSync } from 'node:fs'
import { dynamoFinStore } from '../src/finale/dynamoStore'
import { seedFinale, type SeedInput } from '../src/finale/seed'
import { finStore, memoryKV, type Row } from '../src/finale/store'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')
const real = dynamoFinStore(table)

if (process.env.UNDO) {
  if (process.env.CONFIRM !== 'undo-finale') throw new Error('Undo deletes every finale row. Set CONFIRM=undo-finale to continue.')
  const rows = JSON.parse(readFileSync(process.env.UNDO, 'utf8')) as Row[]
  const now = await real.snapshot()
  const safety = `finale-before-undo-${Date.now()}.json`
  writeFileSync(safety, JSON.stringify(now), { mode: 0o600 })
  await real.restore(rows)
  console.log(`Restored ${rows.length} finale rows from ${process.env.UNDO} (the rows replaced were saved to ${safety}).`)
} else {
  if (!process.env.SEED) throw new Error('Set SEED=<path to the seed json>')
  const input = JSON.parse(readFileSync(process.env.SEED, 'utf8')) as SeedInput
  const opts = { force: process.env.FORCE === '1', rotateAdmin: process.env.ROTATE_ADMIN === '1', adminPin: process.env.ADMIN_PIN }
  const apply = process.env.APPLY === '1'
  const current = await real.snapshot()
  let target = real
  if (apply) {
    const backup = process.env.BACKUP ?? `finale-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    writeFileSync(backup, JSON.stringify(current), { mode: 0o600 })
    console.log(`Backup of ${current.length} finale rows: ${backup}`)
  } else {
    const kv = memoryKV()
    const mem = finStore(kv)
    await mem.restore(current)
    target = mem
    console.log('REHEARSAL: nothing is written. Set APPLY=1 to write.')
  }
  const r = await seedFinale(target, input, opts)
  console.log(r.configChanged ? `Configuration written (version ${r.version}).` : `Configuration unchanged (version ${r.version}).`)
  if (r.kept.length) console.log(`Judges kept with their existing PIN: ${r.kept.join(', ')}`)
  if (r.notInInput.length) console.log(`Judges in the table but not in the seed (left as they are): ${r.notInInput.join(', ')}`)
  if (r.newPins.length) console.log(apply ? 'New judge PINs (shown once):' : 'New judge PINs (rehearsal: these are NOT stored):')
  for (const p of r.newPins) console.log(`  ${p.group.padEnd(9)} ${p.id}  ${p.name}: ${p.pin}`)
  if (r.adminPin) console.log(`${apply ? 'Operator PIN (shown once)' : 'Operator PIN (rehearsal: not stored)'}: ${r.adminPin}`)
}
