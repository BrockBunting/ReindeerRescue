#!/usr/bin/env node
// Replays jumps of every campaign level inside the real Phaser/Arcade engine (headless Chromium, frames stepped manually so it
// runs in seconds) and checks the reindeer lands where the verifier says it does:
//  1. classic chain levels: EVERY consecutive platform-to-platform jump (take off at the very edge, hold right until above the target, release)
//  2. every level: the verifier's route (src/game/verifyLevel.js): each tree edge that needs no hazard timing and no moving platform, replayed
//     with the exact takeoff x, direction and hold frames the verifier found (walk-offs, one-way shelves, shaft ledges, jumps in both directions)
//  3. every present that is collected by standing is collected in the engine
// This validates scripts/verify-levels.mjs + verifyLevel.js against the actual engine.
//   BASE_URL=http://localhost:3000 node scripts/qa-engine-reach.mjs
import { chromium } from 'playwright-core'
import { generateLevel } from '../src/game/levels.js'
import { verifyLevel } from '../src/game/verifyLevel.js'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const CHROME = process.env.CHROME || '/usr/bin/google-chrome'
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('crash', () => console.log('PAGE CRASHED'))
page.on('console', m => { if (process.env.VERBOSE) console.log('[console]', m.text()) })
await page.goto(BASE + '/?debug&res=' + (process.env.QA_RES || 1), { waitUntil: 'load' })
await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 15000 })
await page.keyboard.press('Enter')
await page.waitForFunction(() => window.__rr.scene.isActive('Game'), null, { timeout: 10000 })

const MAXL = Number(process.env.MAXL || 25)
const MINL = Number(process.env.MINL || 1)
// the verifier's routes, computed here (node) and replayed in the page
const routes = {}
for (let n = MINL; n <= MAXL; n++) routes[n] = verifyLevel(generateLevel(n), { label: String(n) }).route.map(e => ({ src: e.src, dst: e.dst, x0: e.x0, dir: e.dir, jump: e.jump, hold: e.hold, sb: e.srcBox, db: e.dstBox }))
const result = await page.evaluate(async ([MAXL, MINL, routes]) => {
  const game = window.__rr
  game.loop.sleep() // we drive the frames ourselves
  game.renderer.render = () => {} // physics/logic only: skip drawing so all levels replay in seconds
  const STEP = 1000 / 60
  let now = performance.now()
  const step = n => { for (let i = 0; i < n; i++) { now += STEP; game.step(now, STEP) } }
  const out = { levels: 0, jumps: 0, failures: [], enemyLevels: 0 }
  const H = await import('/src/game/hazards.js')

  for (let lvl = MINL; lvl <= MAXL; lvl++) {
    let g = game.scene.getScene('Game')
    g.scene.restart({ level: lvl, score: 0 })
    for (let t = 0; t < 900; t++) {
      step(1)
      g = game.scene.getScene('Game')
      if (g.level && g.level.platforms && g.levelNum === lvl && g.player && g.state === 'playing' && g.sys.settings.status === 5) break
      await new Promise(r => setTimeout(r, 15))
    }
    if (g.levelNum !== lvl) { out.failures.push('level ' + lvl + ' did not load'); continue }
    out.levels++
    // the scenery must not interfere with a pure reachability test
    g.enemies.getChildren().forEach(e => e.disableBody(true, true))
    // reachability only: the hazards keep running (and their pusher blocks stay solid) but cannot touch the player; their timing is the verifier's job, damage is qa:damage's
    if (g.hazards.pbox) g.hazards.pbox = () => ({ l: -1e6, r: -1e6 + 1, t: -1e6, b: -1e6 + 1 })
    g.totalPresents = 99999
    g.invulnUntil = 1e12

    const plats = g.level.platforms
    // present collection at standing height on every present
    for (const pr of g.level.presents) {
      if (pr.floating) continue
      const host = plats.find(pl => pr.x >= pl.x - pl.width / 2 - 1 && pr.x <= pl.x + pl.width / 2 + 1 && Math.abs(pl.y - pl.height / 2 - (pr.y + 18)) < 3)
      if (!host) continue // on a pusher block / guarded: covered by the verifier
      const top = host.y - host.height / 2
      g.player.body.reset(pr.x, top - 33)
      g.hazards && (g.invulnUntil = 1e12)
      g.player.setVelocity(0, 0)
      const sp = g.presents.getChildren().find(q => Math.abs(q.x - pr.x) < 2 && Math.abs(q.y - pr.y) < 2)
      step(6)
      if (sp && sp.active) out.failures.push('level ' + lvl + ' present at ' + pr.x + ' not collected when standing on its platform')
    }
    // route edges never use a moving platform (those are timed and covered by qa:v6-levels); take their bodies out so an edge replay cannot land on one by accident
    ;(g.hazards.movers || []).forEach(m => { m.img.body.enable = false })
    const PB = (g.level.pushers || []).map(q => H.pusherSolidBox(q))
    const nChain = g.level.chainCount || 0 // only classic chain levels (A-D) have a platform chain
    for (let i = 2; i <= nChain; i++) {
      const src = plats[i - 1], dst = plats[i]
      const srcTop = src.y - src.height / 2, dstTop = dst.y - dst.height / 2
      const p = g.player
      // stand on the source platform with the body centre exactly on its right edge (worst takeoff)
      p.body.reset(src.x + src.width / 2, srcTop - 33)
      p.setVelocity(0, 0)
      g.touch.left = g.touch.right = false
      step(20)
      const landed0 = p.body.blocked.down || p.body.touching.down
      // human-like policy: take off from the edge, hold right until over the far platform, then let go
      g.touch.right = true
      g.touchJumpEdge = true
      const aim = dst.x - dst.width / 2 + Math.min(14, dst.width / 3)
      let ok = false
      for (let f = 0; f < 150; f++) {
        g.touch.right = p.body.center.x < aim
        step(1)
        const b = p.body
        const grounded = b.blocked.down || b.touching.down
        if (f > 5 && grounded && b.velocity.y === 0) {
          const cx = b.center.x
          if (Math.abs(b.bottom - dstTop) < 1.5 && cx >= dst.x - dst.width / 2 - 1 && cx <= dst.x + dst.width / 2 + 1) ok = true
          // a pusher block standing on the destination platform is a valid landing too (the verifier treats it as its own solid)
          if (!ok && cx >= dst.x - dst.width / 2 - 1 && cx <= dst.x + dst.width / 2 + 1 && PB.some(q => Math.abs(b.bottom - q.t) < 1.5 && cx + 14 > q.l && cx - 14 < q.r && Math.abs(q.b - dstTop) < 1.5)) ok = true
          break
        }
      }
      g.touch.right = false
      out.jumps++
      if (!ok || !landed0) out.failures.push('level ' + lvl + ' platform ' + i + (landed0 ? '' : ' (could not stand on source)'))
    }
    // the verifier's route edges (no timing needed): exact takeoff, direction and hold from the sim
    for (const e of routes[lvl] || []) {
      const p = g.player
      p.body.reset(e.x0, e.sb.t - 33)
      p.setVelocity(0, 0)
      g.touch.left = g.touch.right = false
      step(20)
      const stood = p.body.blocked.down || p.body.touching.down
      if (e.jump) g.touchJumpEdge = true
      let ok = false, endInfo = ''
      for (let f = 0; f < 400; f++) {
        g.touch.right = f < e.hold && e.dir > 0
        g.touch.left = f < e.hold && e.dir < 0
        step(1)
        const b = p.body
        const grounded = b.blocked.down || b.touching.down
        if (f > 3 && grounded && b.velocity.y === 0) {
          const cx = b.center.x
          endInfo = ' landed x=' + Math.round(cx) + ' bottom=' + Math.round(b.bottom) + ' (want top ' + Math.round(e.db.t) + ', x ' + Math.round(e.db.l) + '..' + Math.round(e.db.r) + ', hold ' + e.hold + ' dir ' + e.dir + ' jump ' + e.jump + ')'
          if (Math.abs(b.bottom - e.db.t) < 1.5 && cx + 14 > e.db.l - 1 && cx - 14 < e.db.r + 1) ok = true // the sim lands on any overlap with the top face (edge landings)
          break
        }
      }
      g.touch.right = g.touch.left = false
      out.routeEdges = (out.routeEdges || 0) + 1
      if (!ok || !stood) out.failures.push('level ' + lvl + ' route edge ' + e.src + '->' + e.dst + (stood ? '' : ' (could not stand on source)') + ' at x0=' + Math.round(e.x0) + endInfo)
    }
  }
  game.loop.wake()
  return out
}, [MAXL, MINL, routes])
await browser.close()
console.log('levels replayed:', result.levels, ' chain jumps replayed in engine:', result.jumps, ' verifier route edges replayed:', result.routeEdges || 0)
console.log('failures:', result.failures.length)
result.failures.slice(0, 30).forEach(f => console.log('  - ' + f))
if (errors.length) console.log('page errors:', errors)
process.exit(result.failures.length || errors.length ? 1 : 0)
