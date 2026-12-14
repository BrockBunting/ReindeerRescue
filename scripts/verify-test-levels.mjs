#!/usr/bin/env node
// Reachability + hazard-timing verifier for the v6 prototype levels (src/game/TestLevels.js).
//   node scripts/verify-test-levels.mjs [--verbose]        (npm run verify:test-levels)
//
// What it proves (frame-accurate, same physics constants as the game, hazards evaluated by the SAME pure functions the game uses):
//  1. Every platform / ledge / pusher block is reachable from the start along real jump and walk-off moves (both directions are explored,
//     so ceilings, walls, vertical shafts and cave ledges are handled).
//  2. Every present can be collected: standing on a reachable platform, or (floating presents) by a simulated jump path.
//  3. Hazard timing: for every move on the route, the fraction of start times with no rotator / pusher contact is computed. Moves below
//     100 % are flagged "hazard-dependent"; a move needs >= 20 % safe start times (a window of at least ~0.5 s per cycle) to count as viable.
//     Everything must still be reachable using only viable moves.
//  4. Key spots (start, checkpoints, present platforms) can all reach each other (no soft-locks; pits are the only one-way trips).
//  5. Structural rules: hazards stand on platforms, numbers inside the design ranges, level size in range, no overlapping solids.
import { MAX_LEVEL } from '../src/game/config.js'
import { TEST_LEVELS } from '../src/game/TestLevels.js'
import { PLAYER_BODY_H, PLAYER_BODY_W } from '../src/game/physics.js'
import { ROTATOR, PUSHER, THROWER, pusherSolidBox, pusherHeadBox, pusherState, rotatorLength, hazardContact, playerBox, boxesOverlap } from '../src/game/hazards.js'
import { boxOf, buildGraph, bfs, moves, DT } from '../src/game/reachSim.js'

const VERBOSE = process.argv.includes('--verbose')
const MIN_SAFE = 0.2 // a hazard-timed move needs at least this share of safe start times
const t0 = Date.now()
let failures = 0
const fail = (lvl, msg) => { failures++; console.log('  FAIL  T' + lvl.id + ' ' + msg) }
const warn = (lvl, msg) => console.log('  note  T' + lvl.id + ' ' + msg)

// ---- hazard envelopes (cheap rejection before the expensive per-start-time loop) -----------------------------------------
function envelopes(level) {
  const out = []
  for (const r of level.rotators || []) { const R = rotatorLength(r) + ROTATOR.TIP_HIT + 4; out.push({ l: r.x - R, r: r.x + R, t: r.y - R, b: r.y + R }) }
  for (const p of level.pushers || []) { const e = pusherHeadBox(p, p.stroke), b = pusherHeadBox(p, 0); out.push({ l: Math.min(e.l, b.l), r: Math.max(e.r, b.r), t: e.t, b: e.b }) }
  return out
}
const pathNearHazard = (path, env) => path.some(([x, b]) => env.some(e => x + 14 > e.l && x - 14 < e.r && b > e.t && b - PLAYER_BODY_H < e.b))

// fraction of start times t0 (over a long window) for which the path never touches a hazard
function safeFraction(level, path, runup = 0.3) {
  const period = 24, dts = 1 / 20
  let safe = 0, total = 0
  for (let s = 0; s < period; s += dts) {
    total++
    let hit = false
    for (let f = 0; f < path.length && !hit; f += 2) hit = !!hazardContact(level, s + runup + f * DT, playerBox(path[f][0], path[f][1]))
    if (!hit) safe++
  }
  return safe / total
}

// run the whole platform at full speed, either direction (a worst case for walking through a hazard zone)
function walkFraction(level, box) {
  const best = []
  for (const dir of [1, -1]) {
    const path = []
    const x0 = dir > 0 ? box.l : box.r
    const n = Math.ceil((box.r - box.l) / (200 * DT))
    for (let i = 0; i <= n; i++) path.push([x0 + dir * Math.min(i * 200 * DT, box.r - box.l), box.t])
    best.push(safeFraction(level, path, 0))
  }
  return Math.max(...best)
}

const summary = []
const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7)
for (const level of TEST_LEVELS) {
  if (ONLY && String(level.id) !== ONLY) continue
  console.log('T' + level.id + '  ' + level.name + '   (' + level.worldWidth + ' x ' + level.worldHeight + ')')
  const plats = level.platforms
  const boxes = plats.map(boxOf)
  const pusherIdx = []
  for (const p of level.pushers || []) { pusherIdx.push(boxes.length); boxes.push(pusherSolidBox(p)) }
  const label = i => i < 0 ? 'none' : i < plats.length ? i + ':' + (plats[i].kind || 'plat') + '@' + Math.round(boxes[i].l) + ',' + Math.round(boxes[i].t) : 'pusher#' + (i - plats.length)
  const env = envelopes(level)

  // ---- structure -----------------------------------------------------------------------------------------------------
  if (level.worldWidth < 1920 && level.worldHeight > 600) fail(level, 'tall level narrower than 1920')
  if (level.worldHeight > 600 && (level.worldHeight < 1080 || level.worldHeight > 2160 || level.worldWidth < 1920 || level.worldWidth > 3840)) fail(level, 'vertical level size out of 1920-3840 x 1080-2160')
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]
    if (b.l < -0.5 || b.r > level.worldWidth + 0.5 || b.t < 0 || b.b > level.worldHeight + 0.5) fail(level, label(i) + ' outside the world')
    for (let j = 0; j < i; j++) if (boxesOverlap(boxes[j], b) && !(j < plats.length && i >= plats.length)) fail(level, label(j) + ' overlaps ' + label(i))
  }
  const standOn = (x, bottom) => boxes.findIndex(b => Math.abs(b.t - bottom) < 0.6 && x >= b.l && x <= b.r)
  level.rotators.forEach((r, i) => {
    if (r.segs < ROTATOR.MIN_SEGS || r.segs > ROTATOR.MAX_SEGS) fail(level, 'rotator ' + i + ' segments out of 3-5')
    if (r.dps < ROTATOR.MIN_DPS || r.dps > ROTATOR.MAX_DPS) fail(level, 'rotator ' + i + ' speed out of 60-140 deg/s')
    const hub = { l: r.x - 20, r: r.x + 20, t: r.y - 20, b: r.y + 20 }
    if (boxes.some(b => boxesOverlap(b, hub))) fail(level, 'rotator ' + i + ' hub is inside a solid')
  })
  level.pushers.forEach((p, i) => {
    if (p.stroke < PUSHER.MIN_STROKE || p.stroke > PUSHER.MAX_STROKE || p.stroke % PUSHER.SEG) fail(level, 'pusher ' + i + ' stroke ' + p.stroke + ' not a 16 px multiple in 64-128')
    if (p.cycle < PUSHER.MIN_CYCLE || p.cycle > PUSHER.MAX_CYCLE) fail(level, 'pusher ' + i + ' cycle out of 2.4-3.0 s')
    if (standOn(p.x, p.y + PUSHER.BASE / 2) < 0 || standOn(p.x - 20, p.y + PUSHER.BASE / 2) < 0 && standOn(p.x + 20, p.y + PUSHER.BASE / 2) < 0) fail(level, 'pusher ' + i + ' base does not stand on a platform')
  })
  level.throwers.forEach((t, i) => {
    if (t.windup < THROWER.MIN_WINDUP || t.windup > THROWER.MAX_WINDUP) fail(level, 'thrower ' + i + ' wind-up out of 0.5-0.7 s')
    if (t.speed < THROWER.MIN_SPEED || t.speed > THROWER.MAX_SPEED) fail(level, 'thrower ' + i + ' ball speed out of 220-300')
    if (t.cooldown < 2.0) fail(level, 'thrower ' + i + ' cooldown under 2 s')
    if (standOn(t.x, t.y + 23 + 1) < 0) fail(level, 'thrower ' + i + ' is not standing on a platform')
  })
  level.checkpoints.forEach((c, i) => { if (standOn(c.x, c.y) < 0) fail(level, 'checkpoint ' + i + ' is not on a platform') })

  // ---- start platform -------------------------------------------------------------------------------------------------
  const start = standOn(level.startX, level.startY + 40)
  if (start < 0) { fail(level, 'start is not standing on a platform'); continue }

  // ---- graph ------------------------------------------------------------------------------------------------------------
  const killY = level.killY
  const { edges } = buildGraph(boxes, { killY })
  const nEdges = edges.reduce((a, m) => a + m.size, 0)

  // hazard-aware edge quality: best safe fraction over a sample of that edge's moves
  const quality = boxes.map(() => new Map())
  let timedEdges = 0, minTimed = 1
  for (let s = 0; s < boxes.length; s++) {
    const byDst = new Map()
    for (const m of moves(boxes, s, { killY, trace: true })) {
      if (!byDst.has(m.dst)) byDst.set(m.dst, [])
      byDst.get(m.dst).push(m)
    }
    for (const [dst, list] of byDst) {
      // sample at most 14 moves, spread over the list
      const pick = list.length <= 14 ? list : Array.from({ length: 14 }, (_, k) => list[Math.floor(k * list.length / 14)])
      let best = 0
      for (const m of pick) {
        const f = env.length && pathNearHazard(m.path, env) ? safeFraction(level, m.path) : 1
        if (f > best) best = f
        if (best === 1) break
      }
      quality[s].set(dst, best)
      if (VERBOSE && best < 1) console.log('    move ' + label(s) + ' -> ' + label(dst) + ' safe ' + Math.round(best * 100) + '%')
      if (best < 1) { timedEdges++; minTimed = Math.min(minTimed, best) }
    }
  }
  const viable = boxes.map((_, s) => new Map([...edges[s]].filter(([d]) => (quality[s].get(d) ?? 1) >= MIN_SAFE)))

  // ---- presents ---------------------------------------------------------------------------------------------------------
  const reachAll = bfs(edges, start).seen
  const reachViable = bfs(viable, start).seen
  for (let i = 0; i < boxes.length; i++) if (!reachAll.has(i)) fail(level, label(i) + ' is unreachable even with no hazards')
  for (let i = 0; i < boxes.length; i++) if (reachAll.has(i) && !reachViable.has(i)) fail(level, label(i) + ' is only reachable through moves with < 20% safe timing')

  let stand = 0, jumpCollect = 0, guarded = 0
  const keyNodes = new Set([start])
  level.presents.forEach((pr, k) => {
    const pb = { l: pr.x - 18, r: pr.x + 18, t: pr.y - 18, b: pr.y + 18 }
    // standing: a reachable platform whose standing body can overlap the present (centre kept 2 px inside the platform edge)
    let host = -1
    for (let i = 0; i < boxes.length && host < 0; i++) {
      if (!reachViable.has(i)) continue
      const b = boxes[i]
      const cxMin = b.l + 2, cxMax = b.r - 2
      const overlapX = pb.r > cxMin - PLAYER_BODY_W / 2 && pb.l < cxMax + PLAYER_BODY_W / 2
      if (overlapX && pb.b > b.t - PLAYER_BODY_H + 2 && pb.t < b.t - 2) host = i
    }
    if (host >= 0) {
      stand++; keyNodes.add(host)
      // guarded by a hazard? (the present sits inside a hazard envelope)
      if (env.some(e => pb.r > e.l && pb.l < e.r && pb.b > e.t && pb.t < e.b)) {
        guarded++
        // can the player stand next to it for 0.3 s at some start time?
        let ok = false
        for (let s = 0; s < 24 && !ok; s += 1 / 20) {
          let hit = false
          for (let f = 0; f < 18 && !hit; f += 2) hit = !!hazardContact(level, s + f * DT, playerBox(Math.max(boxes[host].l + 2, Math.min(boxes[host].r - 2, pr.x)), boxes[host].t))
          if (!hit) ok = true
        }
        if (!ok) fail(level, 'present ' + k + ' can never be collected safely (hazard always on it)')
      }
      return
    }
    // floating / mid-air: any move from a reachable platform whose path touches the present box (shrunk 4 px)
    const shrunk = { l: pb.l + 4, r: pb.r - 4, t: pb.t + 4, b: pb.b - 4 }
    let found = false
    for (const s of reachViable) {
      for (const m of moves(boxes, s, { killY, trace: true })) {
        if (m.path.some(([x, b]) => boxesOverlap(playerBox(x, b), shrunk))) { found = true; keyNodes.add(s); break }
      }
      if (found) break
    }
    if (found) jumpCollect++
    else fail(level, 'present ' + k + ' at ' + Math.round(pr.x) + ',' + Math.round(pr.y) + ' cannot be collected')
  })
  level.checkpoints.forEach(c => { const n = standOn(c.x, c.y); if (n >= 0) keyNodes.add(n) })

  // ---- soft-lock check: key spots can all reach each other --------------------------------------------------------------
  for (const a of keyNodes) {
    const seen = bfs(viable, a).seen
    for (const b of keyNodes) if (!seen.has(b)) fail(level, 'one-way trip: ' + label(b) + ' cannot be reached again from ' + label(a) + ' (soft-lock risk)')
  }

  // ---- walking through hazard zones (platform traversals) -----------------------------------------------------------------
  let walkFlagged = 0
  boxes.forEach((b, i) => {
    if (!env.some(e => b.r > e.l && b.l < e.r && b.t - PLAYER_BODY_H < e.b && b.t > e.t)) return
    const f = walkFraction(level, b)
    if (f < 1) { walkFlagged++; if (VERBOSE) console.log('    walk ' + label(i) + ' safe start times ' + Math.round(f * 100) + '%') }
    if (f < MIN_SAFE && (plats[i] || {}).kind !== 'ledge') warn(level, 'walking the whole of ' + label(i) + ' has only ' + Math.round(f * 100) + '% safe start times (you can wait or jump around; informational)')
  })

  const caveArea = (level.caves || []).reduce((a, c) => a + c.w * (c.y + c.h - (c.ceil ?? c.y)), 0)
  const share = caveArea / (level.worldWidth * level.worldHeight)
  const row = { id: level.id, name: level.name, size: level.worldWidth + 'x' + level.worldHeight, solids: boxes.length, edges: nEdges,
    presents: level.presents.length + ' (' + stand + ' stand, ' + jumpCollect + ' jump, ' + guarded + ' guarded)',
    hazards: level.rotators.length + 'R ' + level.pushers.length + 'P ' + level.throwers.length + 'T', timed: timedEdges + (timedEdges ? ' (min ' + Math.round(minTimed * 100) + '% safe)' : ''), cave: Math.round(share * 100) + '%',
    checkpoints: level.checkpoints.length }
  summary.push(row)
  console.log('  ' + row.solids + ' solids, ' + row.edges + ' moves, presents ' + row.presents + ', hazards ' + row.hazards + ', hazard-dependent moves ' + row.timed + ', walk zones flagged ' + walkFlagged + ', cave ' + row.cave)
}

console.log('\nLEVELS  ' + TEST_LEVELS.length + ' prototype levels checked in ' + (Date.now() - t0) + ' ms (campaign MAX_LEVEL = ' + MAX_LEVEL + ', unaffected)')
if (failures) { console.log('FAILED: ' + failures + ' problem(s)'); process.exit(1) }
console.log('OK: every prototype level is completable; hazard-timed moves all have >= 20% safe start times.')
