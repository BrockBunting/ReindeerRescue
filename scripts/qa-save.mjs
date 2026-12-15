#!/usr/bin/env node
// Save-data robustness: saves from the old 100-level game (or garbage) must load clamped to 1..MAX_LEVEL, never crash.
//   BASE_URL=http://localhost:3000 node scripts/qa-save.mjs
import { chromium } from 'playwright-core'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
const KEY = 'reindeer-rescue:save:v1'
const cases = [
  ['old 100-level save (100)', JSON.stringify({ highestLevel: 100, muted: false, bestScore: 5000 }), 25],
  ['old save (26)', JSON.stringify({ highestLevel: 26 }), 25],
  ['exactly 25', JSON.stringify({ highestLevel: 25 }), 25],
  ['mid-game 7', JSON.stringify({ highestLevel: 7 }), 7],
  ['fractional 3.9', JSON.stringify({ highestLevel: 3.9 }), 3],
  ['negative', JSON.stringify({ highestLevel: -4 }), 1],
  ['string', JSON.stringify({ highestLevel: 'abc' }), 1],
  ['null', JSON.stringify({ highestLevel: null }), 1],
  ['huge', JSON.stringify({ highestLevel: 1e300 }), 25],
  ['corrupt JSON', '{not json', 1],
  ['array', '[1,2,3]', 1]
]
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let fails = 0
const problems = []
for (const [name, raw, expect] of cases) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } })
  await ctx.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1') } }, [KEY, raw])
  const page = await ctx.newPage()
  page.on('pageerror', e => problems.push(name + ': ' + e.message))
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(name + ': ' + m.text()) })
  await page.goto(BASE + '/?debug&res=1', { waitUntil: 'load' })
  await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 15000 })
  const got = await page.evaluate(() => window.__rr.scene.getScene('Title').highest)
  const sel = await page.evaluate(() => window.__rr.scene.getScene('Title').selectedLevel)
  // start the game from the title: must load and play
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__rr.scene.isActive('Game'), null, { timeout: 10000 })
  const lvl = await page.evaluate(() => window.__rr.scene.getScene('Game').levelNum)
  const ok = got === expect && sel <= expect && lvl >= 1 && lvl <= 25
  if (!ok) fails++
  console.log((ok ? 'PASS ' : 'FAIL ') + name + '  highest=' + got + ' (expected ' + expect + ') selected=' + sel + ' started level ' + lvl)
  await ctx.close()
}
if (problems.length) { fails++; console.log('console problems:'); problems.slice(0, 5).forEach(p => console.log('  ' + p)) }
await browser.close()
console.log(fails ? fails + ' FAILED' : 'ALL SAVE CHECKS PASSED')
process.exit(fails ? 1 : 0)
