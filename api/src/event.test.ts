import { describe, expect, it } from 'vitest'
import { hashPin } from './auth'
import { makeHandler } from './handler'
import { JudgingService } from './service'
import { memoryStore } from './store'
import { applyFinalists, importFinalists } from '../../web/src/event/finalists'
import { round1Top10Csv } from '../../web/src/event/round1Top10'
import type { ConfigJudge, EventConfig } from '../../web/src/event/types'

const SECRET = 'test-secret-test-secret-test-secret'

async function setup() {
  const store = memoryStore()
  await store.putAdminPinHash(hashPin('99999999'))
  let t = Date.parse('2026-12-16T02:00:00Z')
  const service = new JudgingService(store, SECRET, () => new Date((t += 1000)))
  const handler = makeHandler(service, SECRET)
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const r = (await handler({
      requestContext: { http: { method } } as never, rawPath: path,
      headers: token ? { authorization: `Bearer ${token}` } : {}, body: body === undefined ? undefined : JSON.stringify(body),
    })) as { statusCode: number; body: string }
    return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null }
  }
  const admin = (await call('POST', '/login', { pin: '99999999' })).body.token as string
  return { store, call, admin }
}

const judges = (n: number): ConfigJudge[] => Array.from({ length: n }, (_, i) => ({ id: `j${i + 1}`, name: `Judge ${i + 1}`, title: 'Panel', category: '', absent: false }))

/** Load the Grand Finale preset, import the Round 1 Top 10 CSV and add 7 judges, as the operator does in Settings. */
async function grandFinale(ctx: Awaited<ReturnType<typeof setup>>) {
  const { call, admin } = ctx
  const loaded = await call('POST', '/admin/preset', { id: 'grand-finale-dec-2026' }, admin)
  expect(loaded.status).toBe(200)
  const cfg = loaded.body.config as EventConfig
  const imported = importFinalists(round1Top10Csv(), cfg, { top: 10 })
  expect(imported.problems).toEqual([])
  const next = { ...applyFinalists(cfg, imported), judges: judges(7) }
  const saved = await call('PUT', '/admin/config', { config: next }, admin)
  expect(saved.status).toBe(200)
  return { cfg: saved.body.config as EventConfig, pins: Object.fromEntries(saved.body.issuedPins.map((p: { id: string; pin: string }) => [p.id, p.pin])) as Record<string, string> }
}

describe('event configuration over the API', () => {
  it('serves the seed preset until the operator saves another; the roster needs the operator', async () => {
    const { call, admin } = await setup()
    const pub = await call('GET', '/config')
    expect(pub.status).toBe(200)
    expect(pub.body.version).toBe(0)
    expect(pub.body.config.teams).toHaveLength(20)
    expect(pub.body.config.judges).toBeUndefined()
    expect((await call('GET', '/admin/config')).status).toBe(401)
    expect((await call('GET', '/admin/config', undefined, admin)).body.config.judges).toEqual([])
  })

  it('loads the Grand Finale preset, imports the Round 1 Top 10 and issues PINs to 7 new judges', async () => {
    const ctx = await setup()
    const { cfg, pins } = await grandFinale(ctx)
    expect(cfg.teams).toHaveLength(10)
    expect(cfg.teams[0].teamName).not.toBe('Finalist 1')
    expect(cfg.awards.mode).toBe('overall-top-n')
    expect(Object.keys(pins)).toHaveLength(7)
    const pub = await ctx.call('GET', '/config')
    expect(pub.body.version).toBe(2)
    const j = await ctx.call('POST', '/login', { pin: pins.j3 })
    expect(j.body.judge).toEqual({ id: 'j3', group: 0, category: '', name: 'Judge 3', title: 'Panel' })
  })

  it('rejects an invalid configuration with every error and its path', async () => {
    const { call, admin } = await setup()
    const bad = (await call('GET', '/admin/config', undefined, admin)).body.config
    bad.teams[0].category = 'nope'
    bad.pitch.seconds = 1
    const r = await call('PUT', '/admin/config', { config: bad }, admin)
    expect(r.status).toBe(400)
    expect(r.body.current.map((e: { path: string }) => e.path).sort()).toEqual(['pitch.seconds', 'pitch.warnSeconds', 'teams[0].category'])
  })

  it('runs a 10-team, 7-judge Grand Finale end to end with overall Top 3, a manual award and config-driven texts', async () => {
    const ctx = await setup()
    const { call, admin } = ctx
    const { cfg, pins } = await grandFinale(ctx)
    const tokens = await Promise.all(Object.values(pins).map(async (pin) => (await call('POST', '/login', { pin })).body.token as string))
    const level = (i: number) => (i >= 7 ? 4 : i >= 4 ? 3 : 2)
    for (const [i, t] of cfg.teams.entries()) {
      const sheet = Object.fromEntries(cfg.rubric.criteria.map((c) => [c.key, level(i) + (i === 9 ? 0 : 0)]))
      for (const tok of tokens) expect((await call('PUT', `/scores/${t.id}`, { sheet, note: '', status: 'submitted', version: 1 }, tok)).status).toBe(200)
    }
    // Teams 8-10 score 4: an exact three-way tie for the top 3 places, with nothing tied across the cut line.
    const state = (await call('GET', '/state', undefined, admin)).body
    expect(state.judges).toHaveLength(7)
    expect(state.ties).toEqual([])
    const ranks = cfg.teams.slice(7).map((t) => t.id)
    const lockBody = { order: ranks, log: [], lockedAt: '2026-12-18T10:00:00Z' }
    const locked = await call('PUT', '/admin/deliberation', lockBody, admin)
    expect(locked.status).toBe(200)
    const manual = await call('PUT', '/admin/awards/peoples-choice', { teamId: cfg.teams[2].id, text: '' }, admin)
    expect(manual.status).toBe(200)
    const after = (await call('GET', '/state', undefined, admin)).body
    expect(after.deliberation.lockedAt).toBeTruthy()
    expect(after.deliberation.manual['peoples-choice'].teamId).toBe(cfg.teams[2].id)
    expect((await call('PUT', '/admin/awards/ghost', { teamId: '' }, admin)).status).toBe(404)
    // The reset phrase after a lock comes from the configuration.
    cfg.texts.resetLockedPhrase = 'WIPE THE FINALE'
    expect((await call('PUT', '/admin/config', { config: { ...cfg, judges: judges(7) } }, admin)).status).toBe(200)
    expect((await call('POST', '/admin/reset', { confirm: 'RESET LOCKED RESULT' }, admin)).status).toBe(400)
    expect((await call('POST', '/admin/reset', { confirm: 'WIPE THE FINALE' }, admin)).status).toBe(200)
  })

  it('asks the operator to break a tie across the cut line, never a judge', async () => {
    const ctx = await setup()
    const { call, admin } = ctx
    const { cfg, pins } = await grandFinale(ctx)
    const tokens = await Promise.all(Object.values(pins).map(async (pin) => (await call('POST', '/login', { pin })).body.token as string))
    for (const [i, t] of cfg.teams.entries()) {
      const sheet = Object.fromEntries(cfg.rubric.criteria.map((c) => [c.key, i < 4 ? 4 : 2]))
      for (const tok of tokens) await call('PUT', `/scores/${t.id}`, { sheet, note: '', status: 'submitted', version: 1 }, tok)
    }
    const st = (await call('GET', '/state', undefined, admin)).body
    expect(st.ties.map((x: { category: string }) => x.category)).toEqual(['_overall'])
    expect((await call('GET', '/state', undefined, tokens[0])).body.ties).toEqual([])
    expect((await call('PUT', '/ties/_overall', { teamId: cfg.teams[3].id }, tokens[0])).status).toBe(403)
    const lock = { order: cfg.teams.slice(0, 3).map((t) => t.id), log: [], lockedAt: 'x' }
    expect((await call('PUT', '/admin/deliberation', lock, admin)).body.code).toBe('tie_open')
    expect((await call('PUT', '/ties/_overall', { teamId: cfg.teams[3].id }, admin)).status).toBe(200)
    const rank = (await call('GET', '/state', undefined, admin)).body.tieBreaks._overall
    expect(rank.teamId).toBe(cfg.teams[3].id)
  })

  it('refuses rubric and team-structure changes once scores exist, unless forced; wording is free', async () => {
    const ctx = await setup()
    const { call, admin } = ctx
    const { cfg, pins } = await grandFinale(ctx)
    const tok = (await call('POST', '/login', { pin: pins.j1 })).body.token
    const sheet = Object.fromEntries(cfg.rubric.criteria.map((c) => [c.key, 3]))
    await call('PUT', `/scores/${cfg.teams[0].id}`, { sheet, note: '', status: 'submitted', version: 1 }, tok)
    const put = (c: unknown, force?: boolean) => call('PUT', '/admin/config', { config: c, force }, admin)
    const base = { ...cfg, judges: judges(7) }

    const wording = structuredClone(base)
    wording.teams[0].teamName = 'Renamed Team'
    wording.rubric.criteria[0].question = 'A new question?'
    wording.texts.loginTitle = 'Welcome, judge'
    wording.event.venue = 'Another hall'
    expect((await put(wording)).status).toBe(200)

    const rubric = structuredClone(wording)
    rubric.rubric.criteria[0].points = 50
    const r1 = await put(rubric)
    expect(r1.status).toBe(409)
    expect(r1.body.code).toBe('has_scores')

    const teams = structuredClone(wording)
    teams.teams[1].category = teams.categories[4].id
    expect((await put(teams)).body.code).toBe('has_scores')

    const dropScored = { ...structuredClone(wording), judges: judges(7).filter((j) => j.id !== 'j1') }
    expect((await put(dropScored)).body.code).toBe('has_scores') // j1 has scored
    const dropIdle = { ...structuredClone(wording), judges: judges(7).filter((j) => j.id !== 'j7') }
    expect((await put(dropIdle)).status).toBe(200) // j7 has no scores: removal is fine

    expect((await put(rubric, true)).status).toBe(200)
    const audit = (await call('GET', '/admin/audit', undefined, admin)).body as { action: string }[]
    expect(audit.some((a) => a.action === 'config_update')).toBe(true)
  })
})
