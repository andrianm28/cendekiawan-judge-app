// Judge-facing team order. The import order is the screening rank, so judges must never get it.
// shuffle: a fixed order per judge (a hash of judge id + entry id, so it does not change between visits,
// devices or when entries are added). alpha: A to Z by team name. Operator views keep the stored order.

/** FNV-1a, 32 bit. Not a secret; only a stable mix. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return h >>> 0
}

export function orderForJudge<T extends { id: string; teamName: string }>(entries: T[], judgeId: string, mode: 'shuffle' | 'alpha' | undefined): T[] {
  const cmpId = (a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  if (mode === 'alpha') return [...entries].sort((a, b) => a.teamName.localeCompare(b.teamName, 'en', { sensitivity: 'base' }) || cmpId(a, b))
  const key = new Map(entries.map((e) => [e.id, hash(`${judgeId}|${e.id}`)]))
  return [...entries].sort((a, b) => key.get(a.id)! - key.get(b.id)! || cmpId(a, b))
}
