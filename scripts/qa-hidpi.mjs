#!/usr/bin/env node
// High-DPI check: the backing store follows devicePixelRatio / window size while the logical 960x540
// game, Scale.FIT centring and the physics stay identical.   BASE_URL=... OUT=... node scripts/qa-hidpi.mjs
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT || '/workspace/screenshots-v5/pass2'
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
const errors = []
for (const c of [
  { name: 'dpr1-800x450', w: 800, h: 450, dpr: 1, res: 1 },
  { name: 'dpr1-1920x1080', w: 1920, h: 1080, dpr: 1, res: 2 },
  { name: 'dpr2-1280x720', w: 1280, h: 720, dpr: 2, res: 2 },
  { name: 'dpr3-phone-844x390', w: 844, h: 390, dpr: 3, res: 2 }
]) {
  const ctx = await browser.newContext({ viewport: { width: c.w, height: c.h }, deviceScaleFactor: c.dpr })
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()) })
  await page.goto(BASE + '/?debug&hw=1', { waitUntil: 'load' }) // hw=1: skip the software-GL downgrade (headless Chrome is always software GL)
  await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 30000 })
  await page.waitForTimeout(800)
  const info = await page.evaluate(() => {
    const cv = document.querySelector('canvas'), r = cv.getBoundingClientRect()
    return { backing: [cv.width, cv.height], css: [Math.round(r.width), Math.round(r.height)], x: Math.round(r.x), y: Math.round(r.y) }
  })
  const ok = info.backing[0] === 960 * c.res && info.backing[1] === 540 * c.res && Math.abs(info.css[0] / info.css[1] - 16 / 9) < 0.02
  console.log((ok ? 'PASS ' : 'FAIL ') + c.name + ' RES=' + c.res + ' ' + JSON.stringify(info))
  if (!ok) bad++
  await page.screenshot({ path: OUT + '/hidpi-' + c.name + '.png' })
  await ctx.close()
}
await browser.close()
if (errors.length) { console.log('console problems:', errors); bad++ }
process.exit(bad ? 1 : 0)
