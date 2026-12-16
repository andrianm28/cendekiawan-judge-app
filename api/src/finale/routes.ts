// HTTP routes of the Grand Finale, mounted under /fin by handler.ts.
//
//   POST /fin/login                         { pin } -> { token, role: judge | validator | admin, judge? }
//   GET  /fin/public-config                 no PIN: event name and title (login screen)
//   GET  /fin/config                        any role: { version, config }; judges and validators get the criteria without weights
//   GET  /fin/state                         judge: own sheets and the validator facts; validator: own notes; admin: everything
//   PUT  /fin/scores/{teamId}               general judge: { sheet, note, backupVideo, status, version }
//   PUT  /fin/validator-notes/{teamId}      validator: { label: verified|partly|not_verified|null, lines: [string, string], version }
//   PUT  /fin/admin/config                  { config, force? } validated, versioned, audited; 409 has_scores
//   GET  /fin/admin/results                 ranking, ties, validator labels and caps, provisional flag
//   GET  /fin/admin/export/{leaderboard|sheets}.csv
//   PUT  /fin/admin/scores/{judgeId}/{teamId}  operator correction { sheet, note, backupVideo, reason }
//   POST /fin/admin/lock                    { locked, force? }
//   POST /fin/admin/judges/{judgeId}/absent { absent }
//   PUT  /fin/admin/excluded/{judgeId}/{teamId} { excluded?: boolean (default true), reason } conflict of interest; audited
//   PUT  /fin/admin/manual-order            { order: teamId[] } manual tie-break order
//   GET  /fin/admin/audit

import { verifyToken, type Session } from '../auth'
import { ApiError } from '../service'
import type { R1Reply, R1Request } from '../round1/routes'
import type { FinaleService } from './service'

const json = (statusCode: number, body: unknown): R1Reply => ({ statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function handleFinale(service: FinaleService, secret: string, req: R1Request): Promise<R1Reply> {
  const { method, parts } = req
  try {
    const body = req.body ? JSON.parse(req.body) : {}
    if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiError(400, 'bad_json', 'Body must be a JSON object')
    if (method === 'POST' && parts.join('/') === 'login') return json(200, await service.login(String(body.pin ?? ''), req.sourceIp || undefined))
    if (method === 'GET' && parts.join('/') === 'public-config') return json(200, await service.publicConfig())

    const header = req.headers.authorization ?? req.headers.Authorization ?? ''
    const session: Session | null = verifyToken(header.replace(/^Bearer\s+/i, ''), secret)
    if (!session) throw new ApiError(401, 'unauthorized', 'Please log in again')
    await service.checkSession(session)

    // Id slots are replaced by ':' by position, so an id can never be mistaken for a route word.
    const idSlots = new Set<number>()
    if (parts[0] === 'scores' || parts[0] === 'validator-notes') idSlots.add(1)
    else if (parts[0] === 'admin' && parts[1] === 'scores') { idSlots.add(2); idSlots.add(3) }
    else if (parts[0] === 'admin' && parts[1] === 'judges') idSlots.add(2)
    else if (parts[0] === 'admin' && parts[1] === 'excluded') { idSlots.add(2); idSlots.add(3) }
    const route = `${method} /${parts.map((p, i) => (idSlots.has(i) ? ':' : p)).join('/')}`
    switch (route) {
      case 'GET /config': return json(200, await service.getConfig(session))
      case 'GET /state': return json(200, await service.state(session))
      case 'PUT /scores/:': return json(200, await service.saveScore(session, parts[1], body))
      case 'PUT /validator-notes/:': return json(200, await service.saveNote(session, parts[1], body))
      case 'PUT /admin/config': return json(200, await service.putConfig(session, body))
      case 'GET /admin/results': return json(200, await service.results(session))
      case 'GET /admin/export/leaderboard.csv':
      case 'GET /admin/export/sheets.csv': {
        const csv = await service.exportCsv(session, parts[2].replace(/\.csv$/, ''))
        return { statusCode: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${csv.filename}"` }, body: csv.body }
      }
      case 'PUT /admin/scores/:/:': return json(200, await service.correctScore(session, parts[2], parts[3], body))
      case 'POST /admin/lock': return json(200, await service.setLocked(session, body.locked === true, body.force === true))
      case 'POST /admin/judges/:/absent': return json(200, await service.setAbsent(session, parts[2], body.absent === true))
      case 'PUT /admin/excluded/:/:': return json(200, await service.setExcluded(session, parts[2], parts[3], body.excluded !== false, body.reason))
      case 'PUT /admin/manual-order': return json(200, await service.putManualOrder(session, body.order))
      case 'GET /admin/audit': return json(200, await service.listAudit(session))
      default: return json(404, { code: 'not_found', message: 'No such route' })
    }
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { code: e.code, message: e.message, current: e.extra })
    if (e instanceof SyntaxError) return json(400, { code: 'bad_json', message: 'Body is not JSON' })
    console.error(e)
    return json(500, { code: 'error', message: 'Server error' })
  }
}
