// HTTP routes of Round 1, mounted under /r1 by handler.ts.
//
//   POST /r1/login                          { pin } -> { token, role, judge? }
//   GET  /r1/state                          judge: own entries and sheets; admin: everything
//   PUT  /r1/scores/{entryId}               judge saves { sheet, note, status, version }
//   GET  /r1/admin/results                  ranking, incomplete entries, cut line
//   PUT  /r1/admin/import                   { entries, judges, force? } replaces the roster; PINs returned once
//   POST /r1/admin/assign                   { k?, dryRun? }
//   PUT  /r1/admin/assignments/{entryId}    { judgeIds }
//   POST /r1/admin/judges/{judgeId}/absent  { absent }
//   PUT  /r1/admin/scores/{judgeId}/{entryId}  { sheet, note, status, reason }
//   POST /r1/admin/lock                     { locked }
//   GET  /r1/admin/export.csv
//   GET  /r1/admin/audit
//   POST /r1/admin/reset                    { confirm: 'RESET' }

import { verifyToken, type Session } from '../auth'
import { ApiError } from '../service'
import type { Round1Service } from './service'

export interface R1Request {
  method: string
  /** Path segments after /r1. */
  parts: string[]
  headers: Record<string, string | undefined>
  body: string | undefined
}

export interface R1Reply {
  statusCode: number
  headers: Record<string, string>
  body: string
}

const json = (statusCode: number, body: unknown): R1Reply => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function handleRound1(service: Round1Service, secret: string, req: R1Request): Promise<R1Reply> {
  const { method, parts } = req
  try {
    const body = req.body ? JSON.parse(req.body) : {}
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Body must be a JSON object')
    if (method === 'POST' && parts.join('/') === 'login') return json(200, await service.login(String(body.pin ?? '')))

    const header = req.headers.authorization ?? req.headers.Authorization ?? ''
    const session: Session | null = verifyToken(header.replace(/^Bearer\s+/i, ''), secret)
    if (!session) throw new ApiError(401, 'unauthorized', 'Please log in again')
    await service.checkSession(session)

    const words = ['state', 'scores', 'admin', 'results', 'import', 'assign', 'assignments', 'judges', 'absent', 'lock', 'export.csv', 'audit', 'reset']
    const route = `${method} /${parts.map((p) => (words.includes(p) ? p : ':')).join('/')}`
    switch (route) {
      case 'GET /state':
        return json(200, await service.state(session))
      case 'PUT /scores/:':
        return json(200, await service.saveScore(session, parts[1], body as never))
      case 'GET /admin/results': {
        return json(200, await service.results(session))
      }
      case 'PUT /admin/import':
        return json(200, await service.importRoster(session, body))
      case 'POST /admin/assign':
        return json(200, await service.autoAssign(session, body))
      case 'PUT /admin/assignments/:':
        return json(200, await service.setAssignment(session, parts[2], body))
      case 'POST /admin/judges/:/absent':
        return json(200, await service.setJudgeAbsent(session, parts[2], body.absent === true))
      case 'PUT /admin/scores/:/:':
        return json(200, await service.correctScore(session, parts[2], parts[3], body as never))
      case 'POST /admin/lock':
        return json(200, await service.setLocked(session, body.locked === true))
      case 'GET /admin/export.csv':
        return { statusCode: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="round1-results.csv"' }, body: await service.exportCsv(session) }
      case 'GET /admin/audit':
        return json(200, await service.listAudit(session))
      case 'POST /admin/reset':
        return json(200, await service.reset(session, String(body.confirm ?? '')))
      default:
        return json(404, { code: 'not_found', message: 'No such route' })
    }
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { code: e.code, message: e.message, current: e.extra })
    if (e instanceof SyntaxError) return json(400, { code: 'bad_json', message: 'Body is not JSON' })
    console.error(e)
    return json(500, { code: 'error', message: 'Server error' })
  }
}
