#!/usr/bin/env node
// Generates every level of the campaign (MAX_LEVEL, currently 25) and proves every gap, climb, present and enemy is reachable.
//
//   node scripts/verify-levels.mjs        (or: npm run verify:levels)
//
// The reachability check is a frame-accurate simulation of the Arcade physics integration
// (semi-implicit Euler, fixed 1/60 s step, same gravity / jump / run constants as the game,
// the real player collision box, and every platform in the level treated as a solid box).
import {
  GRAVITY, JUMP_V, RUN_SPEED, PLAYER_BODY_W, PLAYER_BODY_H, MAX_JUMP_HEIGHT, reach, GROUND_TOP
} from '../src/game/physics.js'
import { MAX_LEVEL } from '../src/game/config.js'
import { generateLevel, PRESENT_OFFSET, ENEMY_H, ENEMY_HALF_W } from '../src/game/LevelGenerator.js'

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
const failures = []
const fail = (lvl, msg) => failures.push('level ' + lvl + ': ' + msg)
const st = {
  levels: 0, platforms: 0, presents: 0, enemies: 0, transitions: 0,
  maxRise: 0, maxGap: 0, maxDrop: 0, minGapSlack: Infinity, minRiseSlack: Infinity, gapSum: 0, minPresents: Infinity
}

const t0 = Date.now()
for (let lvl = 1; lvl <= MAX_LEVEL; lvl++) {
  const L = generateLevel(lvl)
  const again = generateLevel(lvl)
  if (JSON.stringify(L) !== JSON.stringify(again)) fail(lvl, 'generator is not deterministic')
  st.levels++
  const plats = L.platforms
  const boxes = plats.map(box)
  const ground = plats[0]
  if (!ground.isGround) fail(lvl, 'platform[0] is not the ground')
  st.platforms += plats.length - 1

  // sanity: no overlaps, inside world, thin enough
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i]
    if (b.l < 0 || b.r > L.worldWidth - 100) fail(lvl, 'platform ' + i + ' outside world (' + b.l + '..' + b.r + ' / ' + L.worldWidth + ')')
    if (b.b > GROUND_TOP - PLAYER_BODY_H) fail(lvl, 'platform ' + i + ' leaves no room to walk underneath')
    for (let j = 1; j < i; j++) {
      const c = boxes[j]
      if (b.l < c.r + 20 && b.r > c.l - 20 && b.t < c.b && b.b > c.t) fail(lvl, 'platforms ' + j + ' and ' + i + ' overlap/touch')
    }
    if (plats[i].width < 80 || plats[i].width > 180) fail(lvl, 'platform width out of 80..180')
  }

  // chain: ground -> p1 -> p2 -> ...
  for (let i = 1; i < plats.length; i++) {
    const src = i === 1 ? 0 : i - 1
    const gap = i === 1 ? 0 : boxes[i].l - boxes[src].r
    const rise = boxes[src].t - boxes[i].t
    st.transitions++
    st.maxRise = Math.max(st.maxRise, rise)
    st.maxDrop = Math.min(st.maxDrop, rise)
    if (i > 1) { st.maxGap = Math.max(st.maxGap, gap); st.gapSum += gap }
    if (rise > MAX_JUMP_HEIGHT * 0.7) fail(lvl, 'climb ' + rise.toFixed(1) + ' too close to jump height')
    if (i > 1 && gap > reach(rise) * 0.85) fail(lvl, 'gap ' + gap.toFixed(1) + ' > 85% of reach ' + reach(rise).toFixed(1))
    const gs = slack(boxes, src, i, 'x')
    const rs = slack(boxes, src, i, 'y')
    if (gs < 0) { fail(lvl, 'UNREACHABLE platform ' + i + ' (gap ' + gap.toFixed(1) + ', rise ' + rise.toFixed(1) + ')'); continue }
    st.minGapSlack = Math.min(st.minGapSlack, gs)
    st.minRiseSlack = Math.min(st.minRiseSlack, rs)
    if (gs < MIN_GAP_SLACK) fail(lvl, 'platform ' + i + ' gap slack only ' + gs + 'px')
    if (rs < MIN_RISE_SLACK) fail(lvl, 'platform ' + i + ' height slack only ' + rs + 'px')
  }

  // presents: on a platform, resting on its surface, collectable from standing
  st.presents += L.presents.length
  st.minPresents = Math.min(st.minPresents, L.presents.length)
  if (L.presents.length < 3) fail(lvl, 'fewer than 3 presents')
  for (const pr of L.presents) {
    const host = plats.findIndex((p, i) => i > 0 && Math.abs(p.x - pr.x) < 0.5 && Math.abs((p.y - PRESENT_OFFSET) - pr.y) < 0.5)
    if (host < 0) { fail(lvl, 'present at ' + pr.x + ',' + pr.y + ' not on a platform'); continue }
    const top = boxes[host].t
    const presentBottom = pr.y + 18 // present is 36px high
    if (presentBottom < top - 1 || presentBottom > top + 2) fail(lvl, 'present floats/sinks: bottom ' + presentBottom + ' vs top ' + top)
    // standing body spans [top-44, top]; present spans [bottom-36, bottom] => must overlap
    if (!(presentBottom - 36 < top && presentBottom > top - PLAYER_BODY_H)) fail(lvl, 'present not overlappable when standing')
  }

  // enemies: patrol range stays on the platform
  st.enemies += L.enemies.length
  for (const en of L.enemies) {
    const host = plats.findIndex((p, i) => i > 0 && en.minX - ENEMY_HALF_W >= p.x - p.width / 2 - 0.01 && en.maxX + ENEMY_HALF_W <= p.x + p.width / 2 + 0.01)
    if (host < 0) { fail(lvl, 'enemy patrol leaves its platform'); continue }
    if (en.maxX - en.minX < 30) fail(lvl, 'enemy patrol range too short')
    if (Math.abs(en.y + ENEMY_H / 2 - boxes[host].t) > 2) fail(lvl, 'enemy not standing on platform')
  }
}

console.log('LEVELS   %d levels, %d platforms, %d presents (min %d/level), %d enemies, %d jumps simulated  (%d ms)',
  st.levels, st.platforms, st.presents, st.minPresents, st.enemies, st.transitions, Date.now() - t0)
console.log('  largest climb %s px (%s%% of jump height) | largest drop %s px | largest edge gap %s px (avg %s)',
  st.maxRise.toFixed(1), (100 * st.maxRise / MAX_JUMP_HEIGHT).toFixed(0), (-st.maxDrop).toFixed(1), st.maxGap.toFixed(1), (st.gapSum / st.transitions).toFixed(1))
console.log('  worst-case margins found: gap slack %d px (need >=%d), height slack %d px (need >=%d)',
  st.minGapSlack, MIN_GAP_SLACK, st.minRiseSlack, MIN_RISE_SLACK)
if (failures.length) {
  console.log('\nFAILED (' + failures.length + '):')
  failures.slice(0, 40).forEach(f => console.log('  - ' + f))
  process.exit(1)
}
console.log('\nOK: all ' + MAX_LEVEL + ' levels are completable with safe margins.')
