#!/usr/bin/env node
// Generates every level of the campaign (MAX_LEVEL, currently 25) and proves it is completable:
//  1. classic chain levels (the generator's platform chain): frame-accurate jump slack on every chain step (gap / height margins), deterministic, no overlaps
//  2. EVERY level: scripts-independent verifier src/game/verifyLevel.js (reachability incl. one-way ledges + moving platforms, present collection,
//     hazard timing >= 20 % safe start times, thrower balls as a real constraint, soft locks, blind-run survival with 3 hearts)
//
//   node scripts/verify-levels.mjs                 (npm run verify:levels)  check the seeds in src/game/levelSeeds.js
//   node scripts/verify-levels.mjs --fix           re-seed every failing level (attempts 1..40) and rewrite levelSeeds.js
//   node scripts/verify-levels.mjs --only=7,12     only these levels
//
// The reachability check is a frame-accurate simulation of the Arcade physics integration
// (semi-implicit Euler, fixed 1/60 s step, same gravity / jump / run constants as the game,
// the real player collision box, and every platform in the level treated as a solid box).
import {
  GRAVITY, JUMP_V, RUN_SPEED, PLAYER_BODY_W, PLAYER_BODY_H, MAX_JUMP_HEIGHT, reach, GROUND_TOP
} from '../src/game/physics.js'
import { MAX_LEVEL } from '../src/game/config.js'
import { PRESENT_OFFSET, ENEMY_H, ENEMY_HALF_W } from '../src/game/LevelGenerator.js'
import { generateLevel, seedOf } from '../src/game/levels.js'
import { verifyLevel } from '../src/game/verifyLevel.js'
import { planOf } from '../src/game/levelPlan.js'
import { SEEDS } from '../src/game/levelSeeds.js'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DT = 1 / 60
const HW = PLAYER_BODY_W / 2
const MIN_GAP_SLACK = 20 // px of extra gap the jump must still survive
const MIN_RISE_SLACK = 15 // px of extra height the jump must still survive

const box = p => ({ l: p.x - p.width / 2, r: p.x + p.width / 2, t: p.y - p.height / 2, b: p.y + p.height / 2 })

// Simulate one full jump: take off at centre x0 from the surface at `bottom0`, holding "right"
// the whole time. Returns the platform index it lands on (or -1 if it falls out of the level).
// Policy: hold right until the centre is over the target (aimX), then let go - exactly what a player does (and what
// scripts/qa-engine-reach.mjs replays in the real engine). aimX = Infinity means 'hold right the whole jump'.
function jumpFrom(x0, bottom0, boxes, aimX = Infinity) {
  let x = x0, bottom = bottom0, vy = -JUMP_V
  for (let f = 0; f < 400; f++) {
    vy += GRAVITY * DT
    if (x < aimX) x += RUN_SPEED * DT
    // X resolve: if overlapping a platform horizontally, push back out (we hold right => blocked)
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i]
      if (x + HW > bx.l && x - HW < bx.r && bottom > bx.t && bottom - PLAYER_BODY_H < bx.b) {
        x = bx.l - HW
      }
    }
    const prevBottom = bottom
    bottom += vy * DT
    for (let i = 0; i < boxes.length; i++) {
      const bx = boxes[i]
      if (x + HW > bx.l && x - HW < bx.r && bottom > bx.t && bottom - PLAYER_BODY_H < bx.b) {
        if (vy > 0 && prevBottom <= bx.t + 0.001) return i // landed on top
        if (vy < 0) { bottom = bx.b + PLAYER_BODY_H; vy = 0 } // head bump
      }
    }
    if (bottom > 900) return -1
  }
  return -1
}

// Can the player get from platform src to platform dst? (best takeoff point along src)
function reachable(boxes, src, dst, shiftX = 0, shiftUp = 0) {
  const b2 = boxes.map(b => ({ ...b }))
  const d = b2[dst]
  d.l += shiftX; d.r += shiftX; d.t -= shiftUp; d.b -= shiftUp
  const s = b2[src]
  const from = Math.min(s.r, d.l) // centre must stay on the source platform
  const to = Math.max(s.l, d.l - 260)
  for (let x0 = from; x0 >= to; x0 -= 2) {
    if (jumpFrom(x0, s.t, b2, d.l + Math.min(14, (d.r - d.l) / 3)) === dst) return true
  }
  return false
}

function slack(boxes, src, dst, axis) {
  if (!reachable(boxes, src, dst)) return -1
  let k = 0
  for (; k < 120; k += 2) {
    if (!(axis === 'x' ? reachable(boxes, src, dst, k + 2, 0) : reachable(boxes, src, dst, 0, k + 2))) break
  }
  return k
}

// ---- physics summary -------------------------------------------------------------------
{
  let v = -JUMP_V, y = 0, peak = 0, frames = 0
  while (v < 0 || y < 0) { v += GRAVITY * DT; y += v * DT; peak = Math.min(peak, y); frames++; if (frames > 600) break }
  console.log('PHYSICS  g=%d  jumpV=%d  run=%d  body=%dx%d', GRAVITY, JUMP_V, RUN_SPEED, PLAYER_BODY_W, PLAYER_BODY_H)
  console.log('  max jump height  analytic %s px | frame-stepped %s px', MAX_JUMP_HEIGHT.toFixed(1), (-peak).toFixed(1))
  console.log('  air time (level) %s s   horizontal reach (level) %s px', (2 * JUMP_V / GRAVITY).toFixed(3), reach(0).toFixed(1))
  for (const r of [-100, -50, 0, 40, 85, 100, 120])
    console.log('  reach(rise=%s) = %s px', String(r).padStart(4), reach(r).toFixed(1))
  console.log('')
}

// ---- level checks ----------------------------------------------------------------------
const args = process.argv.slice(2)
const FIX = args.includes('--fix')
const ONLY = (args.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean).map(Number)
const MAX_ATTEMPTS = 40

// classic chain checks (platforms[1..chainCount] are the generator's chain; extra ledges / stairs / ground segments come after it)
function chainChecks(lvl, L, fail, row, S) {
  const plats = L.platforms
  const boxes = plats.map(box)
  const nChain = L.chainCount ?? plats.length - 1
  if (!plats[0].isGround) fail('platform[0] is not the ground')
  for (let i = 1; i <= nChain; i++) {
    const b = boxes[i]
    if (b.l < 0 || b.r > L.worldWidth - 100) fail('platform ' + i + ' outside world (' + b.l + '..' + b.r + ' / ' + L.worldWidth + ')')
    if (b.b > GROUND_TOP - PLAYER_BODY_H) fail('platform ' + i + ' leaves no room to walk underneath')
    for (let j = 1; j < i; j++) {
      const c = boxes[j]
      if (b.l < c.r + 20 && b.r > c.l - 20 && b.t < c.b && b.b > c.t) fail('platforms ' + j + ' and ' + i + ' overlap/touch')
    }
    if (plats[i].width < 80 || plats[i].width > 180) fail('platform width out of 80..180')
  }
  for (let i = 1; i <= nChain; i++) {
    const src = i === 1 ? 0 : i - 1
    const gap = i === 1 ? 0 : boxes[i].l - boxes[src].r
    const rise = boxes[src].t - boxes[i].t
    S.transitions++
    S.maxRise = Math.max(S.maxRise, rise)
    S.maxDrop = Math.min(S.maxDrop, rise)
    if (i > 1) { S.maxGap = Math.max(S.maxGap, gap); S.gapSum += gap }
    if (rise > MAX_JUMP_HEIGHT * 0.7) fail('climb ' + rise.toFixed(1) + ' too close to jump height')
    if (i > 1 && gap > reach(rise) * 0.85) fail('gap ' + gap.toFixed(1) + ' > 85% of reach ' + reach(rise).toFixed(1))
    const gs = slack(boxes, src, i, 'x')
    const rs = slack(boxes, src, i, 'y')
    if (gs < 0) { fail('UNREACHABLE chain platform ' + i + ' (gap ' + gap.toFixed(1) + ', rise ' + rise.toFixed(1) + ')'); continue }
    S.minGapSlack = Math.min(S.minGapSlack, gs); S.minRiseSlack = Math.min(S.minRiseSlack, rs)
    row.gs = Math.min(row.gs ?? Infinity, gs); row.rs = Math.min(row.rs ?? Infinity, rs)
    if (gs < MIN_GAP_SLACK) fail('platform ' + i + ' gap slack only ' + gs + 'px')
    if (rs < MIN_RISE_SLACK) fail('platform ' + i + ' height slack only ' + rs + 'px')
  }
}

// presents / enemies sanity that holds for every level
function sanity(L, fail) {
  const plats = L.platforms
  const boxes = plats.map(box)
  if (L.presents.length < 3) fail('fewer than 3 presents')
  for (const pr of L.presents) {
    if (pr.floating) continue
    const host = plats.findIndex(p => Math.abs(p.x - pr.x) < 0.5 && Math.abs((p.y - (p.height === 13 ? 6.5 : p.height / 2)) - pr.y - 0) < 400 && boxes[plats.indexOf(p)].l - 1 <= pr.x && boxes[plats.indexOf(p)].r + 1 >= pr.x && Math.abs(boxes[plats.indexOf(p)].t - (pr.y + 18)) < 3)
    const any = boxes.some(b => pr.x >= b.l - 18 && pr.x <= b.r + 18 && Math.abs(b.t - (pr.y + 18)) < 3)
    if (host < 0 && !any) fail('present at ' + pr.x + ',' + pr.y + ' is not resting on a platform (and not marked floating)')
  }
  for (const en of L.enemies) {
    const host = plats.findIndex((p, i) => i > 0 && en.minX - ENEMY_HALF_W >= p.x - p.width / 2 - 0.01 && en.maxX + ENEMY_HALF_W <= p.x + p.width / 2 + 0.01)
    if (host < 0) { fail('enemy patrol leaves its platform'); continue }
    if (en.maxX - en.minX < 30) fail('enemy patrol range too short')
    if (Math.abs(en.y + ENEMY_H / 2 - boxes[host].t) > 2) fail('enemy not standing on platform')
  }
}

const newStats = () => ({ transitions: 0, maxRise: 0, maxGap: 0, maxDrop: 0, minGapSlack: Infinity, minRiseSlack: Infinity, gapSum: 0 })
const st = newStats()

function checkLevel(lvl, attempt) {
  const t0 = Date.now()
  const L = generateLevel(lvl, attempt)
  const fails = []
  const fail = m => fails.push('level ' + lvl + ': ' + m)
  const row = { lvl, attempt, band: L.band, size: L.worldWidth + 'x' + L.worldHeight }
  if (JSON.stringify(L) !== JSON.stringify(generateLevel(lvl, attempt))) fail('generator is not deterministic')
  const S = newStats()
  if (planOf(lvl).tpl === 'classic') chainChecks(lvl, L, fail, row, S)
  sanity(L, fail)
  const v = verifyLevel(L, { label: String(lvl) })
  v.failures.forEach(f => fails.push('level ' + lvl + ': ' + f.replace(/^L\d+ /, '')))
  Object.assign(row, { plats: L.platforms.length, presents: L.presents.length, hz: v.stats.hazards, cave: v.stats.cave, minTimed: v.stats.minTimed, minThrow: v.stats.minThrow, blind: v.stats.blind, mpEdges: v.stats.mpEdges, timed: v.stats.timedEdges, ms: Date.now() - t0 })
  return { L, fails, row, notes: v.notes, S }
}

const t0 = Date.now()
const levels = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1).filter(n => !ONLY.length || ONLY.includes(n))
const rows = [], failures = [], newSeeds = { ...SEEDS }
let totals = { platforms: 0, presents: 0, enemies: 0 }
for (const lvl of levels) {
  let attempt = seedOf(lvl)
  let res = checkLevel(lvl, attempt)
  if (res.fails.length && FIX) {
    console.log('level ' + lvl + ' attempt ' + attempt + ' fails (' + res.fails[0].replace('level ' + lvl + ': ', '') + ') - searching a seed')
    for (let a = 0; a <= MAX_ATTEMPTS && res.fails.length; a++) { if (a === attempt) continue; const r2 = checkLevel(lvl, a); if (!r2.fails.length) { res = r2; attempt = a } }
    if (!res.fails.length) { newSeeds[lvl] = attempt; console.log('  -> attempt ' + attempt + ' passes') }
  }
  rows.push(res.row)
  { const S = res.S; st.transitions += S.transitions; st.maxRise = Math.max(st.maxRise, S.maxRise); st.maxGap = Math.max(st.maxGap, S.maxGap); st.maxDrop = Math.min(st.maxDrop, S.maxDrop); st.minGapSlack = Math.min(st.minGapSlack, S.minGapSlack); st.minRiseSlack = Math.min(st.minRiseSlack, S.minRiseSlack); st.gapSum += S.gapSum }
  res.fails.forEach(f => failures.push(f))
  totals.platforms += res.L.platforms.length; totals.presents += res.L.presents.length; totals.enemies += res.L.enemies.length
  if (process.env.VERBOSE) res.notes.forEach(n => console.log('  note: ' + n))
}
if (FIX && ONLY.length) console.log('SEEDS ' + JSON.stringify(Object.fromEntries(levels.map(l => [l, newSeeds[l] || 0]))))
if (FIX && !ONLY.length) {
  const body = Object.entries(newSeeds).filter(([, v]) => v).sort((a, b) => a[0] - b[0]).map(([k, v]) => '  ' + k + ': ' + v).join(',\n')
  writeFileSync(fileURLToPath(new URL('../src/game/levelSeeds.js', import.meta.url)), '// Attempt (re-seed) per level: written by  node scripts/verify-levels.mjs --fix . Attempt 0 is the default.\nexport const SEEDS = {\n' + body + '\n}\n')
}

const pct = v => (v === undefined || v === null || v >= 1 ? '  -' : String(Math.round(v * 100)).padStart(3))
console.log('LEVEL BAND SIZE        PLATS PRES HAZARDS      GAPSL HGTSL  MINSAFE% THROW% BLIND  MPLAT  ms')
for (const r of rows) {
  console.log(String(r.lvl).padStart(4) + '  ' + r.band + '    ' + r.size.padEnd(11) + ' ' + String(r.plats).padStart(4) + ' ' + String(r.presents).padStart(4) + ' ' + String(r.hz).padEnd(13) +
    (r.gs !== undefined ? String(r.gs).padStart(5) + String(r.rs).padStart(6) : '    -     -') + '  ' + pct(r.minTimed).padStart(8) + ' ' + pct(r.minThrow).padStart(6) + '  ' + (r.blind ? r.blind.toFixed(2) : '0.00').padStart(5) + '  ' + String(r.mpEdges || 0).padStart(5) + ' ' + String(r.ms).padStart(5) + (r.attempt ? '  (attempt ' + r.attempt + ')' : ''))
}
console.log('\nLEVELS   %d levels, %d platforms, %d presents, %d patrol snowmen, %d chain jumps simulated  (%d ms)',
  rows.length, totals.platforms, totals.presents, totals.enemies, st.transitions, Date.now() - t0)
if (st.transitions) {
  console.log('  chain levels: largest climb %s px (%s%% of jump height) | largest drop %s px | largest edge gap %s px',
    st.maxRise.toFixed(1), (100 * st.maxRise / MAX_JUMP_HEIGHT).toFixed(0), (-st.maxDrop).toFixed(1), st.maxGap.toFixed(1))
  console.log('  worst-case margins found: gap slack %d px (need >=%d), height slack %d px (need >=%d)', st.minGapSlack, MIN_GAP_SLACK, st.minRiseSlack, MIN_RISE_SLACK)
}
if (failures.length) {
  console.log('\nFAILED (' + failures.length + '):')
  failures.slice(0, 40).forEach(f => console.log('  - ' + f))
  process.exit(1)
}
console.log('\nOK: all ' + levels.length + ' levels are completable with safe margins (hazard moves >= 20% safe, blind runs survive with 3 hearts).')
