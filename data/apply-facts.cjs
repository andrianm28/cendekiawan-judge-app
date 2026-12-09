// Apply Quick facts and screening notes to a running deployment. No import, no PIN or assignment change.
// Usage: node data/apply-facts.cjs <api-base> <operator-pin-file> [facts.json] [notes.json]
// api-base like https://xxxx.execute-api.ap-southeast-3.amazonaws.com (no /r1). The pin file holds the operator PIN.
const fs = require('fs')
const [base, pinFile, factsFile = __dirname + '/r1-facts-20.json', notesFile = __dirname + '/r1-notes-20.json'] = process.argv.slice(2)
if (!base || !pinFile) { console.error('usage: node apply-facts.cjs <api-base> <pin-file> [facts.json] [notes.json]'); process.exit(2) }
const pin = fs.readFileSync(pinFile, 'utf8').trim()
const j = async (m, p, b, t) => { const r = await fetch(base.replace(/\/$/, '') + '/r1' + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, b: await r.json().catch(() => ({})) } }
;(async () => {
  const t = (await j('POST', '/login', { pin })).b.token
  if (!t) { console.error('login failed'); process.exit(1) }
  const a = await j('PUT', '/admin/facts', { facts: JSON.parse(fs.readFileSync(factsFile, 'utf8')) }, t); console.log('facts', a.s, JSON.stringify(a.b))
  const b = await j('PUT', '/admin/notes', { notes: JSON.parse(fs.readFileSync(notesFile, 'utf8')) }, t); console.log('notes', b.s, JSON.stringify(b.b))
})()
