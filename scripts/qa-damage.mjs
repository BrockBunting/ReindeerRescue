#!/usr/bin/env node
// Damage audit QA (docs/DESIGN_PLAN_v6.md section 2.7): every source is triggered inside the real engine and must cost EXACTLY 1 heart through the one
// shared GameScene.damage(), a second hit inside the shared 1.5 s i-frames must cost nothing, pits always cost 1 (even while invulnerable), pushers cost 0,
// stomping is safe and 0 hearts is Game Over.   (dev server; uses the prototype levels /?debug&test=N)
//   BASE_URL=http://localhost:3000 node scripts/qa-damage.mjs
import { chromium } from 'playwright-core'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
let fails = 0
const check = (name, ok, extra = '') => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')) }
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const problems = []
let page
async function open(id) {
  if (page) await page.context().close()
  page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push('T' + id + ' [' + m.type() + '] ' + m.text()) })
  page.on('pageerror', e => problems.push('T' + id + ' [pageerror] ' + e.stack))
  await page.goto(BASE + '/?debug&res=1&test=' + id, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Game') && window.__rr.scene.getScene('Game').player, null, { timeout: 30000 })
  await page.waitForTimeout(1500)
}
const sleep = ms => page.waitForTimeout(ms)
const ev = (fn, arg) => page.evaluate(fn, arg)
const state = () => ev(() => { const g = window.__rr.scene.getScene('Game'); return { lives: g.lives, inv: g.invulnUntil > g.gameTime, x: g.player.x, y: g.player.y, over: g.state } })
const fresh = () => ev(() => { const g = window.__rr.scene.getScene('Game'); g.lives = 3; g.invulnUntil = 0; g.airIncident = false; g.updateHud() })

// 1. rotator arm / tip (T1): knock + 1 heart, then the i-frames block the next sweep (the knock still applies)
await open(1)
await ev(async () => {
  const H = await import('/src/game/hazards.js')
  const g = window.__rr.scene.getScene('Game')
  const r = g.hazards.rotators[1].cfg
  const sol = g.level.platforms
  let pick = null
  for (let t = 1; t < 20 && !pick; t += 0.05) { const tip = H.rotatorTip(r, t); if (tip.y > 80 && tip.y < 380 && !sol.some(p => Math.abs(tip.x - p.x) < p.width / 2 + 20 && Math.abs(tip.y - p.y) < p.height / 2 + 40)) pick = { t, tip } }
  window.__rot = { r, pick }
  g.lives = 3; g.invulnUntil = 0
  g.gameTime = pick.t * 1000 - 40
  g.player.body.reset(pick.tip.x, pick.tip.y); g.cameras.main.centerOn(pick.tip.x, pick.tip.y)
})
await sleep(400)
let s = await state()
check('rotator arm/tip costs exactly 1 heart', s.lives === 2, JSON.stringify(s))
check('rotator hit grants the 1.5 s i-frames', s.inv)
// a second contact after the 0.6 s rotator cooldown but inside the i-frames: knocked again, no heart
const hits0 = await ev(() => window.__rr.scene.getScene('Game').hazards.rotators[1].hits)
await ev(async () => {
  const H = await import('/src/game/hazards.js')
  const g = window.__rr.scene.getScene('Game')
  const { r } = window.__rot
  g.hazards.rotators[1].cool = 0
  const t = g.gameTime / 1000 + 0.02
  const tip = H.rotatorTip(r, t)
  g.player.body.reset(tip.x, tip.y)
})
await sleep(120)
const hits1 = await ev(() => window.__rr.scene.getScene('Game').hazards.rotators[1].hits)
s = await state()
check('a second rotator contact inside the i-frames is knocked but costs nothing', hits1 > hits0 && s.lives === 2, 'hits ' + hits0 + '->' + hits1 + ' ' + JSON.stringify(s))

// 2. snowman contact: patrol snowman (T2) and thrower snowman (T3): 1 heart, i-frames block the second touch, stomping is safe
for (const [id, label, pick] of [[2, 'patrol snowman', "g.enemies.getChildren().find(o => !o.thrower)"], [3, 'thrower snowman', "g.enemies.getChildren().find(o => o.thrower)"]]) {
  await open(id)
  await fresh()
  await ev(pick => {
    const g = window.__rr.scene.getScene('Game')
    const e = eval(pick)
    window.__en = e
    g.player.body.reset(e.x - 20, e.body.bottom - 34) // side contact, not falling
    g.player.setVelocity(0, 0)
  }, pick)
  await sleep(250)
  s = await state()
  check(label + ' touched without stomping costs exactly 1 heart', s.lives === 2, JSON.stringify(s))
  await ev(() => { const g = window.__rr.scene.getScene('Game'); const e = window.__en; g.player.body.reset(e.x - 14, e.body.bottom - 34); g.player.setVelocity(0, 0) })
  await sleep(250)
  s = await state()
  check(label + ': a second touch inside the i-frames costs nothing', s.lives === 2, JSON.stringify(s))
  await fresh()
  await ev(() => { const g = window.__rr.scene.getScene('Game'); const e = window.__en; g.player.body.reset(e.x, e.body.top - 60); g.player.setVelocity(0, 260) })
  await sleep(500)
  const st = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { lives: g.lives, alive: window.__en.active } })
  check(label + ': stomping from above is safe (0 hearts, snowman removed)', st.lives === 3 && !st.alive, JSON.stringify(st))
}

// 3. snowball: spawn two balls on the player at once -> 1 heart (the second hits the i-frames)
await open(3)
await fresh()
await ev(() => {
  const g = window.__rr.scene.getScene('Game')
  const p = g.player
  g.hazards.spawnBall(p.x, p.y, 0, 0); g.hazards.spawnBall(p.x + 2, p.y, 0, 0)
})
await sleep(250)
s = await state()
check('snowball costs exactly 1 heart; a second ball inside the i-frames costs nothing', s.lives === 2 && s.inv, JSON.stringify(s))

// 4. pusher: push only (0 hearts, no i-frames); a shove into a pit is then paid by the pit rule (exactly 1)
async function pusher(lvl, idx) {
  await open(lvl)
  await fresh()
  const pu = await ev(async idx => {
    const H = await import('/src/game/hazards.js')
    const g = window.__rr.scene.getScene('Game')
    const p = g.hazards.pushers[idx].cfg
    let tw = 0
    for (let t = 0.01; t < 12; t += 0.01) { const a = H.pusherState(p, t - 0.01), b = H.pusherState(p, t); if (a.phase !== 'windup' && b.phase === 'windup') { tw = t; break } }
    const top = p.y + H.PUSHER.BASE / 2
    const px = p.x + p.dir * (H.PUSHER.BASE / 2 + 24 + 16)
    g.gameTime = (tw - 0.25) * 1000
    g.player.body.reset(px, top - 34); g.cameras.main.centerOn(px, top - 60)
    window.__pu = { x: px }
    return { dir: p.dir }
  }, idx)
  await sleep(2600)
  const a = await ev(() => { const g = window.__rr.scene.getScene('Game'); return { x: g.player.x, lives: g.lives, inv: g.invulnUntil > g.gameTime, s: window.__pu } })
  return { pu, a }
}
const pA = await pusher(4, 1)
check('pusher shove (on floor) costs 0 hearts and grants no i-frames', (pA.a.x - pA.a.s.x) * pA.pu.dir > 30 && pA.a.lives === 3 && !pA.a.inv, JSON.stringify(pA.a))
const pB = await pusher(2, 1)
check('pusher shove into a pit costs exactly 1 heart (the pit), once', pB.a.lives === 2, JSON.stringify(pB.a))

// 5. pit / kill plane (T2): 1 heart even while invulnerable (no free falls), respawn is invulnerable, once only
await open(2)
await fresh()
await ev(() => { const g = window.__rr.scene.getScene('Game'); g.player.body.reset(g.player.x + 40, g.level.killY + 60) })
await sleep(500)
s = await state()
check('pit / kill plane costs exactly 1 heart and respawns with fresh i-frames', s.lives === 2 && s.inv && s.y < 600, JSON.stringify(s))
await ev(() => { const g = window.__rr.scene.getScene('Game'); g.invulnUntil = 1e12; g.player.body.reset(g.player.x, g.level.killY + 60) })
await sleep(500)
s = await state()
check('a pit fall while invulnerable still costs 1 heart (no free falls)', s.lives === 1, JSON.stringify(s))
await ev(() => { const g = window.__rr.scene.getScene('Game'); g.invulnUntil = g.gameTime + 99999; g.lives = 3; g.updateHud() })
await sleep(600) // standing on the ground again
await ev(() => { const g = window.__rr.scene.getScene('Game'); g.invulnUntil = 0; g.damage('enemy', { knock: true, vx: 200, vy: -200 }); g.player.body.reset(g.player.x, g.level.killY + 60) }) // hit, then straight into a pit with no landing
await sleep(500)
s = await state()
check('a hit whose knockback ends in a pit (no landing in between) is one incident: 1 heart total', s.lives === 2, JSON.stringify(s))

// 6. icicle: runtime not built (art only); the shared function takes the source
await open(1)
await fresh()
await ev(() => window.__rr.scene.getScene('Game').damage('icicle', { knock: true, vx: 120, vy: -220 }))
s = await state()
check('icicle source (damage() ready; runtime not built) costs exactly 1 heart', s.lives === 2 && s.inv, JSON.stringify(s))

// 7. 0 hearts = Game Over
await open(1)
await ev(() => { const g = window.__rr.scene.getScene('Game'); g.lives = 1; g.invulnUntil = 0; g.damage('ball') })
await sleep(1500)
const over = await ev(() => ({ over: window.__rr.scene.isActive('GameOver'), lives: window.__rr.scene.getScene('Game').lives }))
check('losing the last heart ends the run (Game Over)', over.over && over.lives === 0, JSON.stringify(over))

check('zero console errors / warnings', problems.length === 0, problems.slice(0, 5).join(' | '))
await browser.close()
console.log(fails ? fails + ' DAMAGE CHECK(S) FAILED' : 'ALL DAMAGE CHECKS PASSED')
process.exit(fails ? 1 : 0)
