// Hazard rules as PURE functions of time. The game (HazardSystem) and the reachability verifier
// (scripts/verify-test-levels.mjs) both import this file, so what the verifier proves is what the engine plays.
// All sizes are game px (gp) in the logical 960x540 space; times are seconds; angles are radians (y points down).
import { PLAYER_BODY_W, PLAYER_BODY_H } from './physics.js'

// ---- Rotator -------------------------------------------------------------------------------------------
// A hub on a post with a spinning arm of n x 32 gp segments. Arm or tip: 1 heart (GameScene.damage, shared 1.5 s i-frames) and a knock away
// (tangent of the swing + a little outward + a little up) so the danger is pits and being thrown off a ledge.
export const ROTATOR = {
  SEG: 32, MIN_SEGS: 3, MAX_SEGS: 5, MIN_DPS: 60, MAX_DPS: 140,
  ARM_HIT: 8, // gp: a hit when the arm centre line is closer than this to the player's box (art half-thickness is 10)
  TIP_HIT: 14, // gp: the tip piece is fatter
  KNOCK_MIN: 240, KNOCK_MAX: 420, // px/s along the tangent (scaled by the arm speed at the contact point)
  KNOCK_OUT: 140, // px/s outward from the hub
  KNOCK_UP: 120, // px/s upward, so the player is thrown off a platform but not into the floor
  KNOCK_MS: 260, // controls are locked this long (same as an enemy knockback)
  COOLDOWN_MS: 600 // one rotator can knock the player once per 0.6 s
}

export const rotatorLength = r => r.segs * ROTATOR.SEG
export const rotatorAngle = (r, t) => (r.angle0 || 0) + (r.dir || 1) * ((r.dps * Math.PI) / 180) * t

export function rotatorTip(r, t) {
  const a = rotatorAngle(r, t), L = rotatorLength(r)
  return { x: r.x + Math.cos(a) * L, y: r.y + Math.sin(a) * L, a }
}

// exact distance from the segment (ax,ay)-(bx,by) to an axis aligned box {l,r,t,b}, and the closest point on the segment
export function segBoxDist(ax, ay, bx, by, box) {
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  let best = Infinity, bu = 0
  const consider = (px, py) => {
    // closest point on the segment to p, then the distance from that point to the box
    const u = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
    const qx = ax + dx * u, qy = ay + dy * u
    const ex = Math.max(box.l - qx, 0, qx - box.r), ey = Math.max(box.t - qy, 0, qy - box.b)
    const d = Math.hypot(ex, ey)
    if (d < best) { best = d; bu = u }
  }
  consider(ax, ay); consider(bx, by)
  consider(box.l, box.t); consider(box.r, box.t); consider(box.l, box.b); consider(box.r, box.b)
  // a segment crossing the box (no endpoint inside) is also distance 0
  const inside = (x, y) => x >= box.l && x <= box.r && y >= box.t && y <= box.b
  if (inside(ax, ay) || inside(bx, by)) return { d: 0, u: inside(ax, ay) ? 0 : 1 }
  // Liang-Barsky clip
  let t0 = 0, t1 = 1
  const clip = (p, q) => { if (p === 0) return q >= 0; const r = q / p; if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r } else { if (r < t0) return false; if (r < t1) t1 = r } return true }
  if (clip(-dx, ax - box.l) && clip(dx, box.r - ax) && clip(-dy, ay - box.t) && clip(dy, box.b - ay) && t0 <= t1) return { d: 0, u: (t0 + t1) / 2 }
  return { d: best, u: bu }
}

// Does the rotator touch this box at time t? Returns null or { cx, cy } (contact point on the arm).
export function rotatorHit(r, t, box) {
  const tip = rotatorTip(r, t)
  const seg = segBoxDist(r.x, r.y, tip.x, tip.y, box)
  const ex = Math.max(box.l - tip.x, 0, tip.x - box.r), ey = Math.max(box.t - tip.y, 0, tip.y - box.b)
  if (seg.d < ROTATOR.ARM_HIT || Math.hypot(ex, ey) < ROTATOR.TIP_HIT) {
    const u = Math.hypot(ex, ey) < ROTATOR.TIP_HIT && seg.d >= ROTATOR.ARM_HIT ? 1 : seg.u
    return { cx: r.x + (tip.x - r.x) * u, cy: r.y + (tip.y - r.y) * u, u }
  }
  return null
}

// Velocity (px/s) the player gets from a contact: tangent of the swing at the contact point + outward + a little up.
export function rotatorKnock(r, t, contact) {
  const a = rotatorAngle(r, t)
  const w = (r.dir || 1) * ((r.dps * Math.PI) / 180)
  const radius = Math.hypot(contact.cx - r.x, contact.cy - r.y)
  const speed = Math.max(ROTATOR.KNOCK_MIN, Math.min(ROTATOR.KNOCK_MAX, Math.abs(w) * radius))
  const sgn = Math.sign(w) || 1
  const tx = -Math.sin(a) * sgn, ty = Math.cos(a) * sgn // unit tangent in the direction the arm is moving
  const ox = Math.cos(a), oy = Math.sin(a) // outward along the arm, away from the hub
  return { vx: tx * speed + ox * ROTATOR.KNOCK_OUT, vy: ty * speed + oy * ROTATOR.KNOCK_OUT - ROTATOR.KNOCK_UP }
}

// ---- Pusher ----------------------------------------------------------------------------------------------
// 48x48 base standing on a platform, a shaft of 16 gp segments (stroke 64..128 gp) and a 24x48 head.
// rest (idle) -> WIND-UP 0.4 s (shakes: the telegraph) -> EXTEND 0.25 s -> HOLD 0.8 s -> RETRACT 0.6 s; cycle 2.4..3.0 s.
export const PUSHER = {
  BASE: 48, SEG: 16, HEAD_W: 24, HEAD_H: 48, MIN_STROKE: 64, MAX_STROKE: 128,
  WINDUP: 0.4, EXTEND: 0.25, HOLD: 0.8, RETRACT: 0.6, MIN_CYCLE: 2.4, MAX_CYCLE: 3.0,
  PUSH_SPEED: 360, // px/s the player keeps for PUSH_MS after being pushed
  PUSH_MS: 220
}
export const PUSHER_ACTIVE = PUSHER.WINDUP + PUSHER.EXTEND + PUSHER.HOLD + PUSHER.RETRACT // 2.05 s

export function pusherState(p, t) {
  const cycle = p.cycle
  const rest = cycle - PUSHER_ACTIVE // idle part of the cycle, 0.35..0.95 s
  let c = (((t + (p.phase || 0)) % cycle) + cycle) % cycle
  if (c < rest) return { phase: 'rest', ext: 0, moving: 0 }
  c -= rest
  if (c < PUSHER.WINDUP) return { phase: 'windup', ext: 0, moving: 0, u: c / PUSHER.WINDUP }
  c -= PUSHER.WINDUP
  if (c < PUSHER.EXTEND) return { phase: 'extend', ext: p.stroke * (c / PUSHER.EXTEND), moving: 1 }
  c -= PUSHER.EXTEND
  if (c < PUSHER.HOLD) return { phase: 'hold', ext: p.stroke, moving: 0, el: c }
  c -= PUSHER.HOLD
  return { phase: 'retract', ext: p.stroke * (1 - c / PUSHER.RETRACT), moving: -1 }
}

// the head plate (a box) for an extension; the base is centred on (p.x, p.y), the head moves along p.dir
export function pusherHeadBox(p, ext) {
  const near = PUSHER.BASE / 2 + ext // distance from the base centre to the plate's inner face
  const x0 = p.x + p.dir * near, x1 = p.x + p.dir * (near + PUSHER.HEAD_W)
  return { l: Math.min(x0, x1), r: Math.max(x0, x1), t: p.y - PUSHER.HEAD_H / 2, b: p.y + PUSHER.HEAD_H / 2 }
}
export const pusherBaseBox = p => ({ l: p.x - PUSHER.BASE / 2, r: p.x + PUSHER.BASE / 2, t: p.y - PUSHER.BASE / 2, b: p.y + PUSHER.BASE / 2 })
export const pusherShaftSegments = ext => Math.ceil(ext / PUSHER.SEG)

// ---- Snowball thrower ------------------------------------------------------------------------------------
export const THROWER = {
  MIN_WINDUP: 0.5, MAX_WINDUP: 0.7, WINDUP: 0.6,
  MIN_SPEED: 220, MAX_SPEED: 300,
  BALL_D: 16, BALL_HIT_R: 6, // 16 gp art, 6 gp forgiving hit circle
  BALL_G: 240, // px/s^2 (a gentle arc: range = v^2/g = 200..375 px at 220..300 px/s)
  LEAD: 0.6, // share of the player's expected motion we lead by
  MAX_CD: 3.6, MIN_CD: 2.0, // cooldown ramps 3.6 s -> 2.0 s with difficulty
  SENSE_X: 420, SENSE_Y: 220, // px: only throws when the player is this close
  HAND_DX: 22.5, HAND_DY: -23.3, // release point relative to the snowman's feet (from the art spec)
  KNOCK_VX: 240, KNOCK_VY: -220, KNOCK_MS: 260,
  POOL: 6, LIFE_MS: 4000
}
export const throwCooldown = d => THROWER.MAX_CD + (THROWER.MIN_CD - THROWER.MAX_CD) * Math.max(0, Math.min(1, d))
export const throwSpeed = d => THROWER.MIN_SPEED + (THROWER.MAX_SPEED - THROWER.MIN_SPEED) * Math.max(0, Math.min(1, d))

// Launch velocity for a ball of the given speed under gravity g that passes through (tx,ty) from (sx,sy) (y down).
// Takes the flatter of the two solutions. null = out of range.
export function solveThrow(sx, sy, tx, ty, speed, g = THROWER.BALL_G) {
  const dx = tx - sx, dy = sy - ty // dy > 0 = target is higher
  const adx = Math.abs(dx)
  if (adx < 1) return null
  const v2 = speed * speed
  const disc = v2 * v2 - g * (g * adx * adx + 2 * dy * v2)
  if (disc < 0) return null
  const tan = (v2 - Math.sqrt(disc)) / (g * adx)
  const ang = Math.atan(tan)
  return { vx: Math.sign(dx) * speed * Math.cos(ang), vy: -speed * Math.sin(ang) }
}

// aim at the player's box centre with some lead (second pass uses the first pass's flight time)
export function aimThrow(sx, sy, px, py, pvx, pvy, speed, lead = THROWER.LEAD) {
  let tx = px, ty = py
  for (let i = 0; i < 2; i++) {
    const s = solveThrow(sx, sy, tx, ty, speed)
    if (!s) return null
    const tf = Math.abs(tx - sx) / Math.max(1, Math.abs(s.vx))
    tx = px + pvx * tf * lead
    ty = py // do not lead vertical motion (jumps are too random)
  }
  return solveThrow(sx, sy, tx, ty, speed)
}

// ---- helpers shared by the game and the verifier -----------------------------------------------------------
export const playerBox = (cx, bottom) => ({ l: cx - PLAYER_BODY_W / 2, r: cx + PLAYER_BODY_W / 2, t: bottom - PLAYER_BODY_H, b: bottom })
export const boxesOverlap = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t

// Does any rotator / pusher head touch the box at time t? Returns a short tag or null (used for hazard-timing analysis).
export function hazardContact(level, t, box) {
  if (level.rotators) for (let i = 0; i < level.rotators.length; i++) if (rotatorHit(level.rotators[i], t, box)) return 'rotator' + i
  if (level.pushers) {
    for (let i = 0; i < level.pushers.length; i++) {
      const p = level.pushers[i]
      const s = pusherState(p, t)
      if (s.ext > 0 && s.moving >= 0 && boxesOverlap(pusherHeadBox(p, s.ext), box)) return 'pusher' + i // retracting heads never push
    }
  }
  return null
}

// the solid part of a pusher that never moves: base + the head at rest (so the player can't walk through a closed pusher)
export function pusherSolidBox(p) {
  const b = pusherBaseBox(p), h = pusherHeadBox(p, 0)
  return { l: Math.min(b.l, h.l), r: Math.max(b.r, h.r), t: b.t, b: b.b }
}

// ---- Moving platform (96 gp, one-way, on a horizontal rail) ----------------------------------------------------------------
// x(t) = x0 + d * (0.5 - 0.5 cos(w (t + phase))), w = 2 pi / T, T = 2 d / 60 (60 gp/s on average, sine ease so the ends are gentle).
// The game drives the body by velocity toward x(t + dt) so Arcade carries the rider; the verifier evaluates the same function.
export const MPLAT = { W: 96, H: 13, SPEED: 60 }
export const mplatPeriod = m => (2 * Math.abs(m.x1 - m.x0)) / MPLAT.SPEED
export const mplatX = (m, t) => {
  const d = m.x1 - m.x0, T = mplatPeriod(m)
  return m.x0 + d * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t + (m.phase || 0))) / T))
}
// time (mod period) at which the platform's left edge is at x0 (end 0) or x1 (end 1)
export const mplatEndTime = (m, end) => { const T = mplatPeriod(m); return ((((end ? T / 2 : 0) - (m.phase || 0)) % T) + T) % T }

// ---- Thrower schedule helpers (shared with the verifier) ---------------------------------------------------------------------
// A thrower starts a wind-up when it is ready and the player is in range, throws at the end of the wind-up (aiming at THAT moment),
// then is ready again 'cooldown' seconds after the release: the worst case period is windup + cooldown.
export const throwerPeriod = th => th.windup + th.cooldown
export const throwerHand = (th, dir, bottom) => ({ x: th.x + dir * THROWER.HAND_DX, y: bottom + THROWER.HAND_DY })
