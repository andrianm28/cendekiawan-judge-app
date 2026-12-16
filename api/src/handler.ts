// API Gateway (HTTP API) entry point.
//
//   POST /login                         { pin } → { token, role, judge? }
//   GET  /stage                         public: running order and pitch timer for the LED screen
//   GET  /state                         judge: own sheets; admin: everything
//   PUT  /scores/{teamId}               judge saves a sheet { sheet, note, status, version }
//   PUT  /ties/{category}               judge who owns the category (or operator) picks a tied winner { teamId }
//   PUT  /admin/scores/{judgeId}/{teamId}  operator correction { sheet, note, status, reason }
//   POST /admin/groups/{group}          { closed: boolean }
//   PUT  /admin/judges/{judgeId}        { name?, title?, group?, pin? } (group swaps with its owner)
//   POST /admin/judges/{judgeId}/absent { absent: boolean } judge leaves (or rejoins) the panel
//   PUT  /admin/deliberation            Deliberation
//   PUT  /admin/runorder                { order?, current?, timer?: 'start' | 'reset' }
//   POST /admin/reset                   { confirm } wipes event data, keeps judges and PINs; confirm = texts.resetPhrase
//                                       (after Lock: texts.resetLockedPhrase; a copy is archived first)
//   GET  /config                        public: the event configuration (no judges, no PINs)
//   GET  /admin/config                  operator: configuration with the judge roster
//   PUT  /admin/config                  { config, force? } validated, versioned, audited; has_scores guard; new judges' PINs in issuedPins
//   POST /admin/preset                  { id, force? } load a preset (um-oct-2026, grand-finale-dec-2026)
//   PUT  /admin/awards/{id}             { teamId?, text? } an award decided by hand (People's Choice)
//   GET  /admin/audit
//   /r1/*                               Round 1 async judging, see round1/routes.ts
//   /fin/*                              Grand Finale scorecard, see finale/routes.ts
//   /vote/*                             Audience voting for People's Choice (UM app), see vote/routes.ts

import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda'
import { verifyToken, type Session } from './auth'
import { dynamoStore } from './dynamoStore'
import { ApiError, JudgingService } from './service'
import { handleRound1 } from './round1/routes'
import { Round1Service } from './round1/service'
import { dynamoR1Store } from './round1/store'
import { handleFinale } from './finale/routes'
import { FinaleService } from './finale/service'
import { dynamoFinStore } from './finale/dynamoStore'
import { handleVote } from './vote/routes'
import { VoteService } from './vote/service'
import type { VoteStore } from './vote/store'
import { dynamoVoteStore } from './vote/dynamoStore'

const ROUTE_WORDS = ['state', 'scores', 'admin', 'groups', 'judges', 'deliberation', 'audit', 'ties', 'runorder', 'reset', 'absent', 'config', 'preset', 'awards']

type Event = Pick<APIGatewayProxyEventV2, 'requestContext' | 'headers' | 'body' | 'rawPath'> & {
  requestContext: { http: { method: string; sourceIp?: string } }
}

export function makeHandler(service: JudgingService, secret: string, round1?: Round1Service, finale?: FinaleService, vote?: VoteService) {
  return async (event: Event): Promise<APIGatewayProxyResultV2> => {
    const method = event.requestContext.http.method
    const parts = event.rawPath.split('/').filter(Boolean)
    try {
      if (method === 'OPTIONS') return reply(204, null)
      // Round 1 (async judging) has its own service, store and error handling.
      if (parts[0] === 'r1') {
        if (!round1) return reply(404, { code: 'not_found', message: 'Round 1 is not enabled' })
        return await handleRound1(round1, secret, { method, parts: parts.slice(1), headers: event.headers ?? {}, body: event.body ?? undefined, sourceIp: event.requestContext.http.sourceIp })
      }
      if (parts[0] === 'fin') {
        if (!finale) return reply(404, { code: 'not_found', message: 'The Finale is not enabled' })
        return await handleFinale(finale, secret, { method, parts: parts.slice(1), headers: event.headers ?? {}, body: event.body ?? undefined, sourceIp: event.requestContext.http.sourceIp })
      }
      if (parts[0] === 'vote') {
        if (!vote) return reply(404, { code: 'not_found', message: 'Voting is not enabled' })
        return await handleVote(vote, secret, (s) => service.checkSession(s), { method, parts: parts.slice(1), headers: event.headers ?? {}, body: event.body ?? undefined, sourceIp: event.requestContext.http.sourceIp })
      }
      const body = event.body ? JSON.parse(event.body) : {}
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Body must be a JSON object')
      if (method === 'POST' && parts[0] === 'login') return reply(200, await service.login(String(body.pin ?? '')))
      if (method === 'GET' && parts.join('/') === 'stage') return reply(200, await service.stage())
      if (method === 'GET' && parts.join('/') === 'config') return reply(200, await service.publicConfig())

      const session = auth(event, secret)
      await service.checkSession(session)
      const route = `${method} /${parts.map((p) => (ROUTE_WORDS.includes(p) ? p : ':')).join('/')}`
      switch (route) {
        case 'GET /state':
          return reply(200, await service.state(session))
        case 'PUT /scores/:':
          return reply(200, await service.saveScore(session, parts[1], body))
        case 'PUT /ties/:':
          return reply(200, await service.pickTieWinner(session, parts[1], String(body.teamId ?? '')))
        case 'POST /admin/reset':
          return reply(200, await service.resetEventData(session, String(body.confirm ?? '')))
        case 'PUT /admin/runorder':
          return reply(200, await service.putRunOrder(session, body))
        case 'PUT /admin/scores/:/:':
          return reply(200, await service.correctScore(session, parts[2], parts[3], body, String(body.reason ?? '')))
        case 'POST /admin/groups/:':
          return reply(200, await service.setGroupClosed(session, Number(parts[2]), body.closed === true))
        case 'POST /admin/judges/:/absent':
          return reply(200, await service.setJudgeAbsent(session, parts[2], body.absent === true))
        case 'PUT /admin/judges/:':
          return reply(200, await service.updateJudge(session, parts[2], body))
        case 'PUT /admin/deliberation':
          return reply(200, await service.putDeliberation(session, body))
        case 'GET /admin/config':
          return reply(200, await service.adminConfig(session))
        case 'PUT /admin/config':
          return reply(200, await service.putConfig(session, body))
        case 'POST /admin/preset':
          return reply(200, await service.loadPreset(session, body))
        case 'PUT /admin/awards/:':
          return reply(200, await service.setManualAward(session, parts[2], body))
        case 'GET /admin/audit':
          return reply(200, await service.listAudit(session))
        default:
          return reply(404, { code: 'not_found', message: 'No such route' })
      }
    } catch (e) {
      if (e instanceof ApiError) return reply(e.status, { code: e.code, message: e.message, current: e.extra })
      if (e instanceof SyntaxError) return reply(400, { code: 'bad_json', message: 'Body is not JSON' })
      console.error(e)
      return reply(500, { code: 'error', message: 'Server error' })
    }
  }
}

function auth(event: Event, secret: string): Session {
  const header = event.headers?.authorization ?? event.headers?.Authorization ?? ''
  const session = verifyToken(header.replace(/^Bearer\s+/i, ''), secret)
  if (!session) throw new ApiError(401, 'unauthorized', 'Please log in again')
  return session
}

function reply(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: body === null ? '' : JSON.stringify(body),
  }
}

const secret = process.env.TOKEN_SECRET ?? ''
if (process.env.TABLE_NAME && secret.length < 32) throw new Error('TOKEN_SECRET must be at least 32 characters')
export const handler = process.env.TABLE_NAME ? makeLiveHandler(process.env.TABLE_NAME) : undefined

function makeLiveHandler(table: string) {
  const judging = new JudgingService(dynamoStore(table), secret)
  return makeHandler(judging, secret, new Round1Service(dynamoR1Store(table), secret), new FinaleService(dynamoFinStore(table), secret), makeVoteService(judging, dynamoVoteStore(table), secret))
}

/** Voting reads the teams from the event configuration and writes the winner to the People's Choice award. */
export function makeVoteService(judging: JudgingService, store: VoteStore, secret: string, now?: () => Date) {
  return new VoteService(store, secret, {
    teams: async () => (await judging.stored()).config.teams.map(({ id, teamName, appName, university, deckUrl, videoUrl, appUrl }) => ({ id, teamName, appName, university, deckUrl, videoUrl, appUrl })),
    setAward: (s, teamId, text) => judging.setManualAward(s, 'peoples-choice', { teamId, text }),
  }, now)
}
