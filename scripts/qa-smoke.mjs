#!/usr/bin/env node
// Headless-Chromium smoke test + screenshots.
//   npm run build && npm run preview &        (or: npm run dev)
//   BASE_URL=http://localhost:4173 node scripts/qa-smoke.mjs
// Env: BASE_URL (default http://localhost:3000), OUT (default /workspace/screenshots-v5), CHROME (path to chrome)
import { chromium } from 'playwright-core'
import fs from 'node:fs'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT || '/workspace/screenshots-v5'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
fs.mkdirSync(OUT, { recursive: true })

const logs = []
const problems = []
const results = []
const check = (name, ok, extra = '') => { results.push({ name, ok, extra }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')) }

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await ctx.newPage()
page.on('console', m => {
  const line = '[' + m.type() + '] ' + m.text()
  logs.push(line)
  if (m.type() === 'error' || m.type() === 'warning') problems.push(line)
})
page.on('pageerror', e => { logs.push('[pageerror] ' + e.message); problems.push('[pageerror] ' + e.stack) })
page.on('requestfailed', r => { const l = '[requestfailed] ' + r.url(); logs.push(l); problems.push(l) })
page.on('response', r => { if (r.status() >= 400) { const l = '[http ' + r.status() + '] ' + r.url(); logs.push(l); problems.push(l) } })

const shot = async name => { await page.screenshot({ path: OUT + '/' + name + '.png' }); console.log('  screenshot', name) }
const sleep = ms => page.waitForTimeout(ms)
const ev = fn => page.evaluate(fn)
const active = () => ev(() => window.__rr.scene.getScenes(true).map(s => s.scene.key))
const waitScene = async (key, ms = 8000) => { await page.waitForFunction(k => window.__rr && window.__rr.scene.isActive(k), key, { timeout: ms }) }
const G = () => 'window.__rr.scene.getScene("Game")'

await page.goto(BASE + '/?debug&res=' + (process.env.QA_RES || 1), { waitUntil: 'load' })
await waitScene('Title', 15000)
await sleep(800)
check('boots to Title with one canvas', (await ev(() => document.querySelectorAll('canvas').length)) === 1)
await shot('01-title')

// ---- start the game from the title using the keyboard ----
await page.keyboard.press('Enter')
await waitScene('Game')
await sleep(1200)
await shot('02-gameplay-start')
const info = await page.evaluate(() => {
  const g = window.__rr.scene.getScene('Game')
  const b = g.player.body
  return {
    body: [b.width, b.height], presents: g.presents.countActive(), total: g.totalPresents,
    enemies: g.enemies.countActive(), gravity: g.physics.world.gravity.y, playerY: g.player.y, grounded: b.blocked.down || b.touching.down
  }
})
check('player body is 28x44', info.body[0] === 28 && info.body[1] === 44, JSON.stringify(info.body))
check('player rests on the ground at start', info.grounded, 'y=' + info.playerY.toFixed(1))
check('gravity 800', info.gravity === 800)

// ---- real keyboard: run + jump height ----
const x0 = await ev(() => window.__rr.scene.getScene('Game').player.x)
await page.keyboard.down('ArrowRight'); await sleep(500); await page.keyboard.up('ArrowRight')
const x1 = await ev(() => window.__rr.scene.getScene('Game').player.x)
check('run speed ~200px/s', Math.abs((x1 - x0) / 0.5 - 200) < 40, 'moved ' + (x1 - x0).toFixed(0) + 'px in 0.5s')
await sleep(200)
const groundY = await ev(() => window.__rr.scene.getScene('Game').player.y)
await page.keyboard.press('Space')
let minY = groundY
for (let i = 0; i < 40; i++) { await sleep(25); const y = await ev(() => window.__rr.scene.getScene('Game').player.y); if (y < minY) minY = y }
check('jump peak ~128px', Math.abs((groundY - minY) - 128) < 12, 'peak ' + (groundY - minY).toFixed(1) + 'px')
await sleep(800)

// ---- present collection: stand the player on each present, expect the overlap to fire ----
const collect = await page.evaluate(async () => {
  const g = window.__rr.scene.getScene('Game')
  const out = { total: g.totalPresents, before: g.collected, fell: 0 }
  const list = g.presents.getChildren().filter(p => p.active).map(p => ({ x: p.x, y: p.y }))
  // place the body exactly where a standing player would be: feet on the platform top
  for (let i = 0; i < Math.min(2, list.length); i++) {
    const p = list[i]
    g.player.body.reset(p.x, p.y + 18 - 22 - 20 + 2)
    await new Promise(r => setTimeout(r, 400))
  }
  out.after = g.collected
  return out
})
check('overlap callback collects presents', collect.after - collect.before >= Math.min(2, collect.total), JSON.stringify(collect))
await shot('03-gameplay-collecting')

// ---- presents sit on platforms (static bodies, never move) ----
const rest = await page.evaluate(() => {
  const g = window.__rr.scene.getScene('Game')
  return g.presents.getChildren().filter(p => p.active).every(p => p.body.immovable && !p.body.moves)
})
check('presents are static (no fall-through / no float)', rest)

// ---- pause ----
await page.keyboard.press('Escape'); await sleep(500)
check('Esc opens Pause', (await active()).includes('Pause'), JSON.stringify(await active()))
await shot('04-pause')
await page.keyboard.press('Escape'); await sleep(500)
check('Esc resumes', (await active()).includes('Game') && !(await active()).includes('Pause'))
await page.keyboard.press('p'); await sleep(400)
check('P pauses', (await active()).includes('Pause'))
await page.keyboard.press('p'); await sleep(400)

// ---- level complete ----
await page.evaluate(() => {
  const g = window.__rr.scene.getScene('Game')
  g.presents.getChildren().forEach(p => { if (p.active) { g.player.body.reset(p.x, p.y); g.collectPresent(g.player, p) } })
})
await sleep(1800)
check('Level Complete scene shows', (await active()).includes('LevelComplete'), JSON.stringify(await active()))
await shot('05-level-complete')
const saved = await ev(() => JSON.parse(localStorage.getItem('reindeer-rescue:save:v1')))
check('progress saved (level 2 unlocked)', saved && saved.highestLevel >= 2, JSON.stringify(saved))
await page.keyboard.press('Enter'); await sleep(900)
check('Next level starts level 2', (await ev(() => window.__rr.scene.getScene('Game').levelNum)) === 2)
await sleep(500)

// ---- game over ----
await page.evaluate(() => { const g = window.__rr.scene.getScene('Game'); g.lives = 1; g.invulnUntil = 0; g.damage('enemy') })
await sleep(1500)
check('Game Over scene shows', (await active()).includes('GameOver'), JSON.stringify(await active()))
await shot('06-game-over')
await page.keyboard.press('Enter'); await sleep(900)
check('Try again restarts the level', (await ev(() => window.__rr.scene.getScene('Game').lives)) === 3)

// ---- win screen (last level) ----
await page.evaluate(() => { window.__rr.scene.getScene('Game').scene.start('Game', { level: 25, score: 1234 }) })
await sleep(1200)
await page.evaluate(() => { const g = window.__rr.scene.getScene('Game'); g.presents.getChildren().forEach(p => { if (p.active) g.collectPresent(g.player, p) }) })
await sleep(1800)
check('Win scene after level 25', (await active()).includes('Win'), JSON.stringify(await active()))
await shot('07-win')
await page.keyboard.press('Escape')

// ---- audio: music starts after the first gesture (autoplay unlock), exactly one loop, SFX context running ----
const aud = await page.evaluate(() => {
  const a = window.__rr.audio
  return { hasFile: window.__rr.cache.audio.exists('bgm'), playing: !!(a.music && a.music.isPlaying), locked: window.__rr.sound.locked, sounds: window.__rr.sound.sounds.length, ctx: window.__rr.sound.context && window.__rr.sound.context.state }
})
check('bgm decoded and playing after first input, single instance', aud.hasFile && aud.playing && aud.sounds === 1 && !aud.locked, JSON.stringify(aud))

// ---- enemies: patrol 20s of game time on a level that has snowmen; they must never leave their platform ----
{
  await page.evaluate(() => { window.__rr.scene.stop('Win'); window.__rr.scene.getScene('Game').scene.restart({ level: 13, score: 0 }) })
  await sleep(1200)
  await shot('12-gameplay-enemies')
  const pat = await page.evaluate(async () => {
    const game = window.__rr; game.loop.sleep(); window.__origRender = game.renderer.render; game.renderer.render = () => {}
    const g = game.scene.getScene('Game'); g.invulnUntil = 1e12; g.player.body.reset(60, 100); g.player.setVelocity(0, 0); g.player.body.setAllowGravity(false)
    let now = performance.now(); const STEP = 1000 / 60
    const list = g.enemies.getChildren().filter(e => e.active && e.patrol)
    let worst = 0, off = 0, turns = 0, lastDir = list.map(e => e.patrol.dir)
    for (let i = 0; i < 1500; i++) {
      now += STEP; game.step(now, STEP)
      list.forEach((e, k) => {
        worst = Math.max(worst, Math.max(e.patrol.min - e.x, e.x - e.patrol.max, 0))
        if (e.y > g.level.worldHeight) off++
        if (e.patrol.dir !== lastDir[k]) { turns++; lastDir[k] = e.patrol.dir }
      })
    }
    return { enemies: list.length, overshootPx: worst, fell: off, turns }
  })
  check('enemies patrol and turn at platform edges, none fall off', pat.enemies > 0 && pat.fell === 0 && pat.overshootPx < 6 && pat.turns > 0, JSON.stringify(pat))
  await page.evaluate(() => { window.__rr.renderer.render = window.__origRender; window.__rr.loop.wake() })
}

// ---- mute persistence + reload ----
await page.evaluate(() => { window.__rr.audio.setMuted(true) })
await page.reload({ waitUntil: 'load' })
await waitScene('Title', 15000)
check('mute persisted across reload', await ev(() => window.__rr.audio.muted === true))
check('progress persisted across reload', (await ev(() => JSON.parse(localStorage.getItem('reindeer-rescue:save:v1')).highestLevel)) >= 2)
await page.evaluate(() => { window.__rr.audio.setMuted(false) })
await shot('08-title-after-reload')

// ---- restart-leak soak: 60 restarts of a level, compare counts ----
await page.evaluate(() => window.__rr.scene.start('Game', { level: 20, score: 0 }))
await sleep(1000)
const count = () => page.evaluate(() => {
  const g = window.__rr.scene.getScene('Game')
  return {
    objects: g.children.length, tweens: g.tweens.getTweens().length, textures: Object.keys(window.__rr.textures.list).length,
    gameEvents: window.__rr.events.listenerCount('blur'), bodies: window.__rr.scene.getScene('Game').physics.world.bodies.size,
    heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : -1, sounds: window.__rr.sound.sounds.length
  }
})
const before = await count()
for (let i = 0; i < 60; i++) { await page.evaluate(() => window.__rr.scene.getScene('Game').scene.restart({ level: 20, score: 0 })); await sleep(60) }
await sleep(500)
const after = await count()
console.log('  soak before', JSON.stringify(before)); console.log('  soak after ', JSON.stringify(after))
check('no leaked objects/tweens/listeners/sounds after 60 restarts',
  after.objects === before.objects && after.tweens <= before.tweens + 3 && after.textures === before.textures && after.gameEvents <= before.gameEvents && after.sounds === before.sounds && after.bodies === before.bodies)
check('only one game instance / canvas', (await ev(() => document.querySelectorAll('canvas').length)) === 1)

// ---- FPS over 3s of gameplay ----
const fps = await page.evaluate(() => new Promise(res => { const g = window.__rr; let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(f); else res(n / 3) }; requestAnimationFrame(f) }))
console.log('  rAF rate (software GL, headless): ' + fps.toFixed(0) + ' fps')
// CPU cost of one full game step (update + physics + render submission), the number that matters for 60fps
const stepMs = await page.evaluate(() => {
  const g = window.__rr
  for (let i = 0; i < 30; i++) g.step(performance.now(), 16.6)
  const t0 = performance.now()
  for (let i = 0; i < 300; i++) g.step(performance.now(), 16.6)
  return (performance.now() - t0) / 300
})
console.log('  game.step cost: ' + stepMs.toFixed(2) + ' ms/frame (budget 16.6)')
check('frame CPU cost well inside 60fps budget', stepMs < 8, stepMs.toFixed(2) + 'ms')

// ---- responsive: resize + portrait ----
for (const [w, h, name] of [[390, 844, '09-portrait-phone'], [844, 390, '10-landscape-phone'], [1920, 1080, '11-desktop-1080p']]) {
  await page.setViewportSize({ width: w, height: h }); await sleep(600)
  const sz = await ev(() => { const c = document.querySelector('canvas').getBoundingClientRect(); return { w: c.width, h: c.height, x: c.x, y: c.y } })
  check('canvas keeps 16:9 and is centred at ' + w + 'x' + h, Math.abs(sz.w / sz.h - 16 / 9) < 0.02 && sz.w <= w + 1 && sz.h <= h + 1, JSON.stringify(sz))
  await shot(name)
}

// ---- touch device: on-screen controls exist and work ----
await ctx.close() // free the CPU: software GL is slow with two live pages
{
  const tctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  const tp = await tctx.newPage()
  tp.on('console', m => { logs.push('[touch ' + m.type() + '] ' + m.text()); if (m.type() === 'error' || m.type() === 'warning') problems.push('[touch ' + m.type() + '] ' + m.text()) })
  tp.on('pageerror', e => problems.push('[touch pageerror] ' + e.message))
  await tp.goto(BASE + '/?debug&res=' + (process.env.QA_RES || 1), { waitUntil: 'load' })
  await tp.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 15000 })
  const sc = await tp.evaluate(() => { const c = document.querySelector('canvas').getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height } })
  const toPage = (gx, gy) => ({ x: sc.x + gx / 960 * sc.w, y: sc.y + gy / 540 * sc.h })
  let pt = toPage(480, 200); await tp.touchscreen.tap(pt.x, pt.y) // Play button
  await tp.waitForFunction(() => window.__rr.scene.isActive('Game'), null, { timeout: 8000 })
  await tp.waitForTimeout(1200)
  const t0 = await tp.evaluate(() => window.__rr.scene.getScene('Game').player.x)
  // hold the right button using a real touch (CDP) for 600ms
  const cdp = await tctx.newCDPSession(tp)
  pt = toPage(210, 540 - 70)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] })
  await tp.waitForTimeout(600)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const t1 = await tp.evaluate(() => window.__rr.scene.getScene('Game').player.x)
  check('touch: right button moves the reindeer', t1 - t0 > 60, 'moved ' + (t1 - t0).toFixed(0) + 'px')
  // headless software GL can run well under 20 fps when the box is busy, so give the jump up to 3 real touches
  let best = 0
  for (let attempt = 0; attempt < 3 && best <= 60; attempt++) {
    // jump from the open start area (the first platform hangs just above the run-up, so jumping under it would bump the head)
    await tp.evaluate(() => { const g = window.__rr.scene.getScene('Game'); g.player.body.reset(g.level.startX, g.level.startY); g.player.setVelocity(0, 0) })
    await tp.waitForTimeout(700) // settle
    const y0 = await tp.evaluate(() => window.__rr.scene.getScene('Game').player.y)
    pt = toPage(960 - 90, 540 - 76)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y, id: 2 }] })
    await tp.waitForTimeout(120)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    let top = y0
    for (let i = 0; i < 40; i++) { await tp.waitForTimeout(20); const y = await tp.evaluate(() => window.__rr.scene.getScene('Game').player.y); top = Math.min(top, y) }
    best = Math.max(best, y0 - top)
  }
  const y0 = 0, top = -best
  check('touch: jump button jumps', y0 - top > 60, 'peak ' + (y0 - top).toFixed(0) + 'px')
  await tp.screenshot({ path: OUT + '/13-touch-controls.png' }); console.log('  screenshot 13-touch-controls')
  await tctx.close()
}

await browser.close()
fs.writeFileSync(OUT + '/console.log', logs.join('\n') + '\n')
console.log('\nconsole lines: ' + logs.length + ', errors/warnings/failed requests: ' + problems.length)
problems.forEach(p => console.log('  ' + p))
check('zero console errors or warnings', problems.length === 0)
const failed = results.filter(r => !r.ok)
console.log(failed.length ? '\n' + failed.length + ' CHECK(S) FAILED' : '\nALL CHECKS PASSED')
process.exit(failed.length ? 1 : 0)
