// Procedural, deterministic level generator.
//
// Every level is a pure function of its number (seeded PRNG), so "Retry" gives the same
// level and scripts/verify-levels.mjs can prove that every level of the campaign (MAX_LEVEL) is completable.
//
// Reachability rules (see physics.js for the maths):
//  * a platform may be at most MAX_RISE px above the previous one
//    (jump peak is ~132px, we use 85 => ~36% headroom)
//  * the edge-to-edge gap is capped at GAP_SAFETY * reach(rise); reach() is the horizontal
//    distance covered at run speed for that rise, so jumps are always inside the envelope
//  * the gap is computed from the *actual* width of the next platform (the old formula
//    assumed ~100px, which could put a platform up to 40px further than intended)
import { GROUND_TOP, GROUND_H, PLATFORM_H, WORLD_H, reach } from './physics.js'
import { difficultyOf } from './config.js'

export const MAX_RISE = 85 // max climb between consecutive platforms (px, top to top)
export const MAX_DROP = 120 // max drop between consecutive platforms
export const MIN_GAP = 50 // keep platforms visually separate
export const MAX_GAP_CAP = 175 // never ask for more than this even on level ground
export const PRESENT_OFFSET = 28 // present centre sits this far above the platform centre
export const PLATFORM_MIN_Y = 170
export const PLATFORM_MAX_Y = GROUND_TOP - 70 // top of the first platform is <= 81px above ground
export const ENEMY_H = 46
export const ENEMY_HALF_W = 18 // half of the enemy collision box
export const START_X = 80

// mulberry32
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

// The classic chain generator (bands A-D build on it; CampaignLevels.js adds hazards / templates). variant 0 = the shipped seed.
export function generateClassic(levelNum, variant = 0) {
  const rand = rng(levelNum * 7919 + 12345 + variant * 104729)
  const difficulty = difficultyOf(levelNum) // t = (level-1)/(MAX_LEVEL-1): 0 on level 1, 1 on the last level

  const worldHeight = WORLD_H
  const platforms = []
  const presents = []
  const enemies = []

  const bgThemes = ['bg_night', 'bg_village', 'bg_aurora']
  const bgTheme = bgThemes[(levelNum - 1) % bgThemes.length]

  const numPlatforms = 5 + Math.round(11 * difficulty) // 5 .. 16
  // fraction of the theoretical reach we are willing to ask for (0.60 -> 0.80)
  const gapSafety = 0.6 + 0.2 * difficulty

  // first platform: reachable straight from the ground
  let lastRight = 220 + rand() * 40 - 0 // left edge region
  let lastY = GROUND_TOP // the "previous surface" is the ground
  let lastTop = GROUND_TOP
  let first = true

  for (let i = 0; i < numPlatforms; i++) {
    const width = Math.round(80 + rand() * 100) // 80..180 - known BEFORE we place it
    let top
    if (first) {
      top = GROUND_TOP - (45 + rand() * (MAX_RISE - 45))
    } else {
      // rise > 0 means the new platform is higher on screen
      const rise = -MAX_DROP * 0.6 + rand() * (MAX_RISE + MAX_DROP * 0.6)
      top = lastTop - Math.min(MAX_RISE, Math.max(-MAX_DROP, rise))
    }
    let y = top + PLATFORM_H / 2
    y = Math.max(PLATFORM_MIN_Y, Math.min(PLATFORM_MAX_Y, y))
    top = y - PLATFORM_H / 2
    const actualRise = lastTop - top

    let left
    if (first) {
      left = lastRight // ground is continuous, any x works
    } else {
      const maxGap = Math.min(MAX_GAP_CAP, gapSafety * reach(actualRise))
      const gap = MIN_GAP + rand() * Math.max(0, maxGap - MIN_GAP)
      left = lastRight + gap // edge-to-edge gap, true platform width used below
    }
    const x = left + width / 2

    platforms.push({ x, y, width, height: PLATFORM_H })

    if (rand() < 0.85) presents.push({ x, y: y - PRESENT_OFFSET })

    const enemyChance = 0.12 + 0.3 * difficulty
    if (i > 1 && width >= 110 && rand() < enemyChance) {
      const minX = left + ENEMY_HALF_W + 2
      const maxX = left + width - ENEMY_HALF_W - 2
      enemies.push({
        x: (minX + maxX) / 2,
        y: top - ENEMY_H / 2 - 1,
        minX,
        maxX,
        platformWidth: width,
        speed: 30 + rand() * 20 + difficulty * 25,
        direction: rand() < 0.5 ? -1 : 1
      })
    }

    first = false
    lastRight = left + width
    lastTop = top
    lastY = y
  }

  // Always at least 3 presents (and never an empty level)
  for (let k = platforms.length - 1; presents.length < 3 && k >= 0; k--) {
    const p = platforms[k]
    if (!presents.some(pr => pr.x === p.x)) presents.push({ x: p.x, y: p.y - PRESENT_OFFSET })
  }

  const worldWidth = Math.max(1300 + Math.round(1000 * difficulty), Math.ceil(lastRight + 300))

  platforms.unshift({
    x: worldWidth / 2,
    y: worldHeight - GROUND_H / 2,
    width: worldWidth,
    height: GROUND_H,
    isGround: true
  })

  return {
    platforms,
    presents,
    enemies,
    startX: START_X,
    startY: GROUND_TOP - 40,
    worldWidth,
    worldHeight,
    bgTheme
  }
}

// Back-compat name (classic chain only). The game and the verifier use levels.js generateLevel(), which is the full campaign.
export const generateLevel = generateClassic
