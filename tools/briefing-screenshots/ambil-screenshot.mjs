// Step-by-step screenshots for the judge briefing tutorial (local build only).
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const WEB = 'http://127.0.0.1:4173', API = 'http://127.0.0.1:8787'
const OUT = '/tmp/claude-0/pw/tut'; mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adminTok = (await (await fetch(`${API}/login`, { method: 'POST', body: JSON.stringify({ pin: '99999999' }) })).json()).token
const admin = (method, path, body) => fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${adminTok}` }, body: JSON.stringify(body) })
await admin('POST', '/admin/reset', { confirm: 'RESET' })

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const mk = async (size) => (await browser.newContext({ viewport: size })).newPage()
const mark = (loc) => loc.evaluate((el) => { el.dataset.mark = '1'; el.style.outline = '5px solid #ff3b30'; el.style.outlineOffset = '4px'; el.style.borderRadius ||= '8px' })
const unmark = (p) => p.evaluate(() => document.querySelectorAll('[data-mark]').forEach((el) => { el.style.outline = ''; delete el.dataset.mark }))
const shot = async (p, n, loc) => { if (loc) { await loc.evaluate((el) => el.scrollIntoView({ block: 'center' })); await mark(loc) } await sleep(300); await p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 80, clip: p === j ? { x: 220, y: 0, width: 740, height: 820 } : undefined }); await unmark(p); console.log('shot', n) }

const op = await mk({ width: 1400, height: 1000 }); op.on('dialog', (d) => d.accept())
await op.goto(WEB); for (const d of '99999999') await op.getByRole('button', { name: d, exact: true }).click()
await op.getByRole('button', { name: 'Log in' }).click(); await sleep(1500)

const j = await mk({ width: 1180, height: 820 })
await j.goto(WEB); await sleep(800)
await shot(j, '01-login')
for (const d of '111111') await j.getByRole('button', { name: d, exact: true }).click()
await shot(j, '02-pin-typed', j.getByRole('button', { name: 'Log in' }))
await j.getByRole('button', { name: 'Log in' }).click()
await j.getByRole('button', { name: 'Yes, this is me' }).waitFor()
await shot(j, '03-is-this-you', j.getByRole('button', { name: 'Yes, this is me' }))
await j.getByRole('button', { name: 'Yes, this is me' }).click()
await j.getByText('Synced').first().waitFor(); await sleep(500)
await shot(j, '04-team-list-synced', j.locator('.sync.ok'))

// Operator: first team on stage, timer starts.
await op.getByRole('button', { name: 'Start with first team ›' }).click()
await op.getByRole('button', { name: 'Start timer' }).click()
await j.locator('.crit-head').first().waitFor({ timeout: 10000 }); await sleep(3500)
await shot(j, '05-sheet-opens-timer', j.locator('.timer'))

const radios = j.getByRole('radio')
await radios.nth(2).click(); await sleep(400)
await shot(j, '06-score-d1', j.locator('.crit').first())
for (const c of [1, 2, 3, 4]) await radios.nth(c * 4 + (c % 2 ? 2 : 1)).click()
await op.getByRole('button', { name: '⏸ Pause' }).click(); await sleep(4000)
await j.evaluate(() => window.scrollTo(0, 0))
await shot(j, '07-timer-paused', j.locator('.timer'))
await op.getByRole('button', { name: '▶ Resume' }).click(); await sleep(3500)
for (const c of [5, 6, 7, 8]) await radios.nth(c * 4 + 2).click()
await shot(j, '08-demo-video', j.locator('section.card').nth(1).locator('h2, h3, .card-title, :scope > *').first())
await j.locator('.note textarea, .note input').first().fill('Strong problem framing; demo video short on reliability.')
await j.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(300)
await shot(j, '09-note-submit', j.getByRole('button', { name: 'Submit score' }))
await j.getByRole('button', { name: 'Submit score' }).click(); await sleep(3500)
await shot(j, '10-submitted-locked', j.locator('.submitted-note'))
await j.getByRole('button', { name: '‹ Teams' }).click(); await sleep(800)
await shot(j, '11-list-after-submit', j.locator('button.team').first())

// Next team; Wi-Fi drops mid-sheet.
await op.getByRole('button', { name: 'Next team ›' }).click(); await sleep(4500)
await j.context().setOffline(true)
await radios.nth(1).click(); await radios.nth(6).click(); await sleep(500)
await j.getByRole('button', { name: '‹ Teams' }).click(); await sleep(4500)
await shot(j, '12-offline-saved', j.locator('.sync'))
await j.context().setOffline(false); await sleep(5000)
await shot(j, '13-back-online-synced', j.locator('.sync'))

// Deliberation: change a submitted score and submit again.
await op.getByRole('button', { name: 'Open deliberation' }).click(); await sleep(4500)
await j.locator('button.team').first().click(); await sleep(800)
await shot(j, '14-deliberation-open', j.locator('.submitted-note'))
await j.getByRole('radio').nth(3).click(); await sleep(600)
await j.evaluate(() => window.scrollTo(0, 0)); await sleep(300)
await shot(j, '15-deliberation-submit-again', j.getByRole('button', { name: 'Submit score' }))
await j.getByRole('button', { name: 'Submit score' }).click(); await sleep(3000)
await j.getByRole('button', { name: '‹ Teams' }).click()

// Tie in Smart Education (judge 1's category): fill every sheet so two teams tie at the top.
const lv = { t01: 3, t02: 3, t03: 2, t04: 2 }
for (const g of ['g1', 'g2', 'g3', 'g4', 'g5']) for (const [t, v] of Object.entries(lv)) {
  const sheet = Object.fromEntries(['d1', 'd2', 'd3', 'd4', 'd5', 'v1', 'v2', 'v3', 'v4'].map((k) => [k, v]))
  const r = await admin('PUT', `/admin/scores/${g}/${t}`, { sheet, note: '', status: 'submitted', reason: 'tutorial screenshots' })
  if (r.status !== 200) console.log('correction', g, t, r.status, await r.text())
}
await sleep(5000)
await shot(j, '16-tie-banner', j.locator('.tie-banner'))
await j.locator('.tie-banner').click(); await sleep(800)
await j.locator('button.team').first().click(); await sleep(300)
await shot(j, '17-tie-pick', j.locator('button.team.picked'))
await browser.close()
