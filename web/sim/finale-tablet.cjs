// Tablet check of the general judge's Finale screens (768x1024 and 1024x768, portrait and landscape).
// Usage: PW=<playwright module> OUT=<dir> URL=http://127.0.0.1:5211/?mode=finale node sim/finale-tablet.cjs
// Needs the local dev API (api: PORT=8811 npx tsx scripts/dev.ts) and vite (VITE_API_URL=http://127.0.0.1:8811 npx vite --port 5211). Demo judge PIN 111111.
const { chromium } = require(process.env.PW || 'playwright')
const fs = require('fs')
const OUT = process.env.OUT || 'shots-finale-tablet'
const URL = process.env.URL || 'http://127.0.0.1:5211/?mode=finale'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`) }

async function login(page, pin) {
  await page.goto(URL)
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Log in' }).click()
}
const minTap = (page) => page.evaluate(() => {
  const els = [...document.querySelectorAll('button, [role=radio], [role=tab], input[type=checkbox], input[type=text], select, a[href]')]
  const sizes = els.filter((e) => e.offsetParent !== null && !e.disabled).map((e) => ({ h: Math.round((e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect().height), w: Math.round((e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect().width), t: (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30) }))
  sizes.sort((a, b) => Math.min(a.h, a.w) - Math.min(b.h, b.w))
  return sizes[0]
})
const inView = (page, loc) => loc.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth })
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function run(browser, label, viewport, team) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: false })
  const page = await ctx.newPage()
  const shot = (name) => page.screenshot({ path: `${OUT}/${label}-${name}.png`, fullPage: false })
  await login(page, '111111')
  await page.getByText(/of 10 submitted/).waitFor()
  await shot('1-list')
  check(`${label}: list, no sideways scroll`, (await overflow(page)) <= 1, `overflow ${await overflow(page)}px`)
  let t = await minTap(page)
  check(`${label}: list tap targets >= 44px`, Math.min(t.h, t.w) >= 44, `min ${t.h}x${t.w}px (${t.t})`)
  await page.getByRole('button', { name: new RegExp(`^\\s*${team.n}\\s*${team.name}`) }).click()
  await page.getByRole('radiogroup').first().waitFor()
  check(`${label}: 8 criteria`, (await page.getByRole('radiogroup').count()) === 8)
  const groups = page.getByRole('radiogroup')
  if (team.card) {
    const card = page.getByRole('region', { name: 'Round 1' })
    check(`${label}: Round 1 card on screen at the top`, await inView(page, card))
  }
  const first = groups.first().getByRole('radio')
  const widths = await first.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  check(`${label}: level buttons tall enough (>=44)`, widths.every((h) => h >= 44), `heights ${widths.join(',')}`)
  const desc = await groups.first().getByRole('radio').nth(2).innerText()
  check(`${label}: level descriptor is on the button (guide without a popup)`, desc.length > 20, JSON.stringify(desc.slice(0, 60)))
  check(`${label}: first criterion buttons fully on screen`, await inView(page, groups.first()))
  await shot('2-sheet-top')
  for (let i = 0; i < 5; i++) await groups.nth(i).getByRole('radio').nth(2).click()
  if (team.card && viewport.width >= 900) {
    await groups.nth(6).scrollIntoViewIfNeeded()
    check(`${label}: Round 1 card still on screen while scoring criterion 7`, await inView(page, page.getByRole('region', { name: 'Round 1' })))
  }
  await shot('3-sheet-scrolled')
  t = await minTap(page)
  check(`${label}: sheet tap targets >= 44px`, Math.min(t.h, t.w) >= 44, `min ${t.h}x${t.w}px (${t.t})`)
  check(`${label}: sheet, no sideways scroll`, (await overflow(page)) <= 1, `overflow ${await overflow(page)}px`)
  // offline: tap a score, it stays on the device, then it syncs
  await ctx.setOffline(true)
  await groups.nth(5).getByRole('radio').nth(3).click()
  await page.getByText(/Offline/).waitFor({ timeout: 20000 })
  check(`${label}: works offline (saved on this device)`, true)
  await shot('4-offline')
  await ctx.setOffline(false)
  await page.getByText('All synced').waitFor({ timeout: 20000 })
  check(`${label}: syncs when back online`, true)
  if (team.submit) {
    for (let i = 5; i < 8; i++) await groups.nth(i).getByRole('radio').nth(3).click()
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    await page.getByText('1 of 10 submitted').waitFor()
    await shot('5-submitted')
  }
  await ctx.close()
}

;(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  await run(browser, 'portrait768x1024', { width: 768, height: 1024 }, { n: 1, name: 'Team A', card: true, submit: true })
  await run(browser, 'landscape1024x768', { width: 1024, height: 768 }, { n: 2, name: 'Team B', card: false, submit: false })
  await run(browser, 'landscape1024x768-card', { width: 1024, height: 768 }, { n: 1, name: 'Team A', card: true, submit: false })
  await run(browser, 'portrait768x1024-b', { width: 768, height: 1024 }, { n: 3, name: 'Team C', card: false, submit: false })
  await browser.close()
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
  process.exit(results.some((r) => !r.ok) ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(2) })
