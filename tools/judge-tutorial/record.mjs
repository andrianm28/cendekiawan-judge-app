// Judge tutorial: records the judge tablet as a video (with tap marks) and takes step screenshots.
// Local build only (demo PINs), never production.
import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync, readdirSync, renameSync, readFileSync } from 'node:fs'
const WEB = 'http://127.0.0.1:4173', API = 'http://127.0.0.1:8787'
const OUT = '/tmp/claude-0/pw/out'; mkdirSync(`${OUT}/shots`, { recursive: true }); mkdirSync(`${OUT}/video`, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const adminTok = (await (await fetch(`${API}/login`, { method: 'POST', body: JSON.stringify({ pin: '99999999' }) })).json()).token
const admin = (method, path, body) => fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${adminTok}` }, body: JSON.stringify(body) })
await admin('POST', '/admin/reset', { confirm: 'RESET' })

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const op = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage(); op.on('dialog', (d) => d.accept())
await op.goto(WEB); for (const d of '99999999') await op.getByRole('button', { name: d, exact: true }).click()
await op.getByRole('button', { name: 'Log in' }).click(); await sleep(1500)

const VW = 1180, VH = 960, BAR = 140
const jctx = await browser.newContext({ viewport: { width: VW, height: VH }, recordVideo: { dir: `${OUT}/video`, size: { width: VW, height: VH } } })
await jctx.addInitScript(() => {
  addEventListener('pointerdown', (e) => {
    const d = document.createElement('div')
    d.style.cssText = `position:fixed;left:${e.clientX - 22}px;top:${e.clientY - 22}px;width:44px;height:44px;border-radius:50%;background:rgba(255,153,0,.45);border:3px solid #ff9900;pointer-events:none;z-index:99999;transition:transform .6s,opacity .6s`
    document.body.appendChild(d); requestAnimationFrame(() => { d.style.transform = 'scale(1.8)'; d.style.opacity = '0' }); setTimeout(() => d.remove(), 700)
  }, true)
  addEventListener('DOMContentLoaded', () => {
    const st = document.createElement('style')
    st.textContent = `.actions{bottom:140px !important} body{padding-bottom:140px} #tut-bar{position:fixed;left:0;right:0;bottom:0;height:140px;background:#0f1b2d;color:#fff;z-index:100000;font-family:Inter,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 50px;box-sizing:border-box} #tut-step{color:#ff9900;font-weight:700;font-size:17px;letter-spacing:1px;margin-bottom:8px} #tut-text{font-weight:700;font-size:27px;line-height:1.3}`
    document.head.appendChild(st)
    const b = document.createElement('div'); b.id = 'tut-bar'; b.innerHTML = '<div id="tut-step">JUDGE TUTORIAL</div><div id="tut-text"></div>'; document.body.appendChild(b)
  })
})
const j = await jctx.newPage()
const t0 = Date.now()
const caps = []
const NARR = JSON.parse(readFileSync('/tmp/claude-0/pw/narr/durations.json', 'utf8'))
let capEnd = 0
const setCap = (text) => { if (NARR[text] === undefined) throw new Error('no narration: ' + text); capEnd = Date.now() + NARR[text] * 1000 + 700; caps.push({ t: (Date.now() - t0) / 1000, text }); const n = caps.length; return j.evaluate(([text, n]) => { document.getElementById('tut-text').textContent = text; document.getElementById('tut-step').textContent = `JUDGE TUTORIAL · STEP ${n} OF 29` }, [text, n]) }
const cap = async (text, ms = 4000) => { await setCap(text); await sleep(ms); await finish() }
const finish = () => sleep(Math.max(0, capEnd - Date.now()))
const tap = async (loc, wait = 700) => { await loc.scrollIntoViewIfNeeded(); await sleep(250); await loc.click(); await sleep(wait) }
const center = (loc) => loc.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }))
const mark = (loc) => loc.evaluate((el) => { el.dataset.mark = '1'; el.style.outline = '5px solid #ff3b30'; el.style.outlineOffset = '4px' })
const unmark = () => j.evaluate(() => document.querySelectorAll('[data-mark]').forEach((el) => { el.style.outline = ''; delete el.dataset.mark }))
const shot = async (n, loc) => {
  if (loc) { await loc.evaluate((el) => el.scrollIntoView({ block: 'center' })); await mark(loc) }
  await sleep(300); await j.screenshot({ path: `${OUT}/shots/${n}.jpg`, type: 'jpeg', quality: 82, clip: { x: 220, y: 0, width: 740, height: 820 } }); await unmark()
}

await j.goto(WEB); await sleep(1200)
await cap('Open panel.cendekiawan.eliteacademy.id on the tablet (or your own device before the event).', 4500)
await shot('01-login')
await cap('Type the PIN the committee gave you. Never share it.', 1500)
for (const d of '111111') await tap(j.getByRole('button', { name: d, exact: true }), 350)
await shot('02-pin-typed', j.getByRole('button', { name: 'Log in' }))
await tap(j.getByRole('button', { name: 'Log in' }), 300)
await j.getByRole('button', { name: 'Yes, this is me' }).waitFor()
await cap('Check that your name is shown, then tap "Yes, this is me". You stay logged in.', 4500)
await shot('03-is-this-you', j.getByRole('button', { name: 'Yes, this is me' }))
await tap(j.getByRole('button', { name: 'Yes, this is me' }))
await j.getByText('Synced').first().waitFor(); await sleep(500)
await cap('You score all 20 teams. Your own category is shown at the top: you break its tie if the top two are exactly equal.', 5500)
await shot('04-team-list', j.locator('.sync.ok'))
await cap('"Synced" means every score is safely on the server. You do not need to open teams yourself.', 4500)

await op.getByRole('button', { name: 'Start with first team ›' }).click(); await sleep(400)
await op.getByRole('button', { name: 'Start timer' }).click()
await j.locator('.crit-head').first().waitFor({ timeout: 10000 })
await cap('When the operator puts a team on stage, its score sheet opens by itself and the 5:00 timer runs.', 5000)
await shot('05-sheet-opens', j.locator('.timer'))
await center(j.locator('.rubric-hint')); await mark(j.locator('.rubric-hint'))
await cap('Score the whole 5 minutes (slides + demo video). Give the highest level whose whole description is met.', 6000)
await unmark()

const crit = j.locator('.crit')
const radios = (i) => crit.nth(i).getByRole('radio')
const plan = [
  [0, 2, 'Criterion 1 Real problem: is it a real problem for real people?'],
  [1, 2, 'Criterion 2 Fresh idea: does it really need AI, and is it different from what people use today?'],
  [2, 3, 'Criterion 3 Built on AWS (13.5%): what does Amazon Bedrock do in the app?'],
  [3, 2, 'Criterion 4 Easy to use (13.5%): judged from the pre-recorded demo video (max 2 min).'],
  [4, 3, 'Criterion 5 Clear impact (18.9%, the biggest): how does it help a real user? Judged from the pitch.'],
  [5, 1, 'Criterion 6 Usable in real life: who could start using it?'],
  [6, 2, 'Criterion 7 Can grow: who else, how many users, rough cost?'],
  [7, 3, 'Criterion 8 Clear pitch: easy to follow within 5:00. Any order is fine.'],
]
for (const [i, lvl, text] of plan) {
  await center(crit.nth(i)); await sleep(500)
  await setCap(text)
  await sleep(1800); await tap(radios(i).nth(lvl), 1700)
  await finish()
  if (i === 0) await shot('06-score-criterion-1', crit.nth(0))
  if (i === 3) {
    await op.getByRole('button', { name: '⏸ Pause' }).click(); await sleep(1200)
    await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(600)
    await cap('If the operator pauses the slot (e.g. a video glitch), your timer pauses too.', 4000)
    await shot('07-timer-paused', j.locator('.timer'))
    await op.getByRole('button', { name: '▶ Resume' }).click(); await sleep(800)
  }
  if (i === 2) await shot('08-built-on-aws', crit.nth(2))
}
await center(j.locator('.note')); await sleep(400)
await cap('Optional: a short private note to help you in deliberation.', 1500)
await j.locator('.note textarea, .note input').first().pressSequentially('Strong problem; Bedrock role clear; impact needs a number.', { delay: 35 })
await sleep(800)
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(700)
await cap('The score out of 100 shows at the top. When all 8 criteria are set, tap Submit score.', 4000)
await shot('09-note-submit', j.getByRole('button', { name: 'Submit score' }))
await tap(j.getByRole('button', { name: 'Submit score' }), 1500)
await cap('Submitted. The sheet is now locked; it can only be changed during the judges\' deliberation.', 5000)
await shot('10-submitted', j.locator('.submitted-note'))

// Next team goes on stage; this judge then falls behind on purpose.
await op.getByRole('button', { name: 'Next team ›' }).click(); await sleep(400)
await op.getByRole('button', { name: 'Start timer' }).click(); await sleep(2500)
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(500)
await cap('The next team\'s sheet opens automatically when it goes on stage.', 4000)
await tap(radios(0).nth(2)); await tap(radios(1).nth(1))
await op.getByRole('button', { name: 'Next team ›' }).click(); await sleep(3000)
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(700)
await cap('Behind? No problem: your unfinished sheet stays open. Finish and submit it; the next team opens after.', 6000)
await shot('11-next-team-waits', j.locator('.next-up'))
for (let i = 2; i < 8; i++) { await crit.nth(i).getByRole('radio').nth(2).click(); await sleep(250) }
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(600)
await tap(j.getByRole('button', { name: 'Submit score' }), 2500)

// Wi-Fi drop.
await jctx.setOffline(true)
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(400)
await tap(radios(0).nth(1)); await tap(radios(1).nth(2))
await tap(j.getByRole('button', { name: '‹ Teams' }), 3500)
await cap('Wi-Fi down? Keep scoring. Every tap is saved on the tablet first ("Offline · saved on tablet").', 5000)
await shot('12-offline-saved', j.locator('.sync'))
await jctx.setOffline(false); await sleep(4500)
await cap('When the Wi-Fi is back it syncs by itself. Do not log out or clear the browser.', 4500)
await shot('13-back-online', j.locator('.sync'))

// Deliberation.
await op.getByRole('button', { name: 'Open deliberation' }).click(); await sleep(4000)
await tap(j.locator('button.team').first(), 1000)
await cap('After the last team, the operator may open deliberation: you can then change a submitted score.', 5000)
await shot('14-deliberation-open', j.locator('.submitted-note'))
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await sleep(400)
await tap(radios(0).nth(3), 1000)
await j.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })); await sleep(700)
await cap('A changed sheet must be submitted again.', 3000)
await shot('15-deliberation-submit-again', j.getByRole('button', { name: 'Submit score' }))
await tap(j.getByRole('button', { name: 'Submit score' }), 2000)
await tap(j.getByRole('button', { name: '‹ Teams' }), 800)
await j.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
await setCap('Back on the team list, every team shows its status and your score out of 100.')

// Exact tie in Smart Education (judge 1's category).
const lv = { t01: 3, t02: 3, t03: 2, t04: 2 }
for (const g of ['g1', 'g2', 'g3', 'g4', 'g5']) for (const [t, v] of Object.entries(lv)) {
  const sheet = Object.fromEntries(['d1', 'd2', 'd3', 'd4', 'd5', 'v1', 'v2', 'v4'].map((k) => [k, v]))
  const r = await admin('PUT', `/admin/scores/${g}/${t}`, { sheet, note: '', status: 'submitted', reason: 'tutorial recording' })
  if (r.status !== 200) console.log('correction', g, t, r.status, await r.text())
}
await finish()
await j.locator('.tie-banner').waitFor({ timeout: 15000 }); await sleep(1800)
await cap('Only if the top teams of YOUR category have exactly the same average, a tie banner appears for you.', 5000)
await shot('16-tie-banner', j.locator('.tie-banner'))
await tap(j.locator('.tie-banner'), 1200)
await cap('Pick the category winner and confirm. Real problem and Usable in real life are shown only to help.', 5000)
await tap(j.locator('button.team').first(), 800)
await shot('17-tie-pick', j.locator('button.team.picked'))
await tap(j.locator('footer button.primary, button.primary').last(), 2000)
await cap('That is all. Thank you for judging the CendekiAwan Grand Finale!', 4000)
const total = (Date.now() - t0) / 1000
await jctx.close(); await browser.close()
const f = readdirSync(`${OUT}/video`).find((x) => x.endsWith('.webm')); renameSync(`${OUT}/video/${f}`, `${OUT}/judge-raw.webm`)
writeFileSync(`${OUT}/captions.json`, JSON.stringify({ total, caps }, null, 1))
console.log('done', total)
