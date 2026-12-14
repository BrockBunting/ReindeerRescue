#!/usr/bin/env node
// N7 regression: the moving platforms (L22, L25 and test level 5) must stay on their rail and keep carrying the rider at low frame
// rates. Frame time is forced in the page (each render frame busy-waits to 1000/fps ms, so Arcade runs 2..3 fixed steps per frame), plus a
// 150 ms hitch. Needs the dev server or a VITE_QA build (window.__rr).   BASE_URL=http://localhost:3100 node scripts/qa-mplat-lowfps.mjs
import { chromium } from 'playwright-core'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let fails = 0
const check = (name, ok, extra = '') => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')) }
const cases = (process.env.CASES ? [{ name: 'L22', q: 'lvl=22' }] : [
  { name: 'L22', q: 'lvl=22' }, { name: 'L25', q: 'lvl=25' }, { name: 'T5', q: 'test=5' }
])
for (const c of cases) {
  for (const [fps, hitch] of (process.env.CASES ? [[20, 0], [20, 150]] : [[60, 0], [30, 0], [20, 0], [12, 0], [20, 150]])) {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } })
    const page = await ctx.newPage()
    const errs = []
    page.on('pageerror', e => errs.push(e.message))
    await page.goto(BASE + '/?debug&res=1&' + c.q, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Game') && window.__rr.scene.getScene('Game').hazards, null, { timeout: 30000 })
    await page.waitForTimeout(800)
    const r = await page.evaluate(async ({ fps, hitch }) => {
      const s = window.__rr.scene.getScene('Game'), M = s.hazards.movers[0], m = M.cfg, b = M.img.body
      const T = (2 * Math.abs(m.x1 - m.x0)) / 60
      const fx = t => m.x0 + (m.x1 - m.x0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (t + (m.phase || 0)) / T))
      s.invulnUntil = 1e12; s.lives = 99
      // the rider: stand the player on the platform and hold it there (no input)
      const p = s.player
      p.body.reset(b.position.x + 48, b.position.y - 60); p.body.setVelocity(0, 0)
      s.cameras.main.centerOn(p.x, p.y)
      let busy = true
      window.__rr.events.on('prerender', () => { if (!busy) return; const e = performance.now() + 1000 / fps - 4; while (performance.now() < e) {} })
      let frames = 0, maxErr = 0, maxErrLate = 0, maxV = 0, minX = 1e9, maxX = -1e9, rideMax = 0, rideN = 0, stalled = false, offset0 = null
      const t0 = performance.now()
      await new Promise(res => {
        const f = () => {
          frames++; const now = performance.now()
          if (hitch && !stalled && now - t0 > 1500) { stalled = true; const e = performance.now() + hitch; while (performance.now() < e) {} }
          const err = Math.abs(b.position.x - fx(s.gameTime / 1000)); if (now - t0 > 1000) maxErr = Math.max(maxErr, err); if (now - t0 > 4500) maxErrLate = Math.max(maxErrLate, err)
          maxV = Math.max(maxV, Math.abs(b.velocity.x)); minX = Math.min(minX, b.position.x); maxX = Math.max(maxX, b.position.x)
          if (now - t0 > 800 && p.body.blocked.down || p.body.touching.down) {
            if (offset0 === null) offset0 = p.body.center.x - (b.position.x + 48)
            if (now - t0 > 800) { rideMax = Math.max(rideMax, Math.abs(p.body.center.x - (b.position.x + 48) - offset0)); rideN++ }
          }
          if (now - t0 < 6000) requestAnimationFrame(f); else res()
        }
        requestAnimationFrame(f)
      })
      busy = false
      return { fps: +(frames / 6).toFixed(1), maxErr: +maxErr.toFixed(1), maxErrLate: +maxErrLate.toFixed(1), maxV: Math.round(maxV), minX: Math.round(minX), maxX: Math.round(maxX), design: [m.x0, m.x1], ride: +rideMax.toFixed(1), rideN, onPlat: p.body.touching.down || p.body.blocked.down, py: Math.round(p.y), platY: Math.round(b.position.y) }
    }, { fps, hitch })
    const label = c.name + ' @' + fps + 'fps' + (hitch ? '+' + hitch + 'ms hitch' : '')
    const tol = fps >= 30 ? 8 : 14
    check(label + ' tracks x(t) (err<=' + tol + 'px)', r.maxErrLate <= tol, JSON.stringify(r))
    check(label + ' stays on its rail and speed is bounded', r.minX >= r.design[0] - 2 && r.maxX <= r.design[1] + 2 && r.maxV <= 190)
    check(label + ' rider stays carried', r.onPlat && r.ride <= 10 && r.py < r.platY, 'ride drift ' + r.ride)
    if (errs.length) check(label + ' no page errors', false, errs.join('|'))
    await ctx.close()
  }
}
await browser.close()
console.log(fails ? fails + ' FAILED' : 'ALL PASSED')
process.exit(fails ? 1 : 0)
