// Save data (highest unlocked level, mute). Every access is wrapped: private mode, quota
// errors or disabled storage must never break the game.
import { clampLevel } from './config.js'

const KEY = 'reindeer-rescue:save:v1'
const DEFAULTS = { highestLevel: 1, muted: false, bestScore: 0, reducedMotion: null } // null = follow the OS setting

let memory = { ...DEFAULTS } // fallback when localStorage is unavailable

export function loadSave() {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return { ...memory }
    const data = JSON.parse(raw)
    const level = clampLevel(data.highestLevel) // old saves from the 100-level game (or garbage) clamp into 1..MAX_LEVEL
    memory = {
      highestLevel: level,
      muted: data.muted === true,
      bestScore: Number.isFinite(data.bestScore) ? Math.max(0, data.bestScore) : 0,
      reducedMotion: typeof data.reducedMotion === 'boolean' ? data.reducedMotion : null
    }
  } catch (e) {
    /* storage unavailable or corrupt: keep in-memory values */
  }
  return { ...memory }
}

export function updateSave(patch) {
  memory = { ...loadSave(), ...patch }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(memory))
  } catch (e) {
    /* ignore */
  }
  return { ...memory }
}

export function unlockLevel(level) {
  const cur = loadSave()
  if (level > cur.highestLevel) return updateSave({ highestLevel: clampLevel(level) })
  return cur
}
