// Local API for trying the app without AWS: in-memory store, fixed demo PINs.
//
//   npm run dev            (API on http://127.0.0.1:8787; HOST=0.0.0.0 to expose it)
//   cd ../web && VITE_API_URL=http://127.0.0.1:8787 npm run dev
//
// Demo PINs: judges 111111, 222222, … in roster order (UM preset: 5 judges), operator 99999999.
// Round 1 (async judging) runs under /r1 with the demo roster (web/src/round1/demo.ts): 12 entries, 7 judges j1 … j7
// (PINs 111111 … 777777), assigned with the first stage's k, and the same operator PIN 99999999.

import { createServer } from 'node:http'
import { defaultConfig, presetConfig } from '../../web/src/event/presets'
import { withoutJudges } from '../../web/src/event/config'
import { hashPin } from '../src/auth'
import { makeHandler } from '../src/handler'
import { JudgingService } from '../src/service'
import { memoryStore } from '../src/store'
import { Round1Service } from '../src/round1/service'
import { memoryR1Store } from '../src/round1/store'
import { FinaleService } from '../src/finale/service'
import { memoryFinStore } from '../src/finale/store'
import { seedFinale } from '../src/finale/seed'
import { DEMO_ADMIN_PIN, DEMO_ENTRIES, DEMO_JUDGES, demoPin } from '../../web/src/round1/demo'

const secret = 'local-dev-secret-local-dev-secret!'
const store = memoryStore()
// The seed event is the UM preset (or EVENT_PRESET=<id>); the operator can load another one in Settings.
const preset = (process.env.EVENT_PRESET && presetConfig(process.env.EVENT_PRESET)) || defaultConfig()
if (process.env.EVENT_PRESET) await store.putConfig({ version: 1, updatedAt: new Date().toISOString(), config: withoutJudges(preset) })
await store.putJudges(preset.judges.map((j, i) => ({ id: j.id, name: j.name, title: j.title, category: j.category, pinHash: hashPin(String(i + 1).repeat(6)) })))
await store.putAdminPinHash(hashPin('99999999'))

// Round 1 starts from the default configuration; demo data comes from web/src/round1/demo.ts only.
const r1Store = memoryR1Store()
const r1 = new Round1Service(r1Store, secret)
const adminSession = { role: 'admin' as const, sub: 'admin', exp: Math.floor(Date.now() / 1000) + 86400 }
await r1Store.putAdminPinHash(hashPin(DEMO_ADMIN_PIN))
await r1.importRoster(adminSession, { entries: DEMO_ENTRIES, judges: DEMO_JUDGES })
// Fixed demo PINs instead of the random ones import returns.
await r1Store.putRoster(DEMO_ENTRIES, DEMO_JUDGES.map((j, i) => ({ ...j, pinHash: hashPin(demoPin(i)) })))
await r1.autoAssign(adminSession, (await r1.stages())[0].id, {})

// The Finale (/fin): demo finalists and judges with fixed PINs. General judges 111111 222222 333333, technical judges
// (Ariel Yip, Andrian) 444444 555555, the AI judge Kiro 666666, operator 99999999. In memory only; nothing here touches AWS.
const finStore = memoryFinStore()
const demoFinalists = Array.from({ length: 10 }, (_, i) => ({ id: `f${i + 1}`, teamName: `Team ${String.fromCharCode(65 + i)}`, appName: `App ${i + 1}`, university: `University ${i + 1}`, order: i + 1,
  ...(i === 0 ? { round1Card: { image: '', line: 'Demo Round 1 card: the main step was a mock-up and answers took about 20 seconds.' } } : {}) }))
await seedFinale(finStore, {
  finalists: demoFinalists,
  judges: [
    { id: 'g1', name: 'General Judge 1', group: 'general', pin: '111111' }, { id: 'g2', name: 'General Judge 2', group: 'general', pin: '222222' },
    { id: 'g3', name: 'General Judge 3', group: 'general', pin: '333333' },
    { id: 'ariel', name: 'Ariel Yip', title: 'AWS Trainer', affiliation: 'AWS', group: 'technical', pin: '444444' },
    { id: 'andrian', name: 'Andrian', title: 'Technical judge', affiliation: 'Elitery', group: 'technical', pin: '555555' },
    { id: 'kiro', name: 'Kiro', title: 'AI technical judge', affiliation: '', group: 'technical', pin: '666666', ai: true },
  ],
}, { adminPin: '99999999' })
const handle = makeHandler(new JudgingService(store, secret), secret, r1, new FinaleService(finStore, secret))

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
