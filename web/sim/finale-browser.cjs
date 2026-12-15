// Browser check of the Finale scorecard against the local dev API (api: PORT=8799 npx tsx scripts/dev.ts, web: VITE_API_URL=http://127.0.0.1:8799 npx vite --port 5199).
// Usage: PW=<path to playwright module> OUT=<screenshot dir> VIEW=phone|desktop node sim/finale-browser.cjs
// Demo PINs: judges 111111 222222 333333, technical 444444 (Ariel Yip) 555555 (Andrian), operator 99999999.
const { chromium } = require(process.env.PW || 'playwright')
const fs = require('fs')
const OUT = process.env.OUT || 'shots-finale'
const URL = process.env.URL || 'http://127.0.0.1:5199/?mode=finale'
fs.mkdirSync(OUT, { recursive: true })
const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok, extra }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`) }

async function login(page, pin) {
  await page.goto(URL)
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click()
  await page.getByRole('button', { name: 'Log in' }).click()
}
/** Smallest height of every visible, enabled tap target on the page (a checkbox counts with its whole label row). */
async function minTap(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('button, [role=radio], [role=tab], input[type=checkbox], select, a[href]')]
    const sizes = els.filter((e) => e.offsetParent !== null && !e.disabled).map((e) => ({ h: Math.round((e.type === 'checkbox' ? e.closest('label') : e).getBoundingClientRect().height), t: (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30) }))
    sizes.sort((a, b) => a.h - b.h)
    return sizes[0]
  })
}

async function run(browser, label, viewport) {
  const mk = async () => { const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 }); return { ctx, page: await ctx.newPage() } }
  const shot = (page, name) => page.screenshot({ path: `${OUT}/${label}-${name}.png`, fullPage: true })

  // ---- general judge ----
  let { ctx, page } = await mk()
  await login(page, '111111')
  await page.getByText('0 of 10 submitted').waitFor()
  await shot(page, '1-judge-list')
  let tap = await minTap(page)
  check(`${label}: list tap targets >= 40px`, tap.h >= 40, `min ${tap.h}px (${tap.t})`)
  await page.getByRole('button', { name: /^\s*1\s*Team A/ }).click()
  await page.getByRole('radiogroup').first().waitFor()
  check(`${label}: general judge sees 8 criteria`, (await page.getByRole('radiogroup').count()) === 8)
  check(`${label}: Round 1 card shown on team A`, (await page.getByRole('region', { name: 'Round 1' }).getByText(/Demo Round 1 card/).count()) === 1)
  const groups = page.getByRole('radiogroup')
  for (let i = 0; i < 6; i++) await groups.nth(i).getByRole('radio').nth(2).click()
  await shot(page, '2-judge-sheet-partial')
  tap = await minTap(page)
  check(`${label}: sheet tap targets >= 40px`, tap.h >= 40, `min ${tap.h}px (${tap.t})`)
  for (let i = 6; i < 8; i++) await groups.nth(i).getByRole('radio').nth(3).click()
  await page.getByRole('checkbox', { name: /Backup video used/ }).check()
  await page.getByRole('button', { name: /Scoring guide: Real problem/ }).click()
  await page.getByRole('dialog').waitFor()
  await shot(page, '3-judge-guide')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.getByText('1 of 10 submitted').waitFor()
  await page.getByText('All synced').waitFor({ timeout: 15000 })
  await shot(page, '4-judge-list-submitted')

  // ---- offline, then sync ----
  await page.getByRole('button', { name: /^\s*2\s*Team B/ }).click()
  await ctx.setOffline(true)
  const g2 = page.getByRole('radiogroup')
  for (let i = 0; i < 8; i++) await g2.nth(i).getByRole('radio').nth(1).click()
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  await page.getByText(/Offline/).waitFor({ timeout: 15000 })
  await shot(page, '5-offline-saved-on-device')
  check(`${label}: offline shows saved-on-device`, (await page.getByText(/saved on this device/).count()) > 0)
  await ctx.setOffline(false)
  await page.getByText('All synced').waitFor({ timeout: 20000 })
  await page.getByText('2 of 10 submitted').waitFor()
  check(`${label}: offline sheet synced after reconnect`, true)
  await shot(page, '6-after-sync')
  await ctx.close()

  // ---- technical judge ----
  ;({ ctx, page } = await mk())
  await login(page, '444444')
  await page.getByText('Technical judge').first().waitFor()
  await page.getByRole('button', { name: /^\s*1\s*Team A/ }).click()
  await page.getByRole('radiogroup').first().waitFor()
  check(`${label}: technical judge sees 5 criteria`, (await page.getByRole('radiogroup').count()) === 5)
  await shot(page, '7-tech-sheet')
  await page.getByRole('tab', { name: 'Progress evidence' }).click()
  await page.getByLabel('Spec items done').first().fill('2')
  await page.getByLabel('Spec items total').first().fill('10')
  await page.getByRole('radiogroup', { name: 'Progress rating' }).getByRole('radio').nth(2).click()
  await page.getByLabel('Short comment').fill('Clear jump since Round 1')
  await page.getByRole('checkbox', { name: 'Coached closely' }).check()
  await shot(page, '8-tech-evidence')
  tap = await minTap(page)
  check(`${label}: evidence form tap targets >= 40px`, tap.h >= 40, `min ${tap.h}px (${tap.t})`)
  await page.getByText('✓ Saved').waitFor({ timeout: 15000 })
  await ctx.close()

  // ---- operator ----
  ;({ ctx, page } = await mk())
  await login(page, '99999999')
  await page.getByText(/PROVISIONAL/).waitFor()
  await shot(page, '9-operator-leaderboard')
  check(`${label}: operator sees both groups`, (await page.getByText('General judges').count()) > 0 && (await page.getByText('Technical judges').count()) > 0)
  for (const [tabName, n] of [['Progress', '10'], ['Criteria', '11'], ['Evidence', '12'], ['Judges', '13'], ['Export & lock', '14']]) {
    await page.getByRole('tab', { name: tabName }).click()
    await page.waitForTimeout(300)
    await shot(page, `${n}-operator-${tabName.split(' ')[0].toLowerCase()}`)
  }
  // no horizontal page scroll (tables scroll inside their own box)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check(`${label}: no sideways page scroll`, overflow <= 1, `overflow ${overflow}px`)
  await ctx.close()
}

;(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {})
  // One viewport per run (VIEW=phone or desktop): restart the dev API between runs, it keeps its state in memory.
  if (process.env.VIEW === 'desktop') await run(browser, 'desktop1440', { width: 1440, height: 900 })
  else await run(browser, 'phone390x844', { width: 390, height: 844 })
  await browser.close()
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
  process.exit(results.some((r) => !r.ok) ? 1 : 0)
})().catch((e) => { console.error(e); process.exit(2) })
