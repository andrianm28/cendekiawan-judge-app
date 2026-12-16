// HTTP routes of audience voting, mounted under /vote by handler.ts.
//
//   Public (no login):
//   POST /vote/session            -> { token }  a new signed random voter token; the page keeps it in a cookie and localStorage
//   GET  /vote/public             -> status, total vote count, the teams and their links, { mine } when a voter token is sent as
//                                    "Authorization: Bearer <token>", and the per-team result only if the operator published it
//   POST /vote/cast               { teamId, affiliation: teamId | 'none', joinCode?, voteCode? } voter token in Authorization
//   Operator (admin session):
//   GET  /vote/admin              settings, team codes, vote codes, total; per-team result and tie only after the close
//   PUT  /vote/admin/settings     { teamCodesOn?, voteCodesOn?, ipCap?, ipWindowMin?, publishResults? }
//   POST /vote/admin/open | /close
//   POST /vote/admin/reset        { confirm: "RESET VOTES" }
//   POST /vote/admin/codes        { count } new one-time vote codes
//   POST /vote/admin/team-codes   new join codes for every team (before opening)
//   POST /vote/admin/winner       { teamId } a team with the most votes -> People's Choice award
//   GET  /vote/admin/export.csv

import { verifyToken, type Session } from '../auth'
import { ApiError } from '../service'
import type { R1Reply, R1Request } from '../round1/routes'
import type { VoteService } from './service'

const json = (statusCode: number, body: unknown): R1Reply => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) })

export async function handleVote(service: VoteService, secret: string, checkAdmin: (s: Session) => Promise<void>, req: R1Request): Promise<R1Reply> {
  const { method, parts } = req
  try {
    const body = req.body ? JSON.parse(req.body) : {}
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Body must be a JSON object')
    const bearer = (req.headers.authorization ?? req.headers.Authorization ?? '').replace(/^Bearer\s+/i, '')
    const route = `${method} /${parts.join('/')}`
    switch (route) {
      case 'POST /session': return json(200, service.newToken())
      case 'GET /public': return json(200, await service.publicView(bearer))
      case 'POST /cast': return json(200, await service.cast(bearer, req.sourceIp, body))
    }
    if (parts[0] !== 'admin') return json(404, { code: 'not_found', message: 'No such route' })
    const session = verifyToken(bearer, secret)
    if (!session) throw new ApiError(401, 'unauthorized', 'Please log in again')
    if (session.role !== 'admin') throw new ApiError(403, 'forbidden', 'Operator only')
    await checkAdmin(session)
    switch (route) {
      case 'GET /admin': return json(200, await service.adminView(session))
      case 'PUT /admin/settings': return json(200, await service.setSettings(session, body))
      case 'POST /admin/open': return json(200, await service.open(session))
      case 'POST /admin/close': return json(200, await service.close(session))
      case 'POST /admin/reset': return json(200, await service.reset(session, body.confirm))
      case 'POST /admin/codes': return json(200, await service.createCodes(session, body.count))
      case 'POST /admin/team-codes': return json(200, await service.regenerateTeamCodes(session))
      case 'POST /admin/winner': return json(200, await service.confirmWinner(session, body.teamId))
      case 'GET /admin/export.csv': {
        const csv = await service.exportCsv(session)
        return { statusCode: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csv.filename}"` }, body: csv.body }
      }
      default: return json(404, { code: 'not_found', message: 'No such route' })
    }
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { code: e.code, message: e.message, current: e.extra })
    if (e instanceof SyntaxError) return json(400, { code: 'bad_json', message: 'Body is not JSON' })
    console.error(e)
    return json(500, { code: 'error', message: 'Server error' })
  }
}
