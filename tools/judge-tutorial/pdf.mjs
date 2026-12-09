import { chromium } from 'playwright-core'
const [src, out, png] = process.argv.slice(2)
const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' })
const p = await b.newPage()
await p.goto('file://' + src); await p.waitForTimeout(800)
await p.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true })
if (png) { await p.setViewportSize({ width: 794, height: 1123 }); await p.screenshot({ path: png, fullPage: true }) }
await b.close()
