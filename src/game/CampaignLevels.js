// The 25 campaign levels = generator / templates + hazards, all seeded and verified (scripts/verify-levels.mjs, --fix re-seeds).
//  bands A-D  classic generator chain (+ a 'hazard yard' on the ground after the chain, hazards hanging over a few chain platforms,
//             pits in the floor from L7 / L9 / L10, side ledges for the off-path / high presents)
//  bands E-H  vertical climbs (ledgeRoute) and cave levels (surface -> shaft -> cave floor -> shaft -> surface) from the T5 / T6 templates
// A level is a pure function of (level number, attempt): the attempt only varies hazard placement / route seeds and is stored in levelSeeds.js.
import { generateClassic, START_X, ENEMY_H } from './LevelGenerator.js'
import { GROUND_TOP } from './physics.js'
import { planOf } from './levelPlan.js'
import { MPLAT, PUSHER } from './hazards.js'
import { rng, plat, slab, present, floating, thrower, pusher, rotator, lantern, ledgeRoute, topOf, leftOf, isOneWay, T } from './levelKit.js'

const THEMES = ['bg_night', 'bg_village', 'bg_aurora']
const snap16 = v => Math.round(v / 16) * 16
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)]
const shuffle = (rand, a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

// ---- floor layout: hazards, pits and free presents laid out left to right on one floor line ---------------------------------------
// items: [{ type: 'rot'|'push'|'thr'|'pit', ...spec }] in order. Returns the hazards, the pit ranges, the presents and where the run ends.
function layoutFloor({ x0, top, items, rand, teach, p3 = 0, avoid = [] }) {
  const out = { rotators: [], pushers: [], throwers: [], pits: [], presents: [], zones: [], end: x0 }
  let c = x0
  let flip = rand() < 0.5 ? 1 : -1
  let p3Left = p3
  for (const it of items) {
    if (it.type === 'rot') {
      const R = it.segs * 32
      let x = Math.round(c + R + 16)
      // a rotator's disc must stay clear of the chain platforms hanging over the floor: slide right until it does
      const clearAt = xx => !avoid.some(b => xx + R + 22 > b.l && xx - R - 22 < b.r && top - 64 + R + 22 > b.t && top - 64 - R - 22 < b.b)
      for (let k = 0; k < 120 && !clearAt(x); k++) x += 16
      out.rotators.push(rotator(x, top - 64, it.segs, it.dps, (flip = -flip), { angle0: +(rand() * Math.PI * 2).toFixed(2) }))
      if (teach || p3Left <= 0) out.presents.push(present(x + R + 50, top))
      else { p3Left--; out.presents.push(present(x + Math.round(R * 0.55), top)) } // inside the arm's sweep: needs a timed grab
      out.zones.push({ l: x - R - 28, r: x + R + 28 })
      c = x + R + 34
    } else if (it.type === 'push') {
      const reach = 24 + it.stroke + 24
      const dir = teach ? 1 : (rand() < 0.5 ? 1 : -1)
      let x = Math.round(c + (dir > 0 ? 34 : reach + 10)) // only the plate's side needs room
      // the closed pusher is a 48 gp block you can stand on: keep chain platforms from squashing its top (needs 44 gp of headroom)
      const clearP = xx => !avoid.some(b => xx + 30 + reach > b.l && xx - 30 - reach < b.r && b.b > top - 48 - 46 && b.t < top)
      for (let k = 0; k < 160 && !clearP(x); k++) x += 16
      out.pushers.push(pusher(x, top, dir, it.stroke, { cycle: it.cycle, phase: +(rand() * it.cycle).toFixed(2) }))
      out.presents.push(present(x + dir * (reach + 56), top)) // behind the plate: reachable after being pushed (teach) / a timed grab
      out.zones.push({ l: x - (dir > 0 ? 30 : reach + 6), r: x + (dir > 0 ? reach + 6 : 30) })
      c = x + (dir > 0 ? reach + 60 : 70)
    } else if (it.type === 'thr') {
      const x = Math.round(c + 60)
      out.throwers.push(thrower(x, top, { windup: it.windup, speed: it.speed, cooldown: it.cooldown, phase: +(rand() * 2).toFixed(2) }))
      out.presents.push(present(x + 110, top))
      out.zones.push({ l: x - 40, r: x + 40 })
      c = x + 130
    } else if (it.type === 'pit') {
      out.pits.push({ l: Math.round(c), r: Math.round(c + it.w), mp: !!it.mp })
      c += it.w + 100
    }
  }
  out.end = c
  return out
}

// hazard items from the plan (floor ones only; 'c' ones hang over a chain platform / route ledge)
function floorItems(plan, rand, { pitW = 128, mp = false } = {}) {
  const hz = []
  for (const [segs, dps, on] of plan.rot) if (on !== 'c') hz.push({ type: 'rot', segs, dps })
  for (const [stroke, cycle, on] of plan.push) if (on !== 'c') hz.push({ type: 'push', stroke, cycle })
  for (const [windup, speed, cooldown, on] of plan.thr) if (on !== 'c') hz.push({ type: 'thr', windup, speed, cooldown })
  if (!plan.teach) shuffle(rand, hz)
  const items = []
  const pits = mp ? 1 : plan.pits
  hz.forEach((h, i) => {
    items.push(h)
    if (pits > 0 && i === Math.min(hz.length - 1, Math.floor(hz.length / 2)) && !items.some(x => x.type === 'pit')) items.push({ type: 'pit', w: pitW, mp })
  })
  if (pits > 0 && !items.some(x => x.type === 'pit')) items.push({ type: 'pit', w: pitW, mp })
  return items
}

// a ledge beside 'host' (one jump away) for off-path (rise 0-30) and high (rise 56-80) presents; null if it would not fit
function sideLedge(platforms, host, rand, rise, kind = 'plat') {
  const hl = leftOf(host), hr = hl + host.width, ht = topOf(host)
  const w = kind === 'plat' ? snap16(64 + rand() * 32) : Math.max(64, Math.round((64 + rand() * 32) / 32) * 32)
  for (const side of rand() < 0.5 ? [1, -1] : [-1, 1]) {
    const gap = snap16(48 + rand() * 24)
    const left = side > 0 ? hr + gap : hl - gap - w
    const top = ht - rise
    if (top < 150 || left < 60) continue
    const nb = { l: left - 20, r: left + w + 20, t: top - 56, b: top + 22 }
    const clash = platforms.some(p => { const b = { l: leftOf(p), r: leftOf(p) + p.width, t: topOf(p), b: topOf(p) + p.height }; return nb.l < b.r && nb.r > b.l && nb.t < b.b && nb.b > b.t })
    // the jump from the host to the ledge needs clear air above it (full jump, 128 gp apex + the 44 gp body)
    const arc = { l: Math.min(hl, left) - 8, r: Math.max(hr, left + w) + 8, t: top - 176, b: top - 40 }
    const blocked = platforms.some(p => { if (p === host) return false; const b = { l: leftOf(p), r: leftOf(p) + p.width, t: topOf(p), b: topOf(p) + p.height }; return arc.l < b.r && arc.r > b.l && arc.t < b.b && arc.b > b.t })
    if (clash || blocked) continue
    return plat(left, top, w, kind)
  }
  return null
}

// ---- bands A-D ---------------------------------------------------------------------------------------------------------------------
function classic(n, plan, attempt) {
  const rand = rng(n * 104729 + 977 + attempt * 7919)
  const base = generateClassic(n)
  const G = GROUND_TOP
  if (plan.rot.length + plan.push.length + plan.thr.length === 0) return { ...base, num: n, chainCount: base.platforms.length - 1 }
  const chain = base.platforms.slice(1)
  const chainRight = Math.max(...chain.map(p => p.x + p.width / 2))
  const used = new Set()
  const rotators = [], pushers = [], throwers = []
  const presents = base.presents.slice()
  let enemies = base.enemies.slice()
  const extraPlats = []

  // hazards over / on chain platforms (never the first two, never the same platform twice)
  const chainHost = (needW) => {
    const cands = chain.map((p, i) => i).filter(i => i >= 2 && !used.has(i) && chain[i].width >= needW)
    if (!cands.length) return null
    const i = pick(rand, cands)
    used.add(i)
    const p = chain[i], top = topOf(p)
    enemies = enemies.filter(e => !(e.minX >= leftOf(p) && e.maxX <= leftOf(p) + p.width))
    return { p, top, i }
  }
  for (const [segs, dps, on] of plan.rot) if (on === 'c') { const h = chainHost(80); if (h) rotators.push(rotator(Math.round(h.p.x), h.top - 70, segs, dps, rand() < 0.5 ? 1 : -1, { angle0: +(rand() * 6.28).toFixed(2) })) }
  for (const [stroke, cycle, on] of plan.push) if (on === 'c') { const h = chainHost(stroke + 72); if (h) pushers.push(pusher(Math.round(leftOf(h.p) + 28), h.top, 1, stroke, { cycle, phase: +(rand() * cycle).toFixed(2) })) }
  for (const [windup, speed, cooldown, on] of plan.thr) if (on === 'c') { const h = chainHost(110); if (h) throwers.push(thrower(Math.round(h.p.x), h.top, { windup, speed, cooldown, phase: +(rand() * 2).toFixed(2) })) }

  // the hazard yard on the ground, right of the chain
  const avoid = chain.map(p => ({ l: leftOf(p), r: leftOf(p) + p.width, t: topOf(p), b: topOf(p) + p.height }))
  const lay = layoutFloor({ x0: 520, top: G, items: floorItems(plan, rand), rand, teach: !!plan.teach, p3: plan.p3, avoid })
  rotators.push(...lay.rotators); pushers.push(...lay.pushers); throwers.push(...lay.throwers); presents.push(...lay.presents)
  const stairs = plan.p2 > 0 // P2: a two-step stair at the end of the floor run, the present is on the top step
  const stairX = Math.max(Math.round(lay.end + 40), Math.round(chainRight + 80))
  const W = Math.max(base.worldWidth, Math.round(stairX + (stairs ? 360 : 160) + 140))
  presents.push(present(W - 150, G))
  if (stairs) {
    const s1 = plat(stairX, G - 72, 96), s2 = plat(stairX + 96 + 64, G - 144, 96)
    extraPlats.push(s1, s2); presents.push(present(s2.x, G - 144))
  }

  // ground with pits cut out (platforms[0] stays the first ground segment)
  const ground = []
  let from = 0
  for (const pit of lay.pits) { ground.push(slab(from, G, pit.l - from, 80)); from = pit.r }
  ground.push(slab(from, G, W - from, 80))
  const platforms = [...ground.slice(0, 1), ...chain, ...ground.slice(1)]

  // side ledges: P1 (off-path) and P2 (high)
  const hosts = chain.filter((p, i) => !used.has(i) && i >= 1)
  const addSide = (rise) => {
    for (let k = 0; k < 8; k++) {
      const h = pick(rand, hosts)
      const l = sideLedge([...platforms, ...extraPlats], h, rand, rise)
      if (l) { extraPlats.push(l); presents.push(present(l.x, topOf(l))); return }
    }
  }
  for (let i = 0; i < plan.p1; i++) addSide(Math.round(rand() * 24 / 8) * 8)
  platforms.push(...extraPlats)

  const checkpoints = []
  if (plan.cp) {
    const seg = ground.find(g => g.width > 400 && g.x - g.width / 2 > chainRight) || ground[ground.length - 1]
    let cx = Math.round(Math.max(leftOf(seg) + 60, Math.min(leftOf(seg) + seg.width - 60, chainRight + 40)))
    for (let k = 0; k < 400 && (lay.zones.some(z => cx > z.l - 50 && cx < z.r + 50) || lay.pits.some(pt => cx > pt.l - 60 && cx < pt.r + 60)); k++) cx += 16
    checkpoints.push(lantern(cx, G))
  }
  return {
    ...base, num: n, platforms, chainCount: chain.length, presents, enemies, rotators, pushers, throwers, checkpoints, caves: [],
    worldWidth: W, killY: base.worldHeight + 40
  }
}

// ---- route decoration (vertical + shaft routes) -----------------------------------------------------------------------------------------
// choose ledges for hazards, lanterns and presents; every pick keeps 3 ledges of air to the next one
function decorateRoute(route, plan, rand, { minIdx = 3, hazards = true, cpIdx = [], solids = [] } = {}) {
  const blocked = new Set()
  const n = route.length
  const out = { rotators: [], pushers: [], throwers: [], hosts: [], checkpoints: [] }
  const block = (i, r = 2) => { for (let k = i - r; k <= i + r; k++) blocked.add(k) }
  for (const i of cpIdx) { block(i, 0); out.checkpoints.push(lantern(Math.round(route[i].x), topOf(route[i]))) }
  if (!hazards) return out
  const pickIdx = (ok, wide = 1) => {
    for (const rad of [wide, 1, 0]) {
      const c = []
      for (let i = minIdx; i < n - 1; i++) if (!blocked.has(i) && ok(route[i]) && (rad >= 1 || !cpIdx.includes(i))) c.push(i)
      if (!c.length) continue
      const i = pick(rand, c)
      block(i, rad)
      return i
    }
    return -1
  }
  const list = []
  for (const [segs, dps] of plan.rot) list.push(['rot', segs, dps])
  for (const [stroke, cycle] of plan.push) list.push(['push', stroke, cycle])
  for (const [windup, speed, cooldown] of plan.thr) list.push(['thr', windup, speed, cooldown])
  shuffle(rand, list)
  for (const h of list) {
    if (h[0] === 'rot') {
      const hubFree = p => { const hub = { l: p.x - 24, r: p.x + 24, t: topOf(p) - 94, b: topOf(p) - 46 }; return !solids.some(q => { const b = { l: leftOf(q), r: leftOf(q) + q.width, t: topOf(q), b: topOf(q) + q.height }; return hub.l < b.r && hub.r > b.l && hub.t < b.b && hub.b > b.t }) }
      const i = pickIdx(hubFree); if (i < 0) continue
      const p = route[i]
      out.rotators.push(rotator(Math.round(p.x), topOf(p) - 70, h[1], h[2], rand() < 0.5 ? 1 : -1, { angle0: +(rand() * 6.28).toFixed(2) })); out.hosts.push(i)
    } else if (h[0] === 'push') {
      const i = pickIdx(p => p.width >= 112); if (i < 0) continue
      const p = route[i], dir = rand() < 0.5 ? 1 : -1
      const x = dir > 0 ? leftOf(p) + 28 : leftOf(p) + p.width - 28
      out.pushers.push(pusher(Math.round(x), topOf(p), dir, h[1], { cycle: h[2], phase: +(rand() * h[2]).toFixed(2) })); out.hosts.push(i)
    } else {
      const i = pickIdx(p => p.width >= 96, 2); if (i < 0) continue
      const p = route[i]
      out.throwers.push(thrower(Math.round(p.x), topOf(p), { windup: h[1], speed: h[2], cooldown: h[3], phase: +(rand() * 2).toFixed(2) })); out.hosts.push(i)
    }
  }
  return out
}

// ---- vertical template (bands E, G, H) ---------------------------------------------------------------------------------------------------
function vertical(n, plan, attempt) {
  const rand = rng(n * 104729 + 31 + attempt * 7919)
  const W = plan.W, H = plan.H, G = H - 80
  const route = ledgeRoute(n * 131 + attempt * 17 + 3, {
    x: 300, top: G, count: 200, untilTop: 220, minX: 160, maxX: W - 200, rise: true, width: [104, 152],
    kind: i => (i % 2 ? 'oneway_snow' : 'plat'), stepY: H <= 1080 ? [40, 64] : [48, 80]
  })
  const len = route.length
  const platforms = []
  let pit = null
  if (plan.pits) { const px = Math.round(W * 0.3 / 16) * 16; pit = { l: px, r: px + 128 } }
  if (pit) { platforms.push(slab(0, G, pit.l, 80), slab(pit.r, G, W - pit.r, 80)) } else platforms.push(slab(0, G, W, 80))
  platforms.push(...route)
  const cpIdx = plan.cp ? Array.from({ length: plan.cp }, (_, k) => Math.round(len * (k + 1) / (plan.cp + 1))) : []
  const dec = decorateRoute(route, plan, rand, { minIdx: plan.teach === 'vert' ? Math.floor(len / 2) + 1 : 3, cpIdx, solids: [...platforms] })
  const presents = [present(200, G), present(W - 200, G)]
  for (let i = 1; i < len; i += 3) presents.push(present(route[i].x, topOf(route[i])))
  presents.push(present(route[len - 1].x, topOf(route[len - 1])))
  // P3: presents on hazard-bearing ledges; P1: side ledges; P4: floating above a ledge
  for (const i of dec.hosts.slice(0, plan.p3)) if (!presents.some(p => Math.abs(p.x - route[i].x) < 1 && Math.abs(p.y - (topOf(route[i]) - 28 + 11)) < 1)) presents.push(present(route[i].x, topOf(route[i])))
  const extra = []
  const sides = [...Array(plan.p1).keys()]
  for (const k of sides) for (let tries = 0; tries < 10; tries++) {
    const i = 2 + Math.floor(rand() * (len - 4))
    if (dec.hosts.includes(i)) continue
    const hubs = dec.rotators.map(r => ({ x: r.x, y: r.y, width: 64, height: 64 })) // keep rotator hubs clear of the new ledge
    const l = sideLedge([...platforms, ...extra, ...hubs], route[i], rand, 0, 'plat')
    if (l) { extra.push(l); presents.push(present(l.x, topOf(l))); break }
  }
  platforms.push(...extra)
  for (let k = 0; k < plan.p4; k++) { const i = 4 + Math.floor(rand() * (len - 8)); presents.push(floating(Math.round(route[i].x), topOf(route[i]) - 76)) }
  const dummy = (plan.thr.length + plan.rot.length + plan.push.length) // keep lint quiet about unused
  void dummy
  return {
    num: n, platforms, presents, enemies: [], startX: START_X, startY: G - 40, worldWidth: W, worldHeight: H, bgTheme: 'bg_night', killY: H + 40,
    rotators: dec.rotators, pushers: dec.pushers, throwers: dec.throwers, checkpoints: dec.checkpoints, caves: [], _route: len
  }
}

// ---- cave template (bands F, G, H) ------------------------------------------------------------------------------------------------------
function cave(n, plan, attempt) {
  const rand = rng(n * 104729 + 53 + attempt * 7919)
  const H = plan.H, S = 420, CF = H - 120
  const mp = !!plan.mp
  const noHaz = !(plan.rot.length + plan.push.length + plan.thr.length)
  const items = noHaz ? [] : floorItems(plan, rand, { pitW: mp ? 240 : 176, mp })
  if (noHaz && plan.pits) items.push({ type: 'pit', w: 176 })
  const lay = layoutFloor({ x0: 860, top: CF, items, rand, teach: false, p3: plan.p3 })
  const sx1 = 560, sx2 = Math.max(plan.W - 680, Math.round((lay.end + 40) / 32) * 32)
  const W = sx2 + 240 + 360
  const down = ledgeRoute(n * 131 + attempt * 17 + 5, { x: sx1 + 8, top: S + 100, untilTop: CF - 64, minX: sx1 + 8, maxX: sx1 + 232, rise: false, kind: 'oneway_cave', width: [96, 104], gap: [32, 56], stepY: [64, 76] })
  const up = ledgeRoute(n * 131 + attempt * 17 + 6, { x: sx2 + 8, top: CF, untilTop: S + 84, minX: sx2 + 8, maxX: sx2 + 232, rise: true, kind: 'oneway_cave', width: [96, 104], gap: [32, 56], stepY: [64, 76] })
  const platforms = [slab(0, S, sx1, 100), slab(sx1 + 240, S, sx2 - sx1 - 240, 100), slab(sx2 + 240, S, W - sx2 - 240, 100)]
  let from = 0
  for (const pit of lay.pits) { platforms.push(slab(from, CF, pit.l - from, 120, 'ice')); from = pit.r }
  platforms.push(slab(from, CF, W - from, 120, 'ice'))
  platforms.push(...down, ...up)
  const mplatforms = []
  for (const pit of lay.pits) {
    if (pit.mp) mplatforms.push({ x0: pit.l, x1: pit.r - MPLAT.W, y: CF, phase: +(rand() * 4).toFixed(1) })
    else platforms.push(plat(Math.round((pit.l + pit.r) / 2 - 48), CF - 80, 96, 'oneway_cave')) // stepping stone
  }
  // cave ledges (off-path presents) between the hazards: P1, floating P4 above them
  const presents = [present(300, S), present(W - 300, S), ...lay.presents, present(down[Math.min(5, down.length - 1)].x, topOf(down[Math.min(5, down.length - 1)])),
    present(up[Math.min(4, up.length - 1)].x, topOf(up[Math.min(4, up.length - 1)])), present(up[Math.min(9, up.length - 1)].x, topOf(up[Math.min(9, up.length - 1)]))]
  // more to collect: the surface run and floor gaps (clear of hazard zones and pits), every 4th ledge of both shafts
  for (let x = 1150; x < sx2 - 200; x += 520) presents.push(present(x, S))
  for (let x = 1000; x < lay.end - 60; x += 300) {
    if (lay.zones.some(z => x > z.l - 24 && x < z.r + 24) || lay.pits.some(pt => x > pt.l - 40 && x < pt.r + 40)) continue
    presents.push(present(x, CF))
  }
  for (const route of [down, up]) for (let i = 2; i < route.length - 1; i += 4) if (!presents.some(p => Math.abs(p.x - route[i].x) < 1 && Math.abs(p.y - (topOf(route[i]) - 17)) < 20)) presents.push(present(route[i].x, topOf(route[i])))
  const ledgeXs = []
  const nLedges = Math.max(plan.p1 + plan.p4, 1)
  for (let k = 0; k < nLedges; k++) {
    const x = Math.round((960 + ((k + 0.5) * (lay.end - 1000)) / nLedges) / 32) * 32
    const top = CF - (k % 2 ? 112 : 96)
    const clash = platforms.some(p => !p.isGround && p.kind !== 'ice' && Math.abs(p.x - (x + 64)) < p.width / 2 + 100 && Math.abs(topOf(p) - top) < 80)
    const onPit = lay.pits.some(pt => x + 128 > pt.l - 20 && x < pt.r + 20)
    const inZone = lay.zones.some(z => x + 128 > z.l - 10 && x < z.r + 10)
    if (clash || onPit || inZone) continue
    const l = plat(x, top, 128, 'oneway_cave')
    platforms.push(l); ledgeXs.push(l)
    if (k < plan.p1) presents.push(present(l.x, top)); else presents.push(floating(l.x, top - 76))
  }
  const checkpoints = []
  if (plan.cp) {
    // lanterns stand in the gaps between hazard zones / pits (spread along the run)
    const gaps = []
    for (let x = 900; x < lay.end; x += 16) if (!lay.zones.some(z => x > z.l - 40 && x < z.r + 40) && !lay.pits.some(pt => x > pt.l - 60 && x < pt.r + 60)) gaps.push(x)
    for (let k = 0; k < plan.cp && gaps.length; k++) checkpoints.push(lantern(gaps[Math.min(gaps.length - 1, Math.floor(((k + 0.5) * gaps.length) / plan.cp))], CF))
  }
  return {
    num: n, platforms, presents, enemies: [], startX: START_X, startY: S - 40, worldWidth: W, worldHeight: H, bgTheme: 'bg_night', killY: H + 40,
    rotators: lay.rotators, pushers: lay.pushers, throwers: lay.throwers, checkpoints, mplatforms: mplatforms.length ? mplatforms : undefined,
    caves: [{ x: 0, y: S, w: W, h: H - S, ceil: S + 100 }], caveTheme: plan.theme || 'cave',
    shafts: [{ x0: sx1, x1: sx1 + 240, lidTop: S }, { x0: sx2, x1: sx2 + 240, lidTop: S }]
  }
}

export function buildCampaignLevel(n, attempt = 0) {
  const plan = planOf(n)
  let L
  if (plan.tpl === 'vert') L = vertical(n, plan, attempt)
  else if (plan.tpl === 'cave') L = cave(n, plan, attempt)
  else L = classic(n, plan, attempt)
  if (!L.bgTheme || L.bgTheme === undefined) L.bgTheme = THEMES[(n - 1) % THEMES.length]
  L.num = n
  L.band = plan.band.id
  L.attempt = attempt
  return L
}
void ENEMY_H; void PUSHER; void T
