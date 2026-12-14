#!/usr/bin/env node
// Robustness: every art/audio file 404s. The game must still boot, play and not throw.
// (The browser itself logs one "Failed to load resource" per blocked file; that is expected here.)
//   BASE_URL=http://localhost:3000 node scripts/qa-missing-assets.mjs
import { chromium } from 'playwright-core'
import fs from 'node:fs'
const BASE = process.env.BASE_URL || 'http://localhost:3000'
const OUT = process.env.OUT || '/workspace/screenshots-v5'
fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 } })
const pageErrors = []
const consoleErrors = []
page.on('pageerror', e => pageErrors.push(e.stack))
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()) })
await page.route(/\/assets\/.*\.(png|jpg|mp3|ogg)(\?.*)?$/, r => r.fulfill({ status: 404, body: 'nope' }))
await page.goto(BASE + '/?debug&res=' + (process.env.QA_RES || 1), { waitUntil: 'load' })
await page.waitForFunction(() => window.__rr && window.__rr.scene.isActive('Title'), null, { timeout: 20000 })
await page.keyboard.press('Enter')
await page.waitForFunction(() => window.__rr.scene.isActive('Game'), null, { timeout: 10000 })
await page.waitForTimeout(1500)
await page.keyboard.down('ArrowRight'); await page.waitForTimeout(500); await page.keyboard.up('ArrowRight')
await page.keyboard.press('Space'); await page.waitForTimeout(500)
await page.screenshot({ path: OUT + '/14-fallback-art-no-files.png' })
const st = await page.evaluate(() => ({ scene: window.__rr.scene.getScenes(true).map(s => s.scene.key), failed: [...window.__rr.failedAssets], music: !!window.__rr.audio.music }))
console.log(JSON.stringify(st))
await browser.close()
const ok = pageErrors.length === 0 && consoleErrors.length === 0 && st.scene.includes('Game') && st.failed.length > 5 && !st.music
console.log(ok ? 'PASS: game runs with every asset missing (fallback art, silent)' : 'FAIL', pageErrors, consoleErrors)
process.exit(ok ? 0 : 1)
