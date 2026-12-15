// Loads the committee's "Round 1" cards (one screenshot link + one neutral line per finalist) into the stored finale config.
// Pure apart from the FinStore, so it is tested on the memory store. scripts/seed-finale-cards.ts runs it against DynamoDB.
// Cards do not change scoring, so they load without force even once sheets exist. Idempotent: same input, no write.
import { validateFinaleConfig } from '../../../web/src/finale/domain/config'
import type { FinStore } from './store'

export interface CardInput { teamId: string; image?: string; line?: string }
export interface CardsResult { changed: boolean; version: number; set: string[]; cleared: string[] }

export async function loadRound1Cards(store: FinStore, cards: CardInput[], now: () => Date = () => new Date()): Promise<CardsResult> {
  const cur = await store.getConfig()
  if (!cur) throw new Error('No finale configuration yet: run seed:finale first')
  const ids = new Set(cur.config.finalists.map((f) => f.id))
  const seen = new Set<string>()
  for (const c of cards) {
    if (!ids.has(c.teamId)) throw new Error(`Unknown finalist ${c.teamId}`)
    if (seen.has(c.teamId)) throw new Error(`Two cards for ${c.teamId}`)
    seen.add(c.teamId)
  }
  const byId = new Map(cards.map((c) => [c.teamId, { image: c.image ?? '', line: c.line ?? '' }]))
  const finalists = cur.config.finalists.map((f) => {
    if (!byId.has(f.id)) return f
    const { round1Card: _old, ...rest } = f // eslint-disable-line @typescript-eslint/no-unused-vars
    return { ...rest, round1Card: byId.get(f.id) }
  })
  const { config, errors } = validateFinaleConfig({ ...cur.config, finalists })
  if (!config) throw new Error(`Bad Round 1 cards:\n- ${errors.join('\n- ')}`)
  const set = config.finalists.filter((f) => byId.has(f.id) && f.round1Card).map((f) => f.id)
  const cleared = config.finalists.filter((f) => byId.has(f.id) && !f.round1Card).map((f) => f.id)
  if (JSON.stringify(config) === JSON.stringify(cur.config)) return { changed: false, version: cur.version, set, cleared }
  const version = cur.version + 1
  await store.putConfig({ version, updatedAt: now().toISOString(), config })
  return { changed: true, version, set, cleared }
}
