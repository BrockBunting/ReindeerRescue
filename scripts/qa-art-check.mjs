#!/usr/bin/env node
// Designer main-art check: boots, loads the art on a few levels, checks tile bodies, animation frames, texture memory; screenshots to OUT.
//   QA_RES=1 LEVELS=3,15,18 BASE_URL=http://localhost:3000 node scripts/qa-art-check.mjs
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT || '/workspace/screenshots-v5/art-full'
const RES = Number(process.env.QA_RES || 1)
const LEVELS = (process.env.LEVELS || '3,9,15,18').split(',').map(Number)
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const problems = []
page.on('pageerror', e => problems.push(e.stack))
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()) })
page.on('response', r => { if (r.status() >= 400) problems.push('http ' + r.status() + ' ' + r.url()) })
await page.goto(BASE + '/?debug&res=' + RES, { waitUntil: 'load' })
await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 30000 })
await page.waitForTimeout(1500)
await page.screenshot({ path: OUT + '/title.png' })
console.log('mainArt', JSON.stringify(await page.evaluate(() => window.__rr.mainArt)))
for (const n of LEVELS) {
  await page.goto(BASE + '/?debug&res=' + RES + '&lvl=' + n, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Game'), null, { timeout: 30000 })
  await page.waitForTimeout(1800)
  const info = await page.evaluate(() => {
    const g = window.__rr.scene.getScene('Game')
    let px = 0
    for (const k of g.textures.getTextureKeys()) for (const s of g.textures.get(k).source) px += (s.width || 0) * (s.height || 0)
    const plats = g.platforms.getChildren().filter(p => p.body && !p.body.checkCollision.down === false).slice(0, 3).map(p => [Math.round(p.body.left), Math.round(p.body.right), Math.round(p.x - p.width * p.scaleX / 2)])
    const b = g.player.body
    return { mb: +(px * 4 / 1048576).toFixed(1), grounded: b.blocked.down || b.touching.down, skin: g.feel.skin.texture.key, bg: g.textures.getTextureKeys().filter(k => k.startsWith('spr_bg4')).length, plats }
  })
  console.log('L' + n, JSON.stringify(info))
  await page.keyboard.down('ArrowRight'); await page.waitForTimeout(500); await page.keyboard.up('ArrowRight')
  console.log('  run skin', await page.evaluate(() => window.__rr.scene.getScene('Game').feel.skin.texture.key))
  await page.screenshot({ path: OUT + '/L' + n + '.png' })
}
await browser.close()
console.log(problems.length ? 'PROBLEMS ' + JSON.stringify(problems.slice(0, 6)) : 'no console problems')
