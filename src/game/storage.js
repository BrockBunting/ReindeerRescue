// Save data (highest unlocked level, mute). Every access is wrapped: private mode, quota
// errors or disabled storage must never break the game.
const KEY = 'reindeer-rescue:save:v1'
const DEFAULTS = { highestLevel: 1, muted: false, bestScore: 0, reducedMotion: null } // null = follow the OS setting

let memory = { ...DEFAULTS } // fallback when localStorage is unavailable

export function loadSave() {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return { ...memory }
    const data = JSON.parse(raw)
    const level = Number.isFinite(data.highestLevel) ? Math.min(100, Math.max(1, Math.floor(data.highestLevel))) : 1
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
  if (level > cur.highestLevel) return updateSave({ highestLevel: Math.min(100, level) })
  return cur
}
