// Loads the committee's Round 1 cards (screenshot link + one neutral line per finalist) into the finale config. NOT run by the PR.
// Touches only the finale config row (FIN# partition). Round 1 and Grand Final rows are never read or written.
// A card with an empty image and line removes that team's card. Teams not in the file keep their card.
//
//   Rehearse (default, writes nothing):
//     TABLE_NAME=cendekiawan-judge CARDS=round1-cards.json npm run seed:finale-cards
//   Apply (first writes a backup of every FIN# row to BACKUP, default finale-cards-backup-<time>.json, mode 600):
//     APPLY=1 TABLE_NAME=... CARDS=round1-cards.json npm run seed:finale-cards
//   Undo: UNDO=<backup> CONFIRM=undo-finale TABLE_NAME=... npm run seed:finale  (the finale seed's undo)
//
// Format of CARDS: api/scripts/finale-round1-cards.example.json. Image = an https link to the screenshot; line <= 200 characters.

import { readFileSync, writeFileSync } from 'node:fs'
import { loadRound1Cards, type CardInput } from '../src/finale/cards'
import { dynamoFinStore } from '../src/finale/dynamoStore'
import { finStore, memoryKV } from '../src/finale/store'

const table = process.env.TABLE_NAME
if (!table) throw new Error('Set TABLE_NAME')
if (!process.env.CARDS) throw new Error('Set CARDS=<path to the cards json>')
const { cards } = JSON.parse(readFileSync(process.env.CARDS, 'utf8')) as { cards: CardInput[] }
const real = dynamoFinStore(table)
const current = await real.snapshot()
let target = real
if (process.env.APPLY === '1') {
  const backup = process.env.BACKUP ?? `finale-cards-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  writeFileSync(backup, JSON.stringify(current), { mode: 0o600 })
  console.log(`Backup of ${current.length} finale rows: ${backup}`)
} else {
  const mem = finStore(memoryKV())
  await mem.restore(current)
  target = mem
  console.log('REHEARSAL: nothing is written. Set APPLY=1 to write.')
}
const r = await loadRound1Cards(target, cards)
console.log(r.changed ? `Configuration written (version ${r.version}).` : `Configuration unchanged (version ${r.version}).`)
console.log(`Cards set: ${r.set.join(', ') || 'none'}. Cards removed: ${r.cleared.join(', ') || 'none'}.`)
