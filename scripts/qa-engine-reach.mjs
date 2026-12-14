#!/usr/bin/env node
// Replays EVERY platform-to-platform jump of every campaign level inside the real Phaser/Arcade engine
// (headless Chromium, frames stepped manually so it runs in seconds) and checks the reindeer lands on
// the next platform (take off at the very edge, hold right until above the target, then release).
// This validates scripts/verify-levels.mjs against the actual engine.
//   BASE_URL=http://localhost:3000 node scripts/qa-engine-reach.mjs
import { chromium } from 'playwright-core'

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
const result = await page.evaluate(async (MAXL) => {
  const game = window.__rr
  game.loop.sleep() // we drive the frames ourselves
  game.renderer.render = () => {} // physics/logic only: skip drawing so all levels replay in seconds
  const STEP = 1000 / 60
  let now = performance.now()
  const step = n => { for (let i = 0; i < n; i++) { now += STEP; game.step(now, STEP) } }
  const out = { levels: 0, jumps: 0, failures: [], enemyLevels: 0 }

  for (let lvl = 1; lvl <= MAXL; lvl++) {
    let g = game.scene.getScene('Game')
    g.scene.restart({ level: lvl, score: 0 })
    for (let t = 0; t < 200; t++) {
      step(1)
      g = game.scene.getScene('Game')
      if (g.level && g.level.platforms && g.levelNum === lvl && g.player && g.state === 'playing' && g.sys.settings.status === 5) break
      await new Promise(r => setTimeout(r, 5))
    }
    if (g.levelNum !== lvl) { out.failures.push('level ' + lvl + ' did not load'); continue }
    out.levels++
    // the scenery must not interfere with a pure reachability test
    g.enemies.getChildren().forEach(e => e.disableBody(true, true))
    g.totalPresents = 99999
    g.invulnUntil = 1e12

    const plats = g.level.platforms
    // present collection at standing height on every present
    for (const pr of g.level.presents) {
      const host = plats.find((pl, k) => k > 0 && Math.abs(pl.x - pr.x) < 0.5)
      const top = host.y - host.height / 2
      g.player.body.reset(pr.x, top - 33)
      g.player.setVelocity(0, 0)
      const before = g.collected
      step(6)
      if (g.collected !== before + 1) out.failures.push('level ' + lvl + ' present at ' + pr.x + ' not collected when standing on its platform')
    }
    for (let i = 2; i < plats.length; i++) {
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
          break
        }
      }
      g.touch.right = false
      out.jumps++
      if (!ok || !landed0) out.failures.push('level ' + lvl + ' platform ' + i + (landed0 ? '' : ' (could not stand on source)'))
    }
  }
  game.loop.wake()
  return out
}, MAXL)
await browser.close()
console.log('levels replayed:', result.levels, ' jumps replayed in engine:', result.jumps)
console.log('failures:', result.failures.length)
result.failures.slice(0, 30).forEach(f => console.log('  - ' + f))
if (errors.length) console.log('page errors:', errors)
process.exit(result.failures.length || errors.length ? 1 : 0)
