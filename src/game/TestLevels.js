// Prototype levels for the v6 mechanics (rotators, pushers, snowball throwers, harder presents, vertical / ice-cave levels).
// They are NOT part of the 25-level campaign: they are only reachable in a debug session via  /?debug&test=1..N
// (see GameScene / BootScene). Every level is verified by scripts/verify-test-levels.mjs (reachability, hazard timing, presents).
//
// Level format = the generator's format plus: kind on platforms, rotators, pushers, throwers, checkpoints, caves, killY.
import { PLATFORM_H } from './physics.js'
import { PRESENT_OFFSET, ENEMY_H, START_X } from './LevelGenerator.js'
import { PUSHER, ROTATOR, THROWER } from './hazards.js'

const T = PLATFORM_H
const GROUND_H = 80

// ---- tiny builders (left edge + surface top; everything snaps to the 16 px design grid by hand) ----
// one-way shelves ('oneway_cave' / 'oneway_snow') are 13 gp thick, a multiple of 32 wide (>= 64): image top = collision line
const isOneWay = kind => typeof kind === 'string' && kind.startsWith('oneway')
const plat = (left, top, w, kind = 'plat') => isOneWay(kind)
  ? { x: left + w / 2, y: top + 6.5, width: w, height: 13, kind }
  : { x: left + w / 2, y: top + T / 2, width: w, height: T, kind }
const slab = (left, top, w, h = GROUND_H, kind = 'ground') => ({ x: left + w / 2, y: top + h / 2, width: w, height: h, kind, isGround: kind === 'ground' })
const present = (x, top) => ({ x, y: top - PRESENT_OFFSET + T / 2 }) // standing on a platform whose surface is at 'top'
const floating = (x, y) => ({ x, y, floating: true })
const patrol = (left, top, w, speed = 38, dir = 1) => ({ x: left + w / 2, y: top - ENEMY_H / 2 - 1, minX: left + 20, maxX: left + w - 20, platformWidth: w, speed, direction: dir })
const thrower = (x, top, o = {}) => ({ x, y: top - ENEMY_H / 2 - 1, windup: THROWER.WINDUP, speed: 260, cooldown: 2.6, phase: 0, ...o })
const pusher = (x, top, dir, stroke, o = {}) => ({ x, y: top - PUSHER.BASE / 2, dir, stroke, cycle: 2.7, phase: 0, ...o })
const rotator = (x, y, segs, dps, dir = 1, o = {}) => ({ x, y, segs, dps, dir, angle0: 0, ...o })
const lantern = (x, top) => ({ x, y: top })

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// A seeded zig-zag of ledges between x range [minX, maxX], rising (dir=-1: top decreases) or descending, one ledge at a time.
// Rises are <= 80 px, drops <= 80 px (both ways climbable), gaps <= 70% of the flat reach, so every step has generous slack.
function ledgeRoute(seed, { x, top, count = 60, untilTop = null, minX, maxX, rise = true, kind = 'plat', width = [96, 140], stepY = [48, 80], gap = [40, 96] }) {
  const rand = rng(seed)
  const out = []
  let dir = 1
  let left = x, t = top
  for (let i = 0; i < count; i++) {
    const k = typeof kind === 'function' ? kind(i) : kind
    let w = Math.round((width[0] + rand() * (width[1] - width[0])) / 16) * 16
    if (isOneWay(k)) w = Math.max(64, Math.round(w / 32) * 32)
    const dy = Math.round((stepY[0] + rand() * (stepY[1] - stepY[0])) / 8) * 8
    const g = Math.round((gap[0] + rand() * (gap[1] - gap[0])) / 8) * 8
    let nl
    if (dir > 0) nl = left + (out.length ? out[out.length - 1].width : 0) + g
    else nl = left - g - w
    if (nl < minX || nl + w > maxX) { dir = -dir; if (dir > 0) nl = left + (out.length ? out[out.length - 1].width : 0) + g; else nl = left - g - w; if (nl < minX || nl + w > maxX) nl = Math.max(minX, Math.min(maxX - w, nl)) }
    t = rise ? t - dy : t + dy
    if (untilTop !== null) t = rise ? Math.max(t, untilTop) : Math.min(t, untilTop)
    out.push(plat(nl, t, w, k))
    left = nl
    if (untilTop !== null && t === untilTop) break
  }
  return out
}
const topOf = p => p.y - p.height / 2
const leftOf = p => p.x - p.width / 2

// =====================================================================================================================
// T1  Rotator Row: three bottomless pits, rotators over the pits and over a ledge, a present guarded by a fast arm.
function t1() {
  const H = 600, G = 520
  const platforms = [
    slab(0, G, 760), slab(900, G, 600), slab(1660, G, 740),
    plat(300, 440, 120), plat(540, 400, 112),
    plat(1040, 420, 128), plat(1240, 360, 128),
    plat(1830, 420, 112), plat(2010, 360, 112)
  ]
  return {
    id: 1, name: 'Rotator Row', blurb: 'Rotators over pits and ledges. Arms never hurt: they throw you.',
    platforms, worldWidth: 2400, worldHeight: H, bgTheme: 'bg_night', startX: START_X, startY: G - 40, killY: H + 40,
    presents: [present(360, 440), present(600, 400), present(1000, G), present(1104, 420), present(1304, 360), present(1700, G), floating(830, 450), present(1886, 420), present(2066, 360)],
    enemies: [],
    rotators: [rotator(330, 340, 3, 60, 1), rotator(830, 290, 4, 70, -1), rotator(1280, 220, 5, 120, 1, { angle0: 1 }), rotator(1580, 300, 3, 70, 1)],
    pushers: [], throwers: [], checkpoints: [lantern(960, G)], caves: []
  }
}

// T2  Pusher Alley: pushers on a ledge and beside a pit; telegraph (0.4 s shake), extend 0.25, hold 0.8, retract 0.6.
function t2() {
  const H = 600, G = 520
  const platforms = [
    slab(0, G, 1000), slab(1100, G, 360), slab(1620, G, 780),
    plat(280, 440, 360), plat(760, 400, 140),
    plat(1180, 430, 128), plat(1700, 430, 140), plat(1980, 380, 140)
  ]
  return {
    id: 2, name: 'Pusher Alley', blurb: 'Watch the lamp and the shake: a pusher always telegraphs.',
    platforms, worldWidth: 2400, worldHeight: H, bgTheme: 'bg_village', startX: START_X, startY: G - 40, killY: H + 40,
    presents: [present(200, G), present(340, 440), present(820, 400), present(1080 + 40, G), present(1240, 430), present(1760, 430), present(2040, 380), present(2250, G)],
    enemies: [patrol(1100, G, 360, 36, 1)],
    rotators: [],
    pushers: [pusher(330, 440, 1, 96, { cycle: 2.6 }), pusher(1330, G, 1, 96, { cycle: 2.7, phase: 0.8 }), pusher(1900, G, -1, 128, { cycle: 2.4, phase: 1.4 })],
    throwers: [], checkpoints: [lantern(1700, G)], caves: []
  }
}

// T3  Snowball Yard: three throwers at different heights, with a patrolling snowman for company.
function t3() {
  const H = 600, G = 520
  const platforms = [
    slab(0, G, 2200),
    plat(420, 440, 140), plat(700, 380, 140), plat(980, 440, 160), plat(1260, 370, 140), plat(1500, 300, 140), plat(1760, 420, 160)
  ]
  return {
    id: 3, name: 'Snowball Yard', blurb: 'Snowmen throw. The wind-up and the red "!" are your cue.',
    platforms, worldWidth: 2200, worldHeight: H, bgTheme: 'bg_aurora', startX: START_X, startY: G - 40, killY: H + 40,
    presents: [present(200, G), present(490, 440), present(770, 380), present(1060, 440), present(1330, 370), present(1570, 300), present(1840, 420), present(2050, G)],
    enemies: [patrol(1760, 420, 160, 36, -1)],
    rotators: [], pushers: [],
    throwers: [
      thrower(1040, 440, { windup: 0.7, speed: 220, cooldown: 3.4 }),
      thrower(1340, 370, { windup: 0.6, speed: 260, cooldown: 3.2, phase: 1.0 }),
      thrower(1620, 300, { windup: 0.5, speed: 300, cooldown: 2.8, phase: 0.5 })
    ],
    checkpoints: [lantern(1180, G)], caves: []
  }
}

// T4  Hazard mix + harder presents: off-path, behind hazards, on high ledges, needing a hazard-timed jump.
function t4() {
  const H = 600, G = 520
  const platforms = [
    slab(0, G, 700), slab(840, G, 560), slab(1560, G, 1040),
    plat(260, 440, 120), plat(480, 380, 112), plat(640, 310, 112),   // high ledge present up here (off the main path)
    plat(960, 430, 128), plat(1180, 370, 128),
    plat(1680, 440, 150), plat(1930, 380, 140), plat(2180, 320, 140), plat(2400, 430, 150)
  ]
  return {
    id: 4, name: 'Hazard Mix', blurb: 'Everything together, plus presents that make you work.',
    platforms, worldWidth: 2600, worldHeight: H, bgTheme: 'bg_night', startX: START_X, startY: G - 40, killY: H + 40,
    presents: [present(200, G), present(320, 440), present(536, 380), present(696, 310), present(1010, 430), present(1240, 370), present(1620, G), floating(1480, 440),
      present(1740, 440), present(2000, 380), present(2240, 320), present(2470, 430)],
    enemies: [patrol(840, G, 560, 34, 1)],
    rotators: [rotator(770, 290, 4, 80, 1), rotator(1480, 300, 3, 100, -1)],
    pushers: [pusher(2420, 430, -1, 96, { cycle: 2.6 }), pusher(1620, G, 1, 64, { cycle: 2.5, phase: 1 })],
    throwers: [thrower(1250, 370, { windup: 0.6, speed: 250, cooldown: 3.6 }), thrower(2000, 380, { windup: 0.55, speed: 280, cooldown: 3.6, phase: 1 })],
    checkpoints: [lantern(920, G), lantern(1880, G)], caves: []
  }
}

// T5  Vertical Climb: 1920 x 1080 (2 screens). Ledges zig-zag up 880 px with a pusher, a rotator, a thrower, a pit and two checkpoints.
function t5() {
  const W = 1920, H = 1080, G = 1000
  const route = ledgeRoute(8, { x: 300, top: G, count: 14, minX: 160, maxX: W - 200, rise: true, kind: i => (i % 2 ? 'oneway_snow' : 'plat') })
  const platforms = [slab(0, G, 700, 80), slab(940, G, W - 940, 80), ...route] // a 240 gp pit: the moving platform is the bridge
  const L = route
  const lastTop = topOf(L[L.length - 1])
  return {
    id: 5, name: 'Vertical Climb', blurb: 'Two screens tall. Checkpoint lanterns, a pit, and the camera looks up.',
    platforms, worldWidth: W, worldHeight: H, bgTheme: 'bg_night', startX: START_X, startY: G - 40, killY: H + 40,
    presents: [present(200, G), present(1100, G), ...[1, 4, 7, 10, 13].map(i => present(L[i].x, topOf(L[i])))],
    enemies: [],
    rotators: [rotator(L[8].x, topOf(L[8]) - 70, 3, 80, -1)],
    pushers: [pusher(L[5].x - L[5].width / 2 + 24, topOf(L[5]), 1, 64, { cycle: 2.8, phase: 0.5 })],
    throwers: [thrower(L[11].x, topOf(L[11]), { windup: 0.65, speed: 240, cooldown: 3.2 })],
    checkpoints: [lantern(L[4].x, topOf(L[4])), lantern(L[9].x, topOf(L[9]))],
    mplatforms: [{ x0: 700, x1: 844, y: G, phase: 0 }],
    caves: [], _lastTop: lastTop
  }
}

// T6  Ice Cave Descent: 2880 x 1620 (3 screens). A shaft drops from the snowy surface into an ice cave; a floor run with a pit, a rotator,
// a pusher and a thrower, then a zig-zag climb back to the surface through a second shaft. Cave share ~ 60 % of the area.
function t6() {
  const W = 2880, H = 1620, S = 420, CF = 1500
  // entrance shaft x 560..800, exit shaft x 2200..2440 (both 240 wide); ledges zig-zag inside them
  const down = ledgeRoute(61, { x: 568, top: S + 100, untilTop: CF - 64, minX: 568, maxX: 792, rise: false, kind: 'oneway_cave', width: [96, 104], gap: [32, 56], stepY: [64, 76] })
  const up = ledgeRoute(62, { x: 2208, top: CF, untilTop: S + 84, minX: 2208, maxX: 2432, rise: true, kind: 'oneway_cave', width: [96, 104], gap: [32, 56], stepY: [64, 76] })
  const platforms = [
    slab(0, S, 560, 100), slab(800, S, 1400, 100), slab(2440, S, 440, 100),             // snowy surface with two shafts
    slab(0, CF, 1160, 120, 'ice'), slab(1340, CF, 1540, 120, 'ice'),                      // cave floor with a pit
    ...down, ...up,
    plat(1180, CF - 90, 128, 'oneway_cave'),                                                    // stepping stone over the pit
    plat(1560, CF - 150, 128, 'oneway_cave'), plat(1860, CF - 110, 128, 'oneway_cave')                // cave ledges (off-path presents)
  ]
  const pick = (arr, i) => arr[Math.min(i, arr.length - 1)]
  const d5 = pick(down, 5), u4 = pick(up, 4), u9 = pick(up, 9)
  return {
    id: 6, name: 'Ice Cave Descent', blurb: 'Drop down the shaft, cross the cave, climb out the far side.',
    platforms, worldWidth: W, worldHeight: H, bgTheme: 'bg_night', startX: START_X, startY: S - 40, killY: H + 40,
    presents: [present(300, S), present(2600, S), present(d5.x, topOf(d5)), present(900, CF), present(1250, CF - 90), present(1624, CF - 150), present(1924, CF - 110), present(u4.x, topOf(u4)), present(u9.x, topOf(u9))],
    enemies: [],
    rotators: [rotator(1250, CF - 320, 4, 70, -1)],
    pushers: [pusher(1480, CF, 1, 96, { cycle: 2.7, phase: 0.3 })],
    throwers: [thrower(2000, CF, { windup: 0.65, speed: 240, cooldown: 3.2 })],
    checkpoints: [lantern(1000, CF), lantern(2100, CF)],
    // backdrop covers everything under the surface line to the bottom of the world (shaft openings + the pit); 'ceil' = underside of the rock lid
    caves: [{ x: 0, y: S, w: W, h: H - S, ceil: S + 100 }], caveTheme: 'cave', shafts: [{ x0: 560, x1: 800, lidTop: S }, { x0: 2200, x1: 2440, lidTop: S }]
  }
}

export const TEST_LEVELS = [t1(), t2(), t3(), t4(), t5(), t6()]
export const TEST_LEVEL_COUNT = TEST_LEVELS.length
export function getTestLevel(n) {
  const i = Math.floor(Number(n)) - 1
  return i >= 0 && i < TEST_LEVELS.length ? JSON.parse(JSON.stringify(TEST_LEVELS[i])) : null
}
void ROTATOR
