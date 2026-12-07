// Local API for trying the app without AWS: in-memory store, fixed demo PINs.
//
//   npm run dev            (API on http://127.0.0.1:8787; HOST=0.0.0.0 to expose it)
//   cd ../web && VITE_API_URL=http://127.0.0.1:8787 npm run dev
//
// Demo PINs: Grand Final judges 111111 … 555555 (Group 1–5), operator 99999999.
// Round 1 (async judging) runs under /r1 with 12 demo entries, 7 judges from AWS and Elitery (PINs 111111 … 777777, one
// per judge r1 … r7, assigned k=5) and the same operator PIN 99999999.

import { createServer } from 'node:http'
import { JUDGES } from '../../web/src/judges'
import { hashPin } from '../src/auth'
import { makeHandler } from '../src/handler'
import { JudgingService } from '../src/service'
import { memoryStore } from '../src/store'
import { Round1Service } from '../src/round1/service'
import { memoryR1Store } from '../src/round1/store'
import type { Entry, Judge } from '../../web/src/round1/domain/types'
import { CATEGORIES, DEFAULT_K } from '../../web/src/round1/domain/defaults'

const secret = 'local-dev-secret-local-dev-secret!'
const store = memoryStore()
await store.putJudges(JUDGES.map((j) => ({ ...j, pinHash: hashPin(String(j.group).repeat(6)) })))
await store.putAdminPinHash(hashPin('99999999'))

const r1Store = memoryR1Store()
const r1 = new Round1Service(r1Store, secret)
const adminSession = { role: 'admin' as const, sub: 'admin', exp: Math.floor(Date.now() / 1000) + 86400 }
const UNIS = ['Universiti Malaya', 'Universiti Putra Malaysia', 'Universiti Kebangsaan Malaysia', 'Universiti Sains Malaysia']
const CATS = CATEGORIES.map((c) => c.id)
const demoEntries: Entry[] = Array.from({ length: 12 }, (_, i) => ({
  id: `e${String(i + 1).padStart(2, '0')}`, teamName: `Demo Team ${i + 1}`, appName: `Demo App ${i + 1}`,
  university: UNIS[i % UNIS.length], category: CATS[i % CATS.length],
  appUrl: 'https://example.com/app', deckUrl: 'https://example.com/deck.pdf', videoUrl: 'https://example.com/video',
}))
const demoJudges: Judge[] = ['Dr Aisha', 'Prof Budi', 'Ms Chen', 'Mr Dewi', 'Dr Evan', 'Ms Farah', 'Mr Gita'].map((name, i) => ({
  id: `r${i + 1}`, name, title: 'Demo judge', affiliation: i % 2 === 0 ? 'AWS' : 'Elitery',
}))
await r1Store.putAdminPinHash(hashPin('99999999'))
await r1.importRoster(adminSession, { entries: demoEntries, judges: demoJudges })
// Fixed demo PINs instead of the random ones import returns.
await r1Store.putRoster(demoEntries, demoJudges.map((j, i) => ({ ...j, pinHash: hashPin(String(i + 1).repeat(6)) })))
await r1.autoAssign(adminSession, { k: DEFAULT_K })
const handle = makeHandler(new JudgingService(store, secret), secret, r1)

const port = Number(process.env.PORT ?? 8787)
createServer(async (req, res) => {
  let body = ''
  for await (const chunk of req) body += chunk
  const r = (await handle({
    requestContext: { http: { method: req.method ?? 'GET' } } as never,
    rawPath: new URL(req.url ?? '/', 'http://x').pathname,
    headers: { authorization: req.headers.authorization ?? '' },
    body: body || undefined,
  })) as { statusCode: number; headers?: Record<string, string>; body?: string }
  res.writeHead(r.statusCode, {
    ...r.headers,
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'authorization,content-type',
  })
  res.end(r.body ?? '')
}).listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`API on http://${process.env.HOST ?? '127.0.0.1'}:${port}`))
