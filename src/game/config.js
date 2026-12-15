// Game-wide progression constants. Everything that needs "how many levels are there?" imports it from here.
export const MAX_LEVEL = 25

// Clamp any value (old saves, URL parameters, level-select maths) into 1..MAX_LEVEL. Never throws.
export function clampLevel(n) {
  const v = Math.floor(Number(n))
  if (!Number.isFinite(v)) return 1
  return Math.min(MAX_LEVEL, Math.max(1, v))
}

// Difficulty 0..1 across the whole campaign: level 1 -> 0, last level -> 1.
export function difficultyOf(level) {
  return (clampLevel(level) - 1) / (MAX_LEVEL - 1)
}
