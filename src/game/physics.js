// Shared physics constants + reach math. Used by the scene, the level generator
// and scripts/verify-levels.mjs so they can never drift apart.
export const GRAVITY = 800 // px/s^2 (Arcade world gravity)
export const JUMP_V = 460 // px/s, upward launch speed
export const RUN_SPEED = 200 // px/s
export const COYOTE_MS = 120
export const JUMP_BUFFER_MS = 120

// Player collision box (px, display space). Sprites are normalised at load time so
// these are real pixel sizes.
export const PLAYER_BODY_W = 28
export const PLAYER_BODY_H = 44

export const PLATFORM_H = 22
export const GROUND_H = 80
export const WORLD_H = 600
export const GROUND_TOP = WORLD_H - GROUND_H // 520

// Peak height of a jump (continuous maths): v^2 / 2g  => 132.25px
export const MAX_JUMP_HEIGHT = (JUMP_V * JUMP_V) / (2 * GRAVITY)

// Time (s) to travel from takeoff level to a surface `rise` px above (rise>0) or
// below (rise<0) it, on the way DOWN. Returns 0 when the surface is out of reach.
export function airTime(rise) {
  const disc = JUMP_V * JUMP_V - 2 * GRAVITY * rise
  if (disc < 0) return 0
  return (JUMP_V + Math.sqrt(disc)) / GRAVITY
}

// Horizontal distance covered at full run speed while airborne for that rise.
export function reach(rise) {
  return RUN_SPEED * airTime(rise)
}
