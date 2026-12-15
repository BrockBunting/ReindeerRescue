// Shared level builders for the prototype levels (TestLevels.js) and the 25 campaign levels (CampaignLevels.js).
// Everything snaps to the 16 px design grid; one-way shelves are 13 gp thick (image top = collision line).
import { PLATFORM_H } from './physics.js'
import { PRESENT_OFFSET, ENEMY_H } from './LevelGenerator.js'
import { PUSHER, THROWER } from './hazards.js'

export const T = PLATFORM_H
export const GROUND_H = 80

// ---- tiny builders (left edge + surface top; everything snaps to the 16 px design grid by hand) ----
// one-way shelves ('oneway_cave' / 'oneway_snow') are 13 gp thick, a multiple of 32 wide (>= 64): image top = collision line
export const isOneWay = kind => typeof kind === 'string' && kind.startsWith('oneway')
export const plat = (left, top, w, kind = 'plat') => isOneWay(kind)
  ? { x: left + w / 2, y: top + 6.5, width: w, height: 13, kind }
  : { x: left + w / 2, y: top + T / 2, width: w, height: T, kind }
export const slab = (left, top, w, h = GROUND_H, kind = 'ground') => ({ x: left + w / 2, y: top + h / 2, width: w, height: h, kind, isGround: kind === 'ground' })
export const present = (x, top) => ({ x, y: top - PRESENT_OFFSET + T / 2 }) // standing on a platform whose surface is at 'top'
export const floating = (x, y) => ({ x, y, floating: true })
export const patrol = (left, top, w, speed = 38, dir = 1) => ({ x: left + w / 2, y: top - ENEMY_H / 2 - 1, minX: left + 20, maxX: left + w - 20, platformWidth: w, speed, direction: dir })
export const thrower = (x, top, o = {}) => ({ x, y: top - ENEMY_H / 2 - 1, windup: THROWER.WINDUP, speed: 260, cooldown: 2.6, phase: 0, ...o })
export const pusher = (x, top, dir, stroke, o = {}) => ({ x, y: top - PUSHER.BASE / 2, dir, stroke, cycle: 2.7, phase: 0, ...o })
export const rotator = (x, y, segs, dps, dir = 1, o = {}) => ({ x, y, segs, dps, dir, angle0: 0, ...o })
export const lantern = (x, top) => ({ x, y: top })

export function rng(seed) {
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
export function ledgeRoute(seed, { x, top, count = 60, untilTop = null, minX, maxX, rise = true, kind = 'plat', width = [96, 140], stepY = [48, 80], gap = [40, 96] }) {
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
export const topOf = p => p.y - p.height / 2
export const leftOf = p => p.x - p.width / 2

