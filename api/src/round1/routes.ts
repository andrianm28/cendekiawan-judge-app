// HTTP routes of Round 1, mounted under /r1 by handler.ts. {stage} is a stage id from the configuration.
//
//   POST /r1/login                          { pin } -> { token, role, judge? }
//   POST /r1/login/google                   { credential } Google ID token of an allowed-domain account -> operator session; 403 sso_off, 401 sso_failed
//   GET  /r1/public-config                  no PIN: event name, round title, login texts (login screen)
//   GET  /r1/config                         any role: the whole configuration { version, updatedAt, config }
//   GET  /r1/stages                         any role: [{ id, name, open, locked, cutN, kPerEntry }]
//   GET  /r1/state/{stage}                  judge: own entries and sheets; admin: everything of the stage
//   PUT  /r1/scores/{stage}/{entryId}       judge saves { sheet, note, status, version }
//   PUT  /r1/admin/config                   { config, force? } validated; 400 bad_config lists errors; 409 has_scores
//   PUT  /r1/admin/import                   { entries, judges, force? } replaces the roster; PINs returned once
//        add keepJudges:true (and no judges) to replace teams only; judges and PINs stay
//   PUT  /r1/admin/facts                    { facts: { entryId: [{label, value}] } } Quick facts of existing entries; changes nothing else
//   PUT  /r1/admin/notes                    { notes: { entryId: text } } operator-only screening notes; changes nothing else
//   POST /r1/admin/judges/{judgeId}/absent  { absent }
//   POST /r1/feedback                       judge sends { id, category, text, screen, device } about the app
//   GET  /r1/feedback                       judge: own app feedback; admin: all of it
//   GET  /r1/admin/feedback.csv
//   GET  /r1/admin/audit
//   GET  /r1/admin/status/{stage}           operator Status tab: progress, deadlines, feedback counts, health (no PINs, no notes)
//   POST /r1/admin/reset                    { confirm }
//   GET  /r1/admin/stages/{stage}/results   ranking, incomplete, cutLine, shortlist
//   POST /r1/admin/stages/{stage}/assign    { k?, dryRun? }
//   PUT  /r1/admin/stages/{stage}/assignments/{entryId}   { judgeIds }
//   PUT  /r1/admin/stages/{stage}/scores/{judgeId}/{entryId}  { sheet, note, status, reason }
//   POST /r1/admin/stages/{stage}/lock      { locked }
//   POST /r1/admin/stages/{stage}/resolve   { keep: entryId[] } pick among entries tied across the cut line
//   POST /r1/admin/stages/{stage}/open      { force? } open a later stage from the previous stage's shortlist
//   GET  /r1/admin/stages/{stage}/export.csv

import { verifyToken, type Session } from '../auth'
import { ApiError } from '../service'
import type { Round1Service } from './service'

export interface R1Request {
  method: string
  /** Path segments after /r1. */
  parts: string[]
  headers: Record<string, string | undefined>
  body: string | undefined
  /** Client IP as API Gateway reports it (requestContext.http.sourceIp); never taken from a header the client can set. */
  sourceIp?: string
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
    if (method === 'POST' && parts.join('/') === 'login') return json(200, await service.login(String(body.pin ?? ''), req.sourceIp || undefined))
    if (method === 'POST' && parts.join('/') === 'login/google') return json(200, await service.loginGoogle(body.credential))
    if (method === 'GET' && parts.join('/') === 'public-config') return json(200, await service.publicConfig())

    const header = req.headers.authorization ?? req.headers.Authorization ?? ''
    const session: Session | null = verifyToken(header.replace(/^Bearer\s+/i, ''), secret)
    if (!session) throw new ApiError(401, 'unauthorized', 'Please log in again')
    await service.checkSession(session)

    // Id slots are replaced by ':' by position, so an id can never be mistaken for a route word.
    const idSlots = new Set<number>()
    if (parts[0] === 'state') idSlots.add(1)
    else if (parts[0] === 'scores') { idSlots.add(1); idSlots.add(2) }
    else if (parts[0] === 'admin' && (parts[1] === 'judges' || parts[1] === 'status')) idSlots.add(2)
    else if (parts[0] === 'admin' && parts[1] === 'stages') {
      idSlots.add(2)
      if (parts[3] === 'assignments') idSlots.add(4)
      if (parts[3] === 'scores') { idSlots.add(4); idSlots.add(5) }
    }
    const route = `${method} /${parts.map((p, i) => (idSlots.has(i) ? ':' : p)).join('/')}`
    switch (route) {
      case 'GET /config':
        return json(200, await service.getConfig())
      case 'GET /stages':
        return json(200, await service.stages())
      case 'GET /state/:':
        return json(200, await service.state(session, parts[1]))
      case 'PUT /scores/:/:':
        return json(200, await service.saveScore(session, parts[1], parts[2], body as never))
      case 'PUT /admin/config':
        return json(200, await service.putConfig(session, body))
      case 'PUT /admin/import':
        return json(200, await service.importRoster(session, body))
      case 'PUT /admin/facts':
        return json(200, await service.putFacts(session, body))
      case 'PUT /admin/notes':
        return json(200, await service.putNotes(session, body))
      case 'POST /admin/judges/:/absent':
        return json(200, await service.setJudgeAbsent(session, parts[2], body.absent === true))
      case 'POST /feedback':
        return json(200, await service.sendFeedback(session, body))
      case 'GET /feedback':
        return json(200, await service.listFeedback(session))
      case 'GET /admin/feedback.csv': {
        const csv = await service.feedbackCsv(session)
        return { statusCode: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csv.filename}"` }, body: csv.body }
      }
      case 'GET /admin/audit':
        return json(200, await service.listAudit(session))
      case 'GET /admin/status/:':
        return json(200, await service.status(session, parts[2]))
      case 'POST /admin/reset':
        return json(200, await service.reset(session, String(body.confirm ?? '')))
      case 'GET /admin/stages/:/results':
        return json(200, await service.results(session, parts[2]))
      case 'POST /admin/stages/:/assign':
        return json(200, await service.autoAssign(session, parts[2], body))
      case 'PUT /admin/stages/:/assignments/:':
        return json(200, await service.setAssignment(session, parts[2], parts[4], body))
      case 'PUT /admin/stages/:/scores/:/:':
        return json(200, await service.correctScore(session, parts[2], parts[4], parts[5], body as never))
      case 'POST /admin/stages/:/lock':
        return json(200, await service.setLocked(session, parts[2], body.locked === true))
      case 'POST /admin/stages/:/resolve':
        return json(200, await service.resolveTie(session, parts[2], body))
      case 'POST /admin/stages/:/open':
        return json(200, await service.openStage(session, parts[2], body))
      case 'GET /admin/stages/:/export.csv': {
        const csv = await service.exportCsv(session, parts[2])
        return { statusCode: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csv.filename}"` }, body: csv.body }
      }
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
