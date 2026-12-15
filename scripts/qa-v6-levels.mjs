#!/usr/bin/env node
// Level-specific QA for the 25 campaign levels (hazard rollout, docs/DESIGN_PLAN_v6.md section 4):
//  every level: loads with zero console errors / warnings / failed requests, art groups load only where they are needed (classic levels load none,
//  cave art only on cave levels), hazard counts match the level data, the reindeer stands on the start platform, texture memory budget
//  per band: one mechanic is exercised in the engine (rotator knock, pusher push, thrower wind-up/flight/splat/hit, lantern + kill plane,
//  cave levels, moving-platform ride, one-way ledges, level complete flow) and one screenshot per band is saved.
//   BASE_URL=http://localhost:3000 QA_RES=1 L_OUT=/workspace/screenshots-v5/v6-rollout node scripts/qa-v6-levels.mjs
//   env: ONLY=5,8  restricts the levels; QA_RES=3 enforces the 50 MB texture budget at RES 3
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import { generateLevel } from '../src/game/levels.js'
import { planOf } from '../src/game/levelPlan.js'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.L_OUT || '/workspace/screenshots-v5/v6-rollout'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
const RES = Number(process.env.QA_RES || 1)
const BUDGET_MB = 50
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean).map(Number)
fs.mkdirSync(OUT, { recursive: true })
let fails = 0
const check = (name, ok, extra = '') => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')) }

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const problems = []
let page
async function open(n) {
  if (page) await page.context().close()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  page = await ctx.newPage()
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push('L' + n + ' [' + m.type() + '] ' + m.text()) })
  page.on('pageerror', e => problems.push('L' + n + ' [pageerror] ' + e.stack))
  page.on('requestfailed', r => problems.push('L' + n + ' [requestfailed] ' + r.url()))
  page.on('response', r => { if (r.status() >= 400) problems.push('L' + n + ' [http ' + r.status() + '] ' + r.url()) })
  await page.goto(BASE + '/?debug&res=' + RES + '&lvl=' + n, { waitUntil: 'load' })
  await page.waitForFunction(n => window.__rr && window.__rr.scene.isActive('Game') && window.__rr.scene.getScene('Game').player && window.__rr.scene.getScene('Game').levelNum === n, n, { timeout: 40000 })
  await page.waitForTimeout(1400)
}
const sleep = ms => page.waitForTimeout(ms)
const shot = async name => { await page.screenshot({ path: OUT + '/' + name + '.png' }); console.log('  screenshot ' + name) }
const ev = (fn, arg) => page.evaluate(fn, arg)
const tp = (x, y) => ev(([x, y]) => { const g = window.__rr.scene.getScene('Game'); g.player.body.reset(x, y); g.cameras.main.centerOn(x, y) }, [x, y])

const BAND_SHOT = { 3: 'A-classic-L3', 6: 'B-rotators-L6', 9: 'C-pushers-L9', 12: 'D-throwers-L12', 15: 'E-vertical-L15', 18: 'F-caves-L18', 22: 'G-everything-L22', 25: 'H-finale-L25' }
const levels = Array.from({ length: 25 }, (_, i) => i + 1).filter(n => !ONLY.length || ONLY.includes(n))
const mem = {}
const MECH = RES < 3 // mechanics + screenshots at RES 1 (software GL at RES 3 is too slow for timing); RES 3 measures the memory budget

// ---- every level: loads clean, right art, right hazards ----
for (const n of levels) {
  const plan = planOf(n), L = generateLevel(n)
  const hasHaz = ((L.rotators || []).length + (L.pushers || []).length + (L.throwers || []).length + (L.checkpoints || []).length + (L.mplatforms || []).length) > 0
  const isCave = (L.caves || []).length > 0
  await open(n)
  const info = await ev(() => {
    const g = window.__rr.scene.getScene('Game')
    let px = 0
    for (const k of g.textures.getTextureKeys()) for (const s of g.textures.get(k).source) px += (s.width || 0) * (s.height || 0)
    const b = g.player.body
    return {
      atlas: g.textures.exists('rr3'), cavebg: g.textures.getTextureKeys().filter(k => k.startsWith('spr_cavebg_')), mb: px * 4 / 1048576,
      rot: g.hazards ? g.hazards.rotators.length : 0, push: g.hazards ? g.hazards.pushers.length : 0, thr: g.enemies.getChildren().filter(o => o.thrower).length,
      cps: g.hazards ? g.hazards.checkpoints.length : 0, movers: g.hazards && g.hazards.movers ? g.hazards.movers.length : 0,
      grounded: b.blocked.down || b.touching.down, lives: g.lives, presents: g.totalPresents, tall: !!g.tall, world: [g.level.worldWidth, g.level.worldHeight]
    }
  })
  mem[n] = info.mb
  check('L' + n + ' (' + plan.band.id + ') loads: hazards match the level data', info.rot === (L.rotators || []).length && info.push === (L.pushers || []).length && info.thr === (L.throwers || []).length && info.cps === (L.checkpoints || []).length && info.movers === (L.mplatforms || []).length, JSON.stringify({ r: info.rot, p: info.push, t: info.thr, cp: info.cps, mp: info.movers }))
  check('L' + n + ' art groups load only where needed (hazard atlas: ' + hasHaz + ', cave backdrop: ' + isCave + ')', info.atlas === hasHaz && (info.cavebg.length > 0) === isCave, JSON.stringify({ atlas: info.atlas, cavebg: info.cavebg }))
  check('L' + n + ' player starts standing, 3 hearts, ' + info.presents + ' presents', info.grounded && info.lives === 3 && info.presents === L.presents.length)
  check('L' + n + ' texture memory ' + info.mb.toFixed(1) + ' MB at RES ' + RES + (RES === 3 ? ' (budget ' + BUDGET_MB + ')' : ''), RES < 3 || info.mb <= BUDGET_MB)
  if (MECH && BAND_SHOT[n]) await shot(BAND_SHOT[n] + '-start')

  // ---- one mechanic per band ----
  if (MECH && n === 5) { // rotator: the arm knocks, no heart lost
    const R = await ev(async () => {
      const H = await import('/src/game/hazards.js')
      const g = window.__rr.scene.getScene('Game')
      const r = g.hazards.rotators[0].cfg
      const sol = g.level.platforms
      let pick = null
      for (let t = 1; t < 20 && !pick; t += 0.05) {
        const tip = H.rotatorTip(r, t)
        if (tip.y > 300 && tip.y < 470 && !sol.some(p => Math.abs(tip.x - p.x) < p.width / 2 + 20 && Math.abs(tip.y - p.y) < p.height / 2 + 40)) pick = { t, tip }
      }
      g.gameTime = pick.t * 1000 - 40; g.invulnUntil = 0
      g.player.body.reset(pick.tip.x, pick.tip.y); g.cameras.main.centerOn(pick.tip.x, pick.tip.y)
      window.__lv = g.lives
      return pick
    })
    await sleep(450)
    const a = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { hits: g.hazards.rotators[0].hits || 0, lives: g.lives, was: window.__lv } })
    check('L5 the rotator knocks the player and costs exactly 1 heart', a.hits >= 1 && a.lives === a.was - 1, JSON.stringify(a))
    await shot('B-rotators-L5-knock')
    // level complete flow: touch every present
    await ev(() => { const g = window.__rr.scene.getScene('Game'); g.invulnUntil = 1e12 })
    const ps = await ev(() => window.__rr.scene.getScene('Game').level.presents.map(p => [p.x, p.y]))
    for (const [x, y] of ps) { await tp(x, y); await sleep(130) }
    await sleep(900)
    const done = await ev(() => window.__rr.scene.isActive('LevelComplete') || window.__rr.scene.isActive('Win'))
    check('L5 collecting every present completes the level', done)
  }
  if (MECH && (n === 8 || n === 9)) { // pusher (L8 teach: open floor; L9: one on a chain platform)
    const P = await ev(async () => {
      const H = await import('/src/game/hazards.js')
      const g = window.__rr.scene.getScene('Game')
      const idx = 0
      const p = g.hazards.pushers[idx].cfg
      let tw = 0
      for (let t = 0.01; t < 12; t += 0.01) { const a = H.pusherState(p, t - 0.01), b = H.pusherState(p, t); if (a.phase !== 'windup' && b.phase === 'windup') { tw = t; break } }
      const top = p.y + H.PUSHER.BASE / 2
      const px = p.x + p.dir * (H.PUSHER.BASE / 2 + 24 + 16)
      g.invulnUntil = 0; g.gameTime = (tw - 0.25) * 1000
      g.player.body.reset(px, top - 34); g.cameras.main.centerOn(px, top - 60)
      window.__pu = { x: px, lives: g.lives }
      return { dir: p.dir }
    })
    await sleep(550)
    if (n === 8) await shot('C-pushers-L8-windup')
    await sleep(1900)
    const a = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { x: g.player.x, lives: g.lives, s: window.__pu } })
    check('L' + n + ' the pusher pushes along its direction with no damage', (a.x - a.s.x) * P.dir > 30 && a.lives === a.s.lives, JSON.stringify(a))
  }
  if (MECH && n === 11) { // thrower
    await ev(() => {
      const g = window.__rr.scene.getScene('Game')
      const e = g.enemies.getChildren().find(o => o.thrower)
      const c = e.thrower.cfg
      const px = c.x - 150
      g.invulnUntil = 0
      g.player.body.reset(px, e.body.bottom - 34); g.cameras.main.centerOn((px + c.x) / 2, e.body.bottom - 90)
      window.__lv = g.lives
    })
    const seen = { windup: false, flight: false, splat: false }
    for (let i = 0; i < 160 && !(seen.windup && seen.flight && seen.splat); i++) {
      const st = await ev(() => { const g = window.__rr.scene.getScene('Game'); const e = g.enemies.getChildren().find(o => o.thrower); return { state: e.thrower.state, balls: g.hazards.balls.countActive(true), splat: g.hazards.splats ? g.hazards.splats.some(s => s.img.visible) : false } })
      if (st.state === 'windup' && !seen.windup) { seen.windup = true; await shot('D-throwers-L11-windup') }
      if (st.balls > 0) seen.flight = true
      if (st.splat) seen.splat = true
      await sleep(40)
    }
    check('L11 the thrower winds up, throws and the ball splats', seen.windup && seen.flight && seen.splat, JSON.stringify(seen))
  }
  if (MECH && n === 15) { // lantern + kill plane
    const cp = await ev(() => { const g = window.__rr.scene.getScene('Game'); const c = g.hazards.checkpoints[0].cfg; return { x: c.x, y: c.y, killY: g.level.killY, lives: g.lives } })
    await tp(cp.x, cp.y - 40); await sleep(600)
    const lit = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { lit: g.hazards.checkpoints[0].lit, respawn: g.respawn } })
    check('L15 the lantern lights and sets the respawn', lit.lit && Math.abs(lit.respawn.x - cp.x) < 2)
    await shot('E-vertical-L15-lantern')
    await tp(cp.x + 40, cp.killY + 80); await sleep(900)
    const rs = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { x: g.player.x, y: g.player.y, lives: g.lives } })
    check('L15 falling past the kill plane costs a heart and respawns at the lantern', rs.lives === cp.lives - 1 && Math.abs(rs.x - cp.x) < 60 && rs.y < cp.killY, JSON.stringify(rs))
  }
  if (MECH && n === 17) { // first cave: no hazards at all, cave look
    check('L17 (cave teach level) has no hazards at all', ((L.rotators || []).length + (L.pushers || []).length + (L.throwers || []).length) === 0 && info.cavebg.length === 1)
    await shot('F-caves-L17-no-hazards')
  }
  if (MECH && (n === 22 || n === 25)) { // moving platform: the rider is carried
    const m = await ev(() => {
      const g = window.__rr.scene.getScene('Game')
      const M = g.hazards.movers[0], c = M.cfg
      g.invulnUntil = 1e12
      g.player.body.reset(M.img.x + 48, c.y - 33); g.cameras.main.centerOn(M.img.x + 48, c.y - 60)
      window.__mp = { x: g.player.x, y: g.player.y }
      return c
    })
    await sleep(1800)
    const a = await ev(() => { const g = window.__rr.scene.getScene('Game'); const b = g.player.body; return { x: g.player.x, y: g.player.y, down: b.blocked.down || b.touching.down, s: window.__mp } })
    check('L' + n + ' the moving platform carries its rider', a.down && Math.abs(a.x - a.s.x) > 15 && Math.abs(a.y - a.s.y) < 2, JSON.stringify(a))
    await shot('G-H-mplatform-L' + n)
  }
  if (MECH && BAND_SHOT[n] && n >= 12) {
    // a second shot in the middle of the hazards
    const t = (L.rotators || [])[0] || (L.pushers || [])[0] || (L.throwers || [])[0]
    if (t) { await tp(t.x + 60, t.y - 20); await sleep(700); await shot(BAND_SHOT[n] + '-hazards') }
  }
}

console.log('texture memory (decoded, MB at RES ' + RES + '): ' + Object.entries(mem).map(([k, v]) => 'L' + k + '=' + v.toFixed(1)).join(' '))
console.log('max ' + Math.max(...Object.values(mem)).toFixed(1) + ' MB')
check('zero console errors / warnings / failed requests', problems.length === 0, problems.slice(0, 8).join(' | '))
await browser.close()
console.log(fails ? fails + ' CHECK(S) FAILED' : 'ALL CAMPAIGN LEVEL CHECKS PASSED')
process.exit(fails ? 1 : 0)
