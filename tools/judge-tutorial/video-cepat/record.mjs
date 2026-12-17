// Fast judge video: login, scoring, deliberation + tie. Local build only (demo PINs), never production.
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync, readdirSync, renameSync, readFileSync, rmSync } from 'node:fs'
const WEB = 'http://127.0.0.1:4173', API = 'http://127.0.0.1:8787'
const OUT = '/tmp/claude-0/pw/fast/out'; rmSync(OUT, { recursive: true, force: true }); mkdirSync(`${OUT}/video`, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adminTok = (await (await fetch(`${API}/login`, { method: 'POST', body: JSON.stringify({ pin: '99999999' }) })).json()).token
const admin = (method, path, body) => fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${adminTok}` }, body: JSON.stringify(body) })
await admin('POST', '/admin/reset', { confirm: 'RESET' })
const S = Object.fromEntries(JSON.parse(readFileSync('/tmp/claude-0/pw/fast/script.json', 'utf8')).map((s) => [s.id, s]))
const N = JSON.parse(readFileSync('/tmp/claude-0/pw/fast/narr/lines.json', 'utf8'))

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const op = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); op.on('dialog', (d) => d.accept())
await op.goto(WEB); for (const d of '99999999') await op.getByRole('button', { name: d, exact: true }).click()
await op.getByRole('button', { name: 'Log in' }).click(); await sleep(1500)

const VW = 1180, VH = 960
const jctx = await browser.newContext({ viewport: { width: VW, height: VH }, recordVideo: { dir: `${OUT}/video`, size: { width: VW, height: VH } } })
await jctx.addInitScript(() => {
  addEventListener('pointerdown', (e) => {
    const d = document.createElement('div')
    d.style.cssText = `position:fixed;left:${e.clientX - 22}px;top:${e.clientY - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(255,153,0,.45);border:3px solid #ff9900;pointer-events:none;z-index:99999;transition:transform .6s,opacity .6s`
    document.body.appendChild(d); requestAnimationFrame(() => { d.style.transform = 'scale(1.8)'; d.style.opacity = '0' }); setTimeout(() => d.remove(), 700)
  }, true)
  addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style')
    st.textContent = `.actions{bottom:140px !important} body{padding-bottom:140px} #tut-bar{position:fixed;left:0;right:0;bottom:0;height:140px;background:#0f1b2d;color:#fff;z-index:100000;font-family:Inter,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 50px;box-sizing:border-box} #tut-step{color:#ff9900;font-weight:700;font-size:18px;letter-spacing:1px;margin-bottom:8px} #tut-text{font-weight:700;font-size:28px;line-height:1.3}`
    document.head.appendChild(st)
    const b = document.createElement('div'); b.id = 'tut-bar'; b.innerHTML = '<div id="tut-step"></div><div id="tut-text"></div>'; document.body.appendChild(b)
  })
})
const j = await jctx.newPage()
const t0 = Date.now(); const caps = []; let capEnd = 0
const setCap = (id) => { const s = S[id]; capEnd = Date.now() + N[id].dur * 1000 + 600; caps.push({ t: (Date.now() - t0) / 1000, id }); return j.evaluate(([sec, text]) => { document.getElementById('tut-step').textContent = sec; document.getElementById('tut-text').textContent = text }, [s.sec, s.text]) }
const finish = () => sleep(Math.max(0, capEnd - Date.now()))
const tap = async (loc, wait = 500) => { await loc.scrollIntoViewIfNeeded(); await sleep(150); await loc.click(); await sleep(wait) }
const center = (loc) => loc.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }))
const mark = (loc) => loc.evaluate((el) => { el.dataset.mark = '1'; el.style.outline = '5px solid #ff3b30'; el.style.outlineOffset = '4px' })
const unmark = () => j.evaluate(() => document.querySelectorAll('[data-mark]').forEach((el) => { el.style.outline = ''; delete el.dataset.mark }))

// 1 · Log in
await j.goto(WEB); await sleep(800)
await setCap('l1'); await sleep(2600)
for (const d of '111111') await tap(j.getByRole('button', { name: d, exact: true }), 220)
await tap(j.getByRole('button', { name: 'Log in' }), 300)
await j.getByRole('button', { name: 'Yes, this is me' }).waitFor(); await finish()
await setCap('l2'); await mark(j.getByRole('button', { name: 'Yes, this is me' })); await sleep(2000); await unmark()
await tap(j.getByRole('button', { name: 'Yes, this is me' }), 300)
await j.getByText('Synced').first().waitFor(); await finish()

// 2 · Score a team
await op.getByRole('button', { name: 'Start with first team ›' }).click(); await sleep(300)
await op.getByRole('button', { name: 'Start timer' }).click()
await j.locator('.crit-head').first().waitFor({ timeout: 10000 }); await sleep(300)
await setCap('s1'); await mark(j.locator('.timer')); await sleep(2500); await unmark(); await finish()
const crit = j.locator('.crit'); const radios = (i) => crit.nth(i).getByRole('radio')
await center(crit.nth(0)); await sleep(400)
await setCap('s2'); await mark(crit.nth(0)); await sleep(3800); await tap(radios(0).nth(2), 600); await unmark(); await finish()
await setCap('s3')
const lv = [2, 3, 2, 3, 1, 2, 3]
for (let i = 1; i < 8; i++) { await center(crit.nth(i)); await sleep(330); await radios(i).nth(lv[i - 1]).click(); await sleep(150) }
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(500)
await mark(j.locator('.final')); await finish(); await unmark()
await center(j.locator('.note')); await sleep(400)
await setCap('s4'); await sleep(600)
await j.locator('.note textarea, .note input').first().pressSequentially('Clear Bedrock use; impact needs a number.', { delay: 28 }); await finish()
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(500)
await setCap('s5'); await sleep(1200)
await tap(j.getByRole('button', { name: 'Submit score' }), 900)
await j.locator('.submitted-note').scrollIntoViewIfNeeded().catch(() => {})
await sleep(1200)
await op.getByRole('button', { name: 'Next team ›' }).click()
await j.locator('.bar-title', { hasText: 'Learning Steps' }).waitFor({ timeout: 15000 }); await sleep(600)
await j.evaluate(() => window.scrollTo(0, 0)); await finish()

// 3 · Deliberation & ties. A slate covers the tablet while the show is moved to its end.
await j.evaluate(() => { const d = document.createElement('div'); d.id = 'slate'; d.style.cssText = 'position:fixed;inset:0 0 140px 0;pointer-events:none;background:#0f1b2d;color:#fff;z-index:99990;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Inter,sans-serif'; d.innerHTML = '<div style="color:#ff9900;font-weight:700;font-size:22px;letter-spacing:2px">STEP 3</div><div style="font-weight:800;font-size:48px;margin-top:12px">Deliberation &amp; ties</div>'; document.body.appendChild(d) })
await setCap('d1')
const order = (await (await fetch(`${API}/state`, { headers: { authorization: `Bearer ${adminTok}` } })).json()).runOrder.order
const r1 = await admin('PUT', '/admin/runorder', { current: order[order.length - 1] }); if (r1.status !== 200) console.log('jump', r1.status, await r1.text())
await op.getByRole('button', { name: 'Finish ›' }).click({ timeout: 10000 }); await sleep(300)
await j.getByText('All teams have presented').or(j.getByRole('button', { name: '‹ Teams' })).first().waitFor({ timeout: 10000 })
const back = j.getByRole('button', { name: '‹ Teams' }); if (await back.isVisible()) { await back.click() }
await j.getByText('All teams have presented').waitFor({ timeout: 10000 }); await j.evaluate(() => window.scrollTo(0, 0))
await sleep(400); await j.evaluate(() => document.getElementById('slate').remove())
await mark(j.locator('p.waiting')); await sleep(1500); await unmark()
await op.getByRole('button', { name: 'Open deliberation' }).click(); await sleep(3200)
await tap(j.locator('button.team').first(), 800)
await finish()
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(300)
await setCap('d2'); await center(crit.nth(0)); await sleep(500); await tap(radios(0).nth(3), 500)
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(500)
await tap(j.getByRole('button', { name: 'Submit score' }), 700); await finish()
await j.getByRole('button', { name: '‹ Teams' }).click(); await j.evaluate(() => window.scrollTo(0, 0))
const lvT = { t01: 3, t02: 3, t03: 2, t04: 2 }
for (const g of ['g1', 'g2', 'g3', 'g4', 'g5']) for (const [t, v] of Object.entries(lvT)) {
  const sheet = Object.fromEntries(['d1', 'd2', 'd3', 'd4', 'd5', 'v1', 'v2', 'v4'].map((k) => [k, v]))
  const r = await admin('PUT', `/admin/scores/${g}/${t}`, { sheet, note: '', status: 'submitted', reason: 'tutorial recording' })
  if (r.status !== 200) console.log('correction', g, t, r.status, await r.text())
}
await j.locator('.tie-banner').waitFor({ timeout: 15000 }); await sleep(300)
await setCap('d3'); await mark(j.locator('.tie-banner')); await finish(); await unmark()
await setCap('d4'); await tap(j.locator('.tie-banner'), 1200)
await tap(j.locator('button.team').first(), 1000)
await tap(j.locator('footer button.primary, button.primary').last(), 900)
await finish(); await sleep(800)
const total = (Date.now() - t0) / 1000
await jctx.close(); await browser.close()
const f = readdirSync(`${OUT}/video`).find((x) => x.endsWith('.webm')); renameSync(`${OUT}/video/${f}`, `${OUT}/judge-raw.webm`)
writeFileSync(`${OUT}/captions.json`, JSON.stringify({ total, caps }, null, 1))
console.log('done', total)
