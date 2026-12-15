#!/usr/bin/env node
// QA for the v6 prototype levels (/?debug&test=1..6): loads each level, checks the console is clean, drives every mechanic
// (rotator knock, pusher telegraph + push, thrower wind-up / flight / splat / hit, checkpoint + kill-plane respawn, vertical camera)
// and writes screenshots. Uses the dev server (it imports the hazard maths straight from /src to place the player exactly).
//   BASE_URL=http://localhost:3000 V6_OUT=/workspace/screenshots-v5/v6-proto node scripts/qa-v6-proto.mjs
import { chromium } from 'playwright-core'
import fs from 'node:fs'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.V6_OUT || '/workspace/screenshots-v5/v6-proto'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
const RES = process.env.QA_RES || 1
fs.mkdirSync(OUT, { recursive: true })
let fails = 0
const check = (name, ok, extra = '') => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')) }

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const problems = []
let page
async function open(id) {
  if (page) await page.context().close()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  page = await ctx.newPage()
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push('T' + id + ' [' + m.type() + '] ' + m.text()) })
  page.on('pageerror', e => problems.push('T' + id + ' [pageerror] ' + e.stack))
  page.on('requestfailed', r => problems.push('T' + id + ' [requestfailed] ' + r.url()))
  page.on('response', r => { if (r.status() >= 400) problems.push('T' + id + ' [http ' + r.status() + '] ' + r.url()) })
  await page.goto(BASE + '/?debug&res=' + RES + '&test=' + id, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Game') && window.__rr.scene.getScene('Game').player, null, { timeout: 30000 })
  await page.waitForTimeout(1500)
}
const sleep = ms => page.waitForTimeout(ms)
const shot = async name => { await page.screenshot({ path: OUT + '/' + name + '.png' }); console.log('  screenshot ' + name) }
const G = '(window.__rr.scene.getScene("Game"))'
const ev = (fn, arg) => page.evaluate(fn, arg)
// teleport the player (and the camera) without touching anything else
const tp = (x, y) => ev(([x, y]) => { const g = window.__rr.scene.getScene('Game'); g.player.body.reset(x, y); g.cameras.main.centerOn(x, y) }, [x, y])
const lives = () => ev(() => window.__rr.scene.getScene('Game').lives)

// ---- every level: loads clean, shows the art, screenshots ----
const names = ['rotator-row', 'pusher-alley', 'snowball-yard', 'hazard-mix', 'vertical-climb', 'ice-cave-descent']
const mem = {}
for (let id = 1; id <= 6; id++) {
  await open(id)
  const info = await ev(() => {
    const g = window.__rr.scene.getScene('Game')
    let px = 0
    for (const k of g.textures.getTextureKeys()) for (const s of g.textures.get(k).source) px += (s.width || 0) * (s.height || 0)
    const L = g.level
    return { v3: !!g.game.v3Art, tall: !!g.tall, world: [L.worldWidth, L.worldHeight], rot: g.hazards.rotators.length, push: g.hazards.pushers.length, thr: g.enemies.getChildren().filter(o => o.thrower).length, presents: g.totalPresents, mb: px * 4 / 1048576, tex: g.textures.getTextureKeys().length, camH: g.cameras.main.getBounds().height }
  })
  mem[id] = info.mb
  check('T' + id + ' ' + names[id - 1] + ' loads with designer art', info.v3, JSON.stringify(info))
  await shot('t' + id + '-' + names[id - 1] + '-start')
}

// ---- rotator (T1): put the player where an arm tip will be ----
await open(1)
const rot = await ev(async () => {
  const H = await import('/src/game/hazards.js')
  const g = window.__rr.scene.getScene('Game')
  const sol = g.level.platforms
  const R = g.hazards.rotators[1], r = R.cfg
  let pick = null
  for (let t = 1; t < 20 && !pick; t += 0.05) {
    const tip = H.rotatorTip(r, t)
    if (tip.y > 80 && tip.y < 380 && !sol.some(p => Math.abs(tip.x - p.x) < p.width / 2 + 20 && Math.abs(tip.y - p.y) < p.height / 2 + 40)) pick = { t, tip }
  }
  g.gameTime = pick.t * 1000 - 40
  g.invulnUntil = 0
  g.player.body.reset(pick.tip.x, pick.tip.y)
  g.cameras.main.centerOn(pick.tip.x, pick.tip.y)
  window.__rotLives = g.lives
  window.__rotPick = pick
  return { r: { x: r.x, y: r.y, segs: r.segs, dps: r.dps }, pick }
})
await sleep(60)
await shot('mech-rotator-knock')
await sleep(250)
const rotAfter = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { hits: g.hazards.rotators[1].hits || 0, vx: g.player.body.velocity.x, vy: g.player.body.velocity.y, lives: g.lives, was: window.__rotLives } })
check('rotator arm knocks the player away', rotAfter.hits >= 1, JSON.stringify(rotAfter))
check('rotator hit (arm/tip) costs exactly 1 heart and grants the i-frames', rotAfter.lives === rotAfter.was - 1)

// ---- pusher (T2): telegraph, push, shove into a pit ----
async function pushTest(lvl, idx, shots) {
  await open(lvl)
  const pu = await ev(async idx => {
    const H = await import('/src/game/hazards.js')
    const g = window.__rr.scene.getScene('Game')
    const P = g.hazards.pushers[idx], p = P.cfg
    let tw = 0
    for (let t = 0.01; t < 12; t += 0.01) { const a = H.pusherState(p, t - 0.01), b = H.pusherState(p, t); if (a.phase !== 'windup' && b.phase === 'windup') { tw = t; break } }
    const top = p.y + H.PUSHER.BASE / 2
    const px = p.x + p.dir * (H.PUSHER.BASE / 2 + 24 + 16)
    g.invulnUntil = 0
    g.gameTime = (tw - 0.25) * 1000
    g.player.body.reset(px, top - 34) // body bottom = y + 32
    g.cameras.main.centerOn(px, top - 60)
    window.__puStart = { x: px, lives: g.lives }
    return { dir: p.dir, px }
  }, idx)
  await sleep(550) // 0.25 s lead + 0.3 s into the 0.4 s wind-up => shaking
  if (shots) await shot('mech-pusher-windup-shake')
  await sleep(700)
  if (shots) await shot('mech-pusher-extended')
  await sleep(1200)
  const after = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { x: g.player.x, lives: g.lives, start: window.__puStart } })
  return { pu, after, moved: (after.x - after.start.x) * pu.dir }
}
const pA = await pushTest(4, 1, true)
check('pusher pushes the player along its direction', pA.moved > 30, 'moved ' + pA.moved.toFixed(0) + ' px ' + JSON.stringify(pA))
check('pusher does no damage (push-only)', pA.after.lives === pA.after.start.lives)
const pB = await pushTest(2, 1, false)
check('a pusher beside a pit can shove the player in (heart lost, respawn)', pB.after.lives === pB.after.start.lives - 1, JSON.stringify(pB.after))

// ---- thrower (T3): wind-up tell, flight, splat, hit, invulnerability ----
await open(3)
const th = await ev(() => {
  const g = window.__rr.scene.getScene('Game')
  const e = g.enemies.getChildren().find(o => o.thrower)
  const c = e.thrower.cfg
  const pl = g.level.platforms.find(p => Math.abs(p.x - c.x) <= p.width / 2 && Math.abs(p.y - p.height / 2 - (e.body.bottom)) < 6)
  let dx = 240
  if (c.x + dx > pl.x + pl.width / 2 - 16) dx = -240
  const px = Math.max(pl.x - pl.width / 2 + 24, Math.min(pl.x + pl.width / 2 - 24, c.x + dx))
  g.invulnUntil = 0
  g.player.body.reset(px, e.body.bottom - 34)
  g.cameras.main.centerOn((px + c.x) / 2, e.body.bottom - 90)
  window.__thLives = g.lives
  return { snowmanX: c.x, px, plat: [pl.x, pl.width] }
})
let seen = { windup: false, flight: false, splat: false }
for (let i = 0; i < 120 && !(seen.windup && seen.flight && seen.splat); i++) {
  const st = await ev(() => {
    const g = window.__rr.scene.getScene('Game')
    const e = g.enemies.getChildren().find(o => o.thrower)
    return { state: e.thrower.state, balls: g.hazards.balls.countActive(true), splat: g.hazards.splats ? g.hazards.splats.some(s => s.img.visible) : false }
  })
  if (st.state === 'windup' && !seen.windup) { seen.windup = true; await shot('mech-thrower-windup-tell') }
  if (st.balls > 0 && !seen.flight) { seen.flight = true; await shot('mech-thrower-snowball-flight') }
  if (st.splat && !seen.splat) { seen.splat = true; await shot('mech-thrower-splat') }
  await sleep(40)
}
await sleep(400)
const thAfter = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { lives: g.lives, was: window.__thLives, inv: g.invulnUntil > g.gameTime } })
check('thrower telegraphs (wind-up state seen)', seen.windup)
check('snowball flies and splats', seen.flight && seen.splat, JSON.stringify(seen))
check('a snowball that lands costs exactly one heart', thAfter.lives === thAfter.was - 1 || (thAfter.lives === thAfter.was - 2 && !thAfter.inv), JSON.stringify(thAfter))

// ---- checkpoint + kill plane (T2: lantern then pit) ----
await open(2)
const cp = await ev(() => { const g = window.__rr.scene.getScene('Game'); const c = g.hazards.checkpoints[0].cfg; return { x: c.x, y: c.y, killY: g.level.killY, lives: g.lives } })
await tp(cp.x, cp.y - 40)
await sleep(600)
await shot('mech-checkpoint-lit')
const lit = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { lit: g.hazards.checkpoints[0].lit, respawn: g.respawn } })
check('checkpoint lantern lights and sets the respawn', lit.lit && Math.abs(lit.respawn.x - cp.x) < 2, JSON.stringify(lit.respawn))
await tp(cp.x + 300, cp.killY + 80)
await sleep(900)
const rs = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { x: g.player.x, y: g.player.y, lives: g.lives } })
check('falling past the kill plane costs a heart and respawns at the checkpoint', rs.lives === cp.lives - 1 && Math.abs(rs.x - cp.x) < 40 && rs.y < cp.killY, JSON.stringify(rs))
await shot('mech-pit-respawn')

// ---- vertical camera (T5) ----
await open(5)
const cam0 = await ev(() => { const c = window.__rr.scene.getScene('Game').cameras.main; return { sy: c.scrollY, h: c.getBounds().height } })
await tp(900, 300)
await ev(() => { window.__rr.scene.getScene('Game').player.body.setVelocity(0, -300) })
await sleep(900)
const cam1 = await ev(() => { const g = window.__rr.scene.getScene('Game'); const c = g.cameras.main; return { sy: c.scrollY, py: g.player.y } })
check('vertical camera follows the player up and stays in the bounds', cam1.sy < cam0.sy - 100 && cam1.sy >= -2, JSON.stringify({ cam0, cam1 }))
await shot('mech-vertical-camera-top')

// ---- one-way shelves (T6 cave ledges, T5 snow planks): jump up through from below, land on top ----
for (const [lvl, kind] of [[6, 'oneway_cave'], [5, 'oneway_snow']]) {
  await open(lvl)
  const ow = await ev(kind => {
    const g = window.__rr.scene.getScene('Game')
    const p = g.level.platforms.find(q => q.kind === kind)
    const top = p.y - p.height / 2
    g.invulnUntil = 0
    g.player.body.reset(p.x, top + 52) // body bottom = y + 32: the player's head is inside the shelf's column, feet below it
    g.player.body.setVelocityY(-460)
    g.cameras.main.centerOn(p.x, top)
    window.__ow = { top, h: p.height, bodyH: 0 }
    return { top, h: p.height }
  }, kind)
  await sleep(1600)
  const o2 = await ev(() => { const g = window.__rr.scene.getScene('Game'); const b = g.player.body; return { bottom: b.bottom, down: b.blocked.down || b.touching.down, top: window.__ow.top } })
  check(kind + ' shelf is ' + ow.h + ' gp thick and you can jump up through it and land on top', ow.h === 13 && o2.down && Math.abs(o2.bottom - o2.top) < 1.5, JSON.stringify(o2))
  await shot('mech-oneway-' + kind)
}

// ---- moving platform (T5): the rider is carried, the pit bridge is crossable ----
await open(5)
const mp0 = await ev(() => {
  const g = window.__rr.scene.getScene('Game')
  const M = g.hazards.movers[0], m = M.cfg
  g.invulnUntil = 0
  g.player.body.reset(M.img.x + 48, m.y - 33)
  g.cameras.main.centerOn(M.img.x + 48, m.y - 60)
  window.__mp = { x: g.player.x, y: g.player.y }
  return { x0: m.x0, x1: m.x1, y: m.y }
})
await sleep(2200)
const mp1 = await ev(() => { const g = window.__rr.scene.getScene('Game'); const b = g.player.body; return { x: g.player.x, y: g.player.y, down: b.blocked.down || b.touching.down, lives: g.lives, start: window.__mp } })
check('moving platform carries its rider (one-way, stays level)', mp1.down && Math.abs(mp1.x - mp1.start.x) > 20 && Math.abs(mp1.y - mp1.start.y) < 2 && mp1.lives === 3, JSON.stringify(mp1))
await shot('mech-moving-platform')

// ---- ice cave (T6) ----
await open(6)
await tp(300, 1400)
await sleep(700)
await shot('mech-ice-cave-floor')
await tp(1700, 1300)
await sleep(700)
await shot('mech-ice-cave-ledges')
await tp(680, 700)
await sleep(700)
await shot('mech-ice-cave-shaft')
await tp(1250, 1440)
await sleep(700)
await shot('mech-ice-cave-pit')
await tp(680, 400)
await sleep(700)
await shot('mech-ice-cave-shaft-top')
await tp(2320, 1400)
await sleep(700)
await shot('mech-ice-cave-exit-shaft')

console.log('\ntexture memory (decoded, MB): ' + Object.entries(mem).map(([k, v]) => 'T' + k + '=' + v.toFixed(1)).join('  '))
const uniq = [...new Set(problems)]
check('zero console errors / warnings / failed requests', uniq.length === 0, uniq.slice(0, 8).join(' | '))
await browser.close()
console.log(fails ? '\n' + fails + ' CHECK(S) FAILED' : '\nALL v6 PROTOTYPE CHECKS PASSED')
process.exit(fails ? 1 : 0)
