#!/usr/bin/env node
// Accessibility / UX QA: menu keyboard + (injected, fake) gamepad navigation, reduced-motion toggle, F3 debug overlay.
//   BASE_URL=http://localhost:3000 node scripts/qa-a11y.mjs      Env: OUT, CHROME
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT || '/workspace/screenshots-v5/pass2'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
fs.mkdirSync(OUT, { recursive: true })
let fails = 0
const check = (n, ok, x = '') => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')) }
const problems = []
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
// fake standard-mapping pad, driven from the test through window.__pad
await ctx.addInitScript(() => {
  const mk = () => ({ pressed: false, touched: false, value: 0 })
  const pad = { id: 'Fake Pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, mk), timestamp: 0, vibrationActuator: null }
  window.__pad = pad
  window.__axis = (i, v) => { pad.axes[i] = v; pad.timestamp = performance.now() }
  window.__padSet = (i, v) => { pad.buttons[i].pressed = v; pad.buttons[i].value = v ? 1 : 0; pad.timestamp = performance.now() }
  navigator.getGamepads = () => [pad]
  window.__padConnect = () => window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }))
})
const page = await ctx.newPage()
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push('[' + m.type() + '] ' + m.text()) })
page.on('pageerror', e => problems.push('[pageerror] ' + e.message))
const sleep = ms => page.waitForTimeout(ms)
const waitScene = (k, ms = 10000) => page.waitForFunction(k => window.__rr && window.__rr.scene.isActive(k), k, { timeout: ms })
const gone = (k, ms = 10000) => page.waitForFunction(k => window.__rr && !window.__rr.scene.isActive(k), k, { timeout: ms })
const tap = async (i, ms = 120) => { await page.evaluate(i => window.__padSet(i, true), i); await sleep(ms); await page.evaluate(i => window.__padSet(i, false), i); await sleep(100) }
const sel = () => page.evaluate(() => {
  const s = window.__rr.scene.getScene('Title'); // focused row = the one whose bg is red
  const reds = s.children.list.filter(o => o.type === 'Rectangle' && o.fillColor === 0xc41e3a)
  return reds.length ? Math.round(reds[0].y) : null
})

await page.goto(BASE + '/?debug&res=1', { waitUntil: 'load' })
await waitScene('Title', 15000); await sleep(800)
await page.evaluate(() => window.__padConnect()); await sleep(300)

// keyboard focus moves
const y0 = await sel()
await page.keyboard.press('ArrowDown'); await sleep(100)
const y1 = await sel()
check('keyboard Down moves focus', y1 > y0, y0 + ' -> ' + y1)
await page.keyboard.press('ArrowUp'); await sleep(100)

// gamepad focus moves (D-pad down = 13, up = 12)
await tap(13)
const y2 = await sel()
check('gamepad D-pad Down moves focus', y2 > y0, y0 + ' -> ' + y2)
await tap(12)
check('gamepad D-pad Up moves focus back', (await sel()) === y0)
// left stick down
await page.evaluate(() => { window.__axis(1, 0.9) }); await sleep(150); await page.evaluate(() => { window.__axis(1, 0) }); await sleep(200)
check('gamepad stick Down moves focus', (await sel()) > y0)
await tap(12)

// focus ring present
const ring = await page.evaluate(() => window.__rr.scene.getScene('Title').children.list.some(o => o.type === 'Rectangle' && o.isStroked && o.lineWidth === 4))
check('focus ring drawn', ring)
await page.screenshot({ path: OUT + '/a11y-title-focus.png' })

// reduced motion toggle (last menu row)
const rm0 = await page.evaluate(() => JSON.parse(localStorage.getItem('reindeer-rescue:save:v1') || '{}').reducedMotion)
for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowDown'); await sleep(60) }
await page.keyboard.press('Enter'); await sleep(200)
const rm1 = await page.evaluate(() => JSON.parse(localStorage.getItem('reindeer-rescue:save:v1') || '{}').reducedMotion)
check('reduced-motion toggle persists', rm1 === true, String(rm0) + ' -> ' + String(rm1))
await page.screenshot({ path: OUT + '/a11y-title-reduced.png' })
for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowUp'); await sleep(60) }

// gamepad A starts the game, Start pauses, B/Start resumes
await tap(0)
await waitScene('Game', 8000).catch(() => {})
check('gamepad A starts game', await page.evaluate(() => window.__rr.scene.isActive('Game')))
await sleep(600)
const x0 = await page.evaluate(() => window.__rr.scene.getScene('Game').player.x)
await page.evaluate(() => { window.__axis(0, 1) }); await sleep(900); await page.evaluate(() => { window.__axis(0, 0) })
const x1 = await page.evaluate(() => window.__rr.scene.getScene('Game').player.x)
check('gamepad stick moves player', x1 > x0 + 20, x0.toFixed(0) + ' -> ' + x1.toFixed(0))
await page.evaluate(() => { window.__padSet(0, true) }); await sleep(60)
const vy = await page.evaluate(() => window.__rr.scene.getScene('Game').player.body.velocity.y)
await page.evaluate(() => { window.__padSet(0, false) })
check('gamepad A jumps', vy < -100, 'vy=' + vy.toFixed(0))
await sleep(900)
await tap(9)
await waitScene('Pause', 4000).catch(() => {})
check('gamepad Start pauses', await page.evaluate(() => window.__rr.scene.isActive('Pause')))
await page.screenshot({ path: OUT + '/a11y-pause.png' })
await sleep(300)
await tap(1)
await gone('Pause', 4000).catch(() => {})
check('gamepad B resumes', await page.evaluate(() => !window.__rr.scene.isActive('Pause') && window.__rr.scene.isActive('Game')))

// debug overlay
const vis = () => page.evaluate(() => window.__rr.scene.getScene('Debug').label.visible)
check('debug overlay hidden by default', !(await vis()))
await page.keyboard.press('F3'); await sleep(500)
check('F3 shows debug overlay', await vis())
await page.screenshot({ path: OUT + '/a11y-debug-overlay.png' })
await page.keyboard.press('F3'); await sleep(100)
check('F3 hides debug overlay', !(await vis()))
await page.keyboard.press('Backquote'); await sleep(100)
check('Backquote toggles debug overlay', await vis())

check('zero console errors/warnings', problems.length === 0, problems.slice(0, 3).join(' | '))
await browser.close()
console.log(fails ? fails + ' CHECK(S) FAILED' : 'ALL A11Y CHECKS PASSED')
process.exit(fails ? 1 : 0)
