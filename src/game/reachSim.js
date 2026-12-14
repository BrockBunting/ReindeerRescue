// Frame-accurate reachability simulation shared by scripts/verify-test-levels.mjs and scripts/qa-engine-reach-test.mjs.
// It mirrors Arcade physics (semi-implicit Euler, fixed 1/60 s) with the real player box. Unlike the early chain-only check in
// verify-levels.mjs it works on ANY layout: platforms above and below, ceilings, walls, pits, both directions.
//
// A "move" is: take off from platform src at centre x0 (a jump with vy=-JUMP_V, or a walk-off with vy=0), hold direction
// dir for holdFrames frames (a player holds a direction until they are over the landing spot, then lets go), fall.
import { GRAVITY, JUMP_V, RUN_SPEED, PLAYER_BODY_W, PLAYER_BODY_H } from './physics.js'
import { hazardContact, playerBox, mplatX, mplatEndTime, MPLAT } from './hazards.js'

export const DT = 1 / 60
export const HW = PLAYER_BODY_W / 2
// oneWay: a jump-through shelf (Arcade checkCollision.down/left/right = false): only collides when landing from above
export const boxOf = p => ({ l: p.x - p.width / 2, r: p.x + p.width / 2, t: p.y - p.height / 2, b: p.y + p.height / 2, oneWay: !!(p.kind && p.kind.startsWith('oneway')) })
const ONEWAY_TOL = 3 // Arcade's overlap bias is 4: a body that comes back down within 4 px of the top still lands (kept 1 px conservative)

/**
 * Simulate one move. boxes: array of solid boxes {l,r,t,b}. Returns { landed (index or -1), x, bottom, frames, path? }.
 * path (when trace) = [x, bottom] per frame, used for hazard timing and for collecting floating presents.
 */
export function simulate(boxes, { x0, bottom0, jump = true, dir = 1, hold = 9999, killY = 5000, trace = false, t0 = 0 }) {
  let x = x0, bottom = bottom0, vy = jump ? -JUMP_V : 0
  let amb = false // the move slides along a wall while its head/feet graze a platform edge by only a few px: Arcade resolves those corners on Y first, so the engine may bump instead
  const path = trace ? [[x, bottom]] : null
  // moving platforms ('mp' boxes) are re-positioned every frame from the same pure function the game uses; phantom boxes ('ph') never collide
  let work = boxes
  const dyn = []
  for (let i = 0; i < boxes.length; i++) if (boxes[i].mp) dyn.push(i)
  if (dyn.length) work = boxes.map(b => (b.mp ? { ...b } : b))
  for (let f = 0; f < 700; f++) {
    if (dyn.length) {
      const t = t0 + f * DT
      for (const i of dyn) { const m = boxes[i].mp, l = mplatX(m, t); work[i].l = l; work[i].r = l + MPLAT.W }
    }
    vy += GRAVITY * DT
    if (f < hold) {
      x += dir * RUN_SPEED * DT
      for (let i = 0; i < work.length; i++) {
        const bx = work[i]
        if (bx.oneWay || bx.ph) continue
        if (x + HW > bx.l && x - HW < bx.r && bottom > bx.t && bottom - PLAYER_BODY_H < bx.b) {
          const nb = bottom + vy * DT
          if (Math.min(nb, bx.b) - Math.max(nb - PLAYER_BODY_H, bx.t) <= Math.abs(vy * DT) + 4 + 2) amb = true
          x = dir > 0 ? bx.l - HW : bx.r + HW
        }
      }
    }
    const prev = bottom
    bottom += vy * DT
    if (bottom - PLAYER_BODY_H < 0) { bottom = PLAYER_BODY_H; if (vy < 0) vy = 0 } // the world ceiling (Arcade world bounds collide at y = 0): jumps from high platforms are cut short
    for (let i = 0; i < work.length; i++) {
      const bx = work[i]
      if (bx.ph) continue
      if (x + HW > bx.l && x - HW < bx.r && bottom > bx.t && bottom - PLAYER_BODY_H < bx.b) {
        if (bx.oneWay) {
          if (vy > 0 && prev <= bx.t + ONEWAY_TOL) { if (trace) path.push([x, bx.t]); return { landed: i, x, bottom: bx.t, frames: f + 1, path, amb } }
          if (prev > bx.t + ONEWAY_TOL && prev <= bx.t + 4 + Math.abs(vy * DT) + 1) amb = true // Arcade's 4 px overlap bias may still land the player on the ledge (near the apex)
          continue // jumping up through it, or falling past it
        }
        if (vy > 0 && prev <= bx.t + 0.001) { if (trace) path.push([x, bx.t]); return { landed: i, x, bottom: bx.t, frames: f + 1, path, amb } }
        if (vy < 0) { bottom = bx.b + PLAYER_BODY_H; vy = 0 }
      }
    }
    if (trace) path.push([x, bottom])
    if (bottom > killY) return { landed: -1, x, bottom, frames: f + 1, path, amb }
  }
  return { landed: -1, x, bottom, frames: 700, path, amb }
}

// sampling grid for takeoffs
const HOLDS = [0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 72, 84, 96, 110, 9999]
export const T_SAMPLES = Array.from({ length: 24 }, (_, k) => k * 0.5) // start times (s) used when a moving platform is near

/** Every move family from platform src: yields { src, dst, x0, dir, jump, hold, frames, frac } for landings on a different platform.
 *  frac = share of start times (only sampled when a moving platform is near) for which this move lands on dst. */
export function* moves(boxes, src, { killY = 5000, step = 6, trace = false, nearX = 520 } = {}) {
  const s = boxes[src]
  if (s.mp) return // you leave a moving platform from one of its two end stations (phantom boxes)
  const near = []
  const map = []
  boxes.forEach((b, i) => { if (b.r > s.l - nearX && b.l < s.r + nearX || b.mp) { map.push(i); near.push(b) } })
  const local = map.indexOf(src)
  const hasDyn = near.some(b => b.mp)
  const tStart = s.ph ? [mplatEndTime(s.ph.mp, s.ph.end)] : null
  const xs = []
  for (let x = s.l; x <= s.r; x += step) xs.push(x)
  xs.push(s.r)
  for (const dir of [1, -1]) {
    for (const x0 of xs) {
      for (const jump of [true, false]) {
        // a walk-off only makes sense from the edge in the direction of travel
        if (!jump && !((dir > 0 && x0 >= s.r - step) || (dir < 0 && x0 <= s.l + step))) continue
        const startX = jump ? x0 : (dir > 0 ? s.r + 0.5 : s.l - 0.5)
        for (const hold of HOLDS) {
          if (!jump && hold === 0) continue
          if (!hasDyn) {
            const r = simulate(near, { x0: startX, bottom0: s.t, jump, dir, hold, killY, trace, t0: tStart ? tStart[0] : 0 })
            if (r.landed >= 0 && r.landed !== local) yield { src, dst: map[r.landed], x0: startX, dir, jump, hold, frames: r.frames, path: r.path, endX: r.x, frac: 1, amb: r.amb }
          } else {
            const counts = new Map(), first = new Map()
            for (const t0 of (tStart || T_SAMPLES)) {
              const r = simulate(near, { x0: startX, bottom0: s.t, jump, dir, hold, killY, trace, t0 })
              if (r.landed >= 0 && r.landed !== local) { counts.set(r.landed, (counts.get(r.landed) || 0) + 1); if (!first.has(r.landed)) first.set(r.landed, { r, t0 }) }
            }
            const K = tStart ? 1 : T_SAMPLES.length
            for (const [li, n] of counts) { const { r, t0 } = first.get(li); yield { src, dst: map[li], x0: startX, dir, jump, hold, frames: r.frames, path: r.path, endX: r.x, frac: n / K, t0, amb: r.amb } }
          }
        }
      }
    }
  }
}

/** Reachability graph: edges[src] = Map(dst -> best move info). Also returns a flat list of every successful move. */
export function buildGraph(boxes, opts = {}) {
  const edges = boxes.map(() => new Map())
  const count = boxes.map(() => new Map())
  for (let i = 0; i < boxes.length; i++) {
    for (const m of moves(boxes, i, opts)) {
      count[i].set(m.dst, (count[i].get(m.dst) || 0) + 1)
      const cur = edges[i].get(m.dst)
      if (!cur || (m.frac || 1) > (cur.frac || 1)) edges[i].set(m.dst, m)
    }
  }
  return { edges, count }
}

export function bfs(edges, from) {
  const seen = new Set([from]); const q = [from]; const parent = new Map()
  while (q.length) {
    const a = q.shift()
    for (const b of edges[a].keys()) if (!seen.has(b)) { seen.add(b); parent.set(b, a); q.push(b) }
  }
  return { seen, parent }
}

/** Hazard timing of one move: fraction of start times t0 (sampled every 1/30 s over the longest hazard period) with no contact. */
export function safeFraction(level, move, boxesTop, { period = 12, dtSample = 1 / 30, runup = 0.25 } = {}) {
  const path = move.path
  if (!path) return 1
  let safe = 0, total = 0
  for (let t0 = 0; t0 < period; t0 += dtSample) {
    total++
    let hit = false
    for (let f = 0; f < path.length && !hit; f += 2) {
      const [x, b] = path[f]
      if (hazardContact(level, t0 + runup + f * DT, playerBox(x, b))) hit = true
    }
    if (!hit) safe++
  }
  return safe / total
}
