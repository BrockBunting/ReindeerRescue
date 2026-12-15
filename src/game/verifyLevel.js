// Level verifier shared by scripts/verify-levels.mjs (all 25 levels), scripts/verify-test-levels.mjs (prototypes) and the seed search.
// Pure JS, no Phaser: everything it knows about the game comes from physics.js, hazards.js and reachSim.js (the same files the game runs).
//
// What it proves for one level (frame-accurate, the same constants and pure functions the engine uses):
//  1. structure: solids inside the world and not overlapping, hazard numbers in range, hazards stand on something, start / lanterns clear.
//  2. every solid (platform, ledge, one-way shelf, closed pusher block, moving platform stations) is reachable from the start;
//     a move needs >= MIN_SAFE (20 %) safe start times against rotators, pusher heads, thrower balls and (for a moving platform) the platform's own phase.
//  3. every present can be collected (stand, or a traced jump path for floating ones) using only viable moves; guarded presents can be taken safely.
//  4. no soft locks: start, lanterns and present hosts can all reach each other again (pits are respawns, never traps).
//  5. a blind run (a player who ignores every telegraph) is survivable with 3 hearts: expected hits along the route to every present.
//     Heart sources in the model: rotator arm/tip contact (1 heart, GameScene.damage) and snowballs. Pusher heads cost no heart but a shove can end in a pit,
//     so pusher contact is still treated as unsafe timing (conservative: >= 20 % safe start times past a pusher; the pit fall is the heart).
import { PLAYER_BODY_H, PLAYER_BODY_W } from './physics.js'
import {
  ROTATOR, PUSHER, THROWER, MPLAT, pusherSolidBox, pusherHeadBox, rotatorLength, hazardContact, playerBox, boxesOverlap,
  aimThrow, throwerPeriod, throwerHand, mplatX, mplatPeriod
} from './hazards.js'
import { boxOf, buildGraph, bfs, moves, DT } from './reachSim.js'

export const MIN_SAFE = 0.2
export const MAX_BLIND_HITS = 2 // expected hits of a blind run must stay at or under this (3 hearts)
const SENSE_PAD = 120

// ---- hazard envelopes (cheap rejection before the expensive per-start-time loop) -----------------------------------------
function envelopes(level) {
  const out = []
  for (const r of level.rotators || []) { const R = rotatorLength(r) + ROTATOR.TIP_HIT + 4; out.push({ l: r.x - R, r: r.x + R, t: r.y - R, b: r.y + R }) }
  for (const p of level.pushers || []) { const e = pusherHeadBox(p, p.stroke), b = pusherHeadBox(p, 0); out.push({ l: Math.min(e.l, b.l), r: Math.max(e.r, b.r), t: e.t, b: e.b }) }
  return out
}
const senseBoxes = level => (level.throwers || []).map(t => ({ l: t.x - THROWER.SENSE_X - SENSE_PAD, r: t.x + THROWER.SENSE_X + SENSE_PAD, t: t.y - THROWER.SENSE_Y - SENSE_PAD, b: t.y + THROWER.SENSE_Y + SENSE_PAD }))
const pathIn = (path, env) => path.some(([x, b]) => env.some(e => x + 14 > e.l && x - 14 < e.r && b > e.t && b - PLAYER_BODY_H < e.b))
const throwerBottom = t => t.y + 24 // the snowman stands on a surface at y + ENEMY_H/2 + 1

// rotator + pusher: fraction of start times with no contact along the path
function hazardSafe(level, path, runup = 0.3) {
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

// thrower balls: worst case schedule (always ready, period = windup + cooldown), sampled over every phase; balls stop at solids
function throwSafe(level, path, blockers) {
  const ths = level.throwers || []
  if (!ths.length) return 1
  const P = Math.max(...ths.map(throwerPeriod))
  const N = 20
  const len = path.length, tail = 36 // keep simulating 0.6 s after the path ends (standing on the landing spot before the next move)
  const at = f => path[Math.min(Math.max(f, 0), len - 1)]
  let safe = 0
  for (let k = 0; k < N; k++) {
    const phi = (P * k) / N
    let hit = false
    for (const th of ths) {
      if (hit) break
      const per = throwerPeriod(th), bottomT = throwerBottom(th)
      for (let r = (phi * per) / P + th.windup; r < (len + tail) * DT && !hit; r += per) {
        const fr = Math.round(r / DT), f0 = Math.round((r - th.windup) / DT)
        const [px, pb] = at(fr), [qx, qb] = at(f0)
        if (Math.abs(qx - th.x) >= THROWER.SENSE_X || Math.abs(qb - 32 - (th.y)) >= THROWER.SENSE_Y) continue // not in range when the wind-up started
        const [nx, nb] = at(fr + 1)
        const vx = fr + 1 < len ? (nx - px) / DT : 0, vy = fr + 1 < len ? (nb - pb) / DT : 0
        const dir = px - th.x >= 0 ? 1 : -1
        const hand = throwerHand(th, dir, bottomT)
        const v = aimThrow(hand.x, hand.y, px, pb - 22, vx, vy, th.speed)
        if (!v) continue
        for (let q = 1; q * DT < THROWER.LIFE_MS / 1000; q++) {
          const tau = q * DT
          const bx = hand.x + v.vx * tau, by = hand.y + v.vy * tau + 0.5 * THROWER.BALL_G * tau * tau
          if (blockers.some(b => bx > b.l && bx < b.r && by > b.t && by < b.b)) break
          const [cx, cb] = at(fr + q)
          const bl = cx - PLAYER_BODY_W / 2, br = cx + PLAYER_BODY_W / 2, bt = cb - PLAYER_BODY_H
          const dx = Math.max(bl - bx, 0, bx - br), dy = Math.max(bt - by, 0, by - cb)
          if (dx * dx + dy * dy < THROWER.BALL_HIT_R * THROWER.BALL_HIT_R) { hit = true; break }
          if (by > level.killY + 100) break
        }
      }
    }
    if (!hit) safe++
  }
  return safe / N
}

// Walking a platform in a hazard zone. Rotators / pushers: each zone is judged on its own (a player waits between zones), a run through one
// zone at full speed, either direction, must have >= MIN_SAFE safe start times. Throwers: the whole platform is one run (their balls follow you).
function walkRun(box, dir, a, b) {
  const lo = Math.max(box.l, a), hi = Math.min(box.r, b)
  const path = []
  const x0 = dir > 0 ? lo : hi
  const n = Math.ceil((hi - lo) / (200 * DT))
  for (let i = 0; i <= n; i++) path.push([x0 + dir * Math.min(i * 200 * DT, hi - lo), box.t])
  return path
}
function walkSafe(level, box, blockers, envs, sense) {
  let worst = 1
  for (const e of envs) {
    if (!(box.r > e.l && box.l < e.r && box.t - PLAYER_BODY_H < e.b && box.t > e.t)) continue
    const f = Math.max(...[1, -1].map(dir => hazardSafe(level, walkRun(box, dir, e.l - 30, e.r + 30), 0)))
    worst = Math.min(worst, f)
  }
  if (sense) {
    const f = Math.max(...[1, -1].map(dir => throwSafe(level, walkRun(box, dir, box.l, box.r), blockers)))
    worst = Math.min(worst, f)
  }
  return worst
}

/**
 * Verify one level. Returns { ok, failures[], notes[], stats, route }.
 *  stats: solids, moves, presents {stand, jump, guarded}, timedEdges, minTimed, throwEdges, minThrow, blind (expected hits), tourEdges, cave, mplat
 *  route: the no-hazard-needed tree edges (for scripts/qa-engine-reach.mjs): [{ src, dst, x0, dir, jump, hold, srcBox, dstBox }]
 */
export function verifyLevel(level, { verbose = false, label = String(level.id || level.num || '?').replace(/^L/, '') } = {}) {
  const failures = [], notes = []
  const fail = msg => failures.push('L' + label + ' ' + msg)
  const note = msg => notes.push('L' + label + ' ' + msg)
  const plats = level.platforms
  const rotators = level.rotators || [], pushers = level.pushers || [], throwers = level.throwers || [], checkpoints = level.checkpoints || [], mps = level.mplatforms || []
  const lv = { ...level, rotators, pushers, throwers, checkpoints }
  const boxes = plats.map(boxOf)
  const nPlat = boxes.length
  const pusherIdx = []
  for (const p of pushers) { pusherIdx.push(boxes.length); boxes.push(pusherSolidBox(p)) }
  const mpIdx = []
  mps.forEach(m => {
    const d = boxes.length
    boxes.push({ l: m.x0, r: m.x0 + MPLAT.W, t: m.y, b: m.y + MPLAT.H, oneWay: true, mp: m })
    boxes.push({ l: m.x0, r: m.x0 + MPLAT.W, t: m.y, b: m.y + MPLAT.H, oneWay: true, ph: { mp: m, end: 0 }, kind: 'station' })
    boxes.push({ l: m.x1, r: m.x1 + MPLAT.W, t: m.y, b: m.y + MPLAT.H, oneWay: true, ph: { mp: m, end: 1 }, kind: 'station' })
    mpIdx.push([d, d + 1, d + 2])
  })
  const nameOf = i => i < nPlat ? i + ':' + (plats[i].kind || (plats[i].isGround ? 'ground' : 'plat')) + '@' + Math.round(boxes[i].l) + ',' + Math.round(boxes[i].t)
    : i < nPlat + pushers.length ? 'pusher#' + (i - nPlat) : 'mplat#' + Math.floor((i - nPlat - pushers.length) / 3) + (((i - nPlat - pushers.length) % 3) ? '.end' + (((i - nPlat - pushers.length) % 3) - 1) : '')
  const label2 = i => (i < 0 ? 'none' : nameOf(i))
  const env = envelopes(lv)
  const sense = senseBoxes(lv)
  const blockers = boxes.filter((b, i) => !b.oneWay && !b.mp && !b.ph).map(b => ({ l: b.l, r: b.r, t: b.t, b: b.b }))

  // ---- structure -----------------------------------------------------------------------------------------------------
  const tall = level.worldHeight > 700
  if (tall && (level.worldHeight < 1080 || level.worldHeight > 2160 || level.worldWidth < 1920 || level.worldWidth > 3840)) fail('vertical level size out of 1920-3840 x 1080-2160')
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]
    if (b.ph) continue
    if (b.l < -0.5 || b.r > level.worldWidth + 0.5 || b.t < 0 || b.b > level.worldHeight + 0.5) fail(label2(i) + ' outside the world')
    for (let j = 0; j < i; j++) {
      if (boxes[j].ph || boxes[j].mp || b.mp) continue
      if (boxesOverlap(boxes[j], b) && !(j < nPlat && i >= nPlat) && !(boxes[j].oneWay || b.oneWay)) fail(label2(j) + ' overlaps ' + label2(i))
    }
  }
  const standOn = (x, bottom) => boxes.findIndex(b => !b.mp && Math.abs(b.t - bottom) < 0.6 && x >= b.l && x <= b.r)
  rotators.forEach((r, i) => {
    if (r.segs < ROTATOR.MIN_SEGS || r.segs > ROTATOR.MAX_SEGS) fail('rotator ' + i + ' segments out of 3-5')
    if (r.dps < ROTATOR.MIN_DPS || r.dps > ROTATOR.MAX_DPS) fail('rotator ' + i + ' speed out of 60-140 deg/s')
    const hub = { l: r.x - 20, r: r.x + 20, t: r.y - 20, b: r.y + 20 }
    if (boxes.some(b => !b.ph && !b.mp && boxesOverlap(b, hub))) fail('rotator ' + i + ' hub is inside a solid')
  })
  pushers.forEach((p, i) => {
    if (p.stroke < PUSHER.MIN_STROKE || p.stroke > PUSHER.MAX_STROKE || p.stroke % PUSHER.SEG) fail('pusher ' + i + ' stroke ' + p.stroke + ' not a 16 px multiple in 64-128')
    if (p.cycle < PUSHER.MIN_CYCLE || p.cycle > PUSHER.MAX_CYCLE) fail('pusher ' + i + ' cycle out of 2.4-3.0 s')
    if (standOn(p.x, p.y + PUSHER.BASE / 2) < 0 || standOn(p.x - 20, p.y + PUSHER.BASE / 2) < 0 && standOn(p.x + 20, p.y + PUSHER.BASE / 2) < 0) fail('pusher ' + i + ' base does not stand on a platform')
  })
  throwers.forEach((t, i) => {
    if (t.windup < THROWER.MIN_WINDUP || t.windup > THROWER.MAX_WINDUP) fail('thrower ' + i + ' wind-up out of 0.5-0.7 s')
    if (t.speed < THROWER.MIN_SPEED || t.speed > THROWER.MAX_SPEED) fail('thrower ' + i + ' ball speed out of 220-300')
    if (t.cooldown < 2.0) fail('thrower ' + i + ' cooldown under 2 s')
    if (standOn(t.x, t.y + 23 + 1) < 0) fail('thrower ' + i + ' is not standing on a platform')
  })
  checkpoints.forEach((c, i) => { if (standOn(c.x, c.y) < 0) fail('checkpoint ' + i + ' is not on a platform') })

  // ---- start platform + clear spawn spots --------------------------------------------------------------------------------
  const start = standOn(level.startX, level.startY + 40)
  if (start < 0) { fail('start is not standing on a platform'); return { ok: false, failures, notes, stats: {}, route: [] } }
  const spotClear = (x, bottom, name) => {
    for (let s = 0; s < 24; s += 1 / 20) if (hazardContact(lv, s, playerBox(x, bottom))) { fail(name + ' is inside a rotator / pusher zone at t=' + s.toFixed(2)); return }
    if (name === 'start' && sense.some((sb, i) => Math.abs(x - throwers[i].x) < THROWER.SENSE_X && Math.abs(bottom - throwerBottom(throwers[i])) < THROWER.SENSE_Y)) fail('start is inside a thrower sense box (spawn camping)')
  }
  spotClear(level.startX, boxes[start].t, 'start')
  checkpoints.forEach((c, i) => spotClear(c.x, c.y, 'checkpoint ' + i))

  // ---- graph: one pass, edges + hazard quality ----------------------------------------------------------------------------
  const killY = level.killY ?? level.worldHeight + 40
  const edges = boxes.map(() => new Map())
  const quality = boxes.map(() => new Map())
  const moveOf = boxes.map(() => new Map())
  let nMoves = 0, timedEdges = 0, minTimed = 1, throwEdges = 0, minThrow = 1, mpEdges = 0
  for (let s = 0; s < boxes.length; s++) {
    const byDst = new Map()
    for (const m of moves(boxes, s, { killY, trace: true })) {
      nMoves++
      if (!byDst.has(m.dst)) byDst.set(m.dst, [])
      byDst.get(m.dst).push(m)
    }
    for (const [dst, list] of byDst) {
      // clean moves (no platform-corner grazing, see reachSim 'amb') win ties; a grazing move is kept only when it is strictly safer or the only one
      const thin = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, k) => a[Math.floor(k * a.length / n)])
      const pick = [...thin(list.filter(m => !m.amb), 10), ...thin(list.filter(m => m.amb), 4)]
      let best = 0, bestH = 1, bestT = 1, bestMove = pick[0]
      for (const m of pick) {
        const fh = env.length && pathIn(m.path, env) ? hazardSafe(lv, m.path) : 1
        const ft = sense.length && pathIn(m.path, sense) ? throwSafe(lv, m.path, blockers) : 1
        const f = Math.min(fh, ft) * (m.frac ?? 1)
        if (f > best || (f === best && ((bestMove.amb && !m.amb) || (!!bestMove.amb === !!m.amb && (m.frac ?? 1) > (bestMove.frac ?? 1))))) { best = f; bestH = fh; bestT = ft; bestMove = m }
        if (best === 1 && !bestMove.amb) break
      }
      edges[s].set(dst, bestMove); moveOf[s].set(dst, bestMove)
      quality[s].set(dst, best)
      if (verbose && best < 1) console.log('    move ' + label2(s) + ' -> ' + label2(dst) + ' safe ' + Math.round(best * 100) + '%' + (bestT < 1 ? ' (throw ' + Math.round(bestT * 100) + '%)' : '') + ((bestMove.frac ?? 1) < 1 ? ' (platform phase ' + Math.round(bestMove.frac * 100) + '%)' : ''))
      if (best < 1) { timedEdges++; minTimed = Math.min(minTimed, best) }
      if (bestH < 1 && bestT < 1) { /* both */ }
      if (bestT < 1) { throwEdges++; minThrow = Math.min(minThrow, bestT) }
      if ((bestMove.frac ?? 1) < 1) mpEdges++
    }
  }
  // riding a moving platform: station <-> platform is free
  for (const [d, a, b] of mpIdx) for (const st of [a, b]) {
    const mv = { src: d, dst: st, frac: 1, ride: true }, mv2 = { src: st, dst: d, frac: 1, ride: true }
    edges[d].set(st, mv); quality[d].set(st, 1); edges[st].set(d, mv2); quality[st].set(d, 1)
  }
  const viable = boxes.map((_, s) => new Map([...edges[s]].filter(([d]) => (quality[s].get(d) ?? 1) >= MIN_SAFE)))

  // ---- reachability ---------------------------------------------------------------------------------------------------------
  const reachAll = bfs(edges, start).seen
  // the route tree prefers moves that do not graze a platform corner (see reachSim 'amb'); a grazing move is only used when nothing else reaches the platform
  const treeRes = (() => {
    const seen = new Set([start]), parent = new Map(), q = [start]
    const run = () => { while (q.length) { const x = q.shift(); for (const y of viable[x].keys()) if (!seen.has(y) && !moveOf[x].get(y)?.amb) { seen.add(y); parent.set(y, x); q.push(y) } } }
    run()
    for (let again = true; again;) {
      again = false
      for (const x of [...seen]) for (const y of viable[x].keys()) if (!seen.has(y)) { seen.add(y); parent.set(y, x); q.push(y); run(); again = true }
    }
    return { seen, parent }
  })()
  const reachViable = treeRes.seen
  for (let i = 0; i < boxes.length; i++) {
    if (boxes[i].ph) continue // stations are only reached through their moving platform
    if (!reachAll.has(i)) fail(label2(i) + ' is unreachable even with no hazards')
    else if (!reachViable.has(i)) fail(label2(i) + ' is only reachable through moves with < ' + MIN_SAFE * 100 + '% safe timing')
  }

  // ---- presents -----------------------------------------------------------------------------------------------------------------
  let stand = 0, jumpCollect = 0, guarded = 0
  const keyNodes = new Set([start])
  const hostOf = new Map() // present -> host node
  level.presents.forEach((pr, k) => {
    const pb = { l: pr.x - 18, r: pr.x + 18, t: pr.y - 18, b: pr.y + 18 }
    let host = -1
    for (let i = 0; i < boxes.length && host < 0; i++) {
      if (boxes[i].mp || boxes[i].ph || !reachViable.has(i)) continue
      const b = boxes[i]
      const cxMin = b.l + 2, cxMax = b.r - 2
      const overlapX = pb.r > cxMin - PLAYER_BODY_W / 2 && pb.l < cxMax + PLAYER_BODY_W / 2
      if (overlapX && pb.b > b.t - PLAYER_BODY_H + 2 && pb.t < b.t - 2) host = i
    }
    if (host >= 0) {
      stand++; keyNodes.add(host); hostOf.set(k, host)
      const inEnv = env.some(e => pb.r > e.l && pb.l < e.r && pb.b > e.t && pb.t < e.b)
      const inSense = sense.some((sb, i) => pb.r > throwers[i].x - THROWER.SENSE_X && pb.l < throwers[i].x + THROWER.SENSE_X && Math.abs(boxes[host].t - throwerBottom(throwers[i])) < THROWER.SENSE_Y)
      if (inEnv || inSense) {
        guarded++
        // can the player grab it safely: standing at the present for ~0.3 s with no contact (rotator/pusher) at some start time
        let ok = !inEnv
        for (let s = 0; s < 24 && !ok; s += 1 / 20) {
          let hit = false
          for (let f = 0; f < 18 && !hit; f += 2) hit = !!hazardContact(lv, s + f * DT, playerBox(Math.max(boxes[host].l + 2, Math.min(boxes[host].r - 2, pr.x)), boxes[host].t))
          if (!hit) ok = true
        }
        if (!ok) fail('present ' + k + ' can never be collected safely (hazard always on it)')
      }
      return
    }
    const shrunk = { l: pb.l + 4, r: pb.r - 4, t: pb.t + 4, b: pb.b - 4 }
    let found = false
    for (const s of reachViable) {
      if (boxes[s].mp) continue
      for (const m of moves(boxes, s, { killY, trace: true })) {
        if (m.path.some(([x, b]) => boxesOverlap(playerBox(x, b), shrunk))) {
          const fh = env.length && pathIn(m.path, env) ? hazardSafe(lv, m.path) : 1
          const ft = sense.length && pathIn(m.path, sense) ? throwSafe(lv, m.path, blockers) : 1
          if (Math.min(fh, ft) >= MIN_SAFE) { found = true; keyNodes.add(s); hostOf.set(k, s); break }
        }
      }
      if (found) break
    }
    if (found) jumpCollect++
    else fail('present ' + k + ' at ' + Math.round(pr.x) + ',' + Math.round(pr.y) + ' cannot be collected')
  })
  checkpoints.forEach(c => { const n = standOn(c.x, c.y); if (n >= 0) keyNodes.add(n) })

  // ---- soft-lock check ---------------------------------------------------------------------------------------------------------
  for (const a of keyNodes) {
    const seen = bfs(viable, a).seen
    for (const b of keyNodes) if (!seen.has(b)) fail('one-way trip: ' + label2(b) + ' cannot be reached again from ' + label2(a) + ' (soft-lock risk)')
  }

  // ---- walking through hazard zones (platform traversals) ----------------------------------------------------------------------
  let walkFlagged = 0
  boxes.forEach((b, i) => {
    if (b.mp || b.ph || b.oneWay) return
    const inEnv = env.some(e => b.r > e.l && b.l < e.r && b.t - PLAYER_BODY_H < e.b && b.t > e.t)
    const inSense = sense.some((sb, k) => b.r > throwers[k].x - THROWER.SENSE_X && b.l < throwers[k].x + THROWER.SENSE_X && Math.abs(b.t - throwerBottom(throwers[k])) < THROWER.SENSE_Y)
    if (!inEnv && !inSense) return
    const f = walkSafe(lv, b, blockers, env, inSense)
    if (f < 1) { walkFlagged++; if (verbose) console.log('    walk ' + label2(i) + ' safe ' + Math.round(f * 100) + '%') }
    if (f < MIN_SAFE) {
      if (b.r - b.l >= 300) fail('walking along ' + label2(i) + ' has only ' + Math.round(f * 100) + '% safe start times (a long traversal)')
      else note('walking the whole of ' + label2(i) + ' has only ' + Math.round(f * 100) + '% safe start times (short: jump or wait)')
    }
  })

  // ---- blind run: expected hits along the route to every present --------------------------------------------------------------
  const tour = new Set()
  const nodes = new Set([...hostOf.values()])
  for (const n of nodes) { let c = n; while (treeRes.parent.has(c)) { const p = treeRes.parent.get(c); tour.add(p + '>' + c); c = p } }
  let blind = 0, forced = 0, worst = 0
  for (const e of tour) {
    const [a, b] = e.split('>').map(Number)
    const q = quality[a].get(b) ?? 1
    blind += 1 - Math.min(1, q / (moveOf[a].get(b)?.frac ?? 1)) // the platform-phase share is timing the player controls, not a hit
    if (q < 1) worst++
    if (q <= 0) forced++
  }
  if (forced) fail('a required move has no safe start time')
  if (blind > MAX_BLIND_HITS) fail('blind run expects ' + blind.toFixed(1) + ' hits (> ' + MAX_BLIND_HITS + ')')

  const caveArea = (level.caves || []).reduce((a, c) => a + c.w * (c.y + c.h - (c.ceil ?? c.y)), 0)
  const stats = {
    solids: nPlat + pushers.length, moves: nMoves, presents: level.presents.length, stand, jump: jumpCollect, guarded, timedEdges, minTimed, throwEdges, minThrow, mpEdges,
    walkFlagged, blind, worst, tourEdges: tour.size, cave: caveArea / (level.worldWidth * level.worldHeight),
    hazards: rotators.length + 'R ' + pushers.length + 'P ' + throwers.length + 'T ' + mps.length + 'M'
  }
  // route for the engine replay: tree edges that need no timing and no moving platform
  const route = []
  for (const e of tour) {
    const [a, b] = e.split('>').map(Number)
    const m = moveOf[a].get(b)
    if (!m || m.ride || (m.frac ?? 1) < 1 || (quality[a].get(b) ?? 1) < 1 || boxes[a].mp || boxes[a].ph || boxes[b].mp || boxes[b].ph || boxes[a].oneWay && false) continue
    route.push({ src: a, dst: b, x0: m.x0, dir: m.dir, jump: m.jump, hold: m.hold, srcBox: boxes[a], dstBox: boxes[b] })
  }
  return { ok: failures.length === 0, failures, notes, stats, route }
}
