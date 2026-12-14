import { loadSave, updateSave } from './storage.js'

// Reduced motion: follows the OS "prefers-reduced-motion" setting until the player overrides it
// in a menu (stored in the save). It disables camera shake, hit flash, squash and stretch, camera
// lookahead, title drift and screen fades.
export function osPrefersReducedMotion() {
  try {
    return !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  } catch (e) {
    return false
  }
}

export function isReducedMotion() {
  const saved = loadSave().reducedMotion
  return saved === null || saved === undefined ? osPrefersReducedMotion() : saved
}

export function toggleReducedMotion() {
  const next = !isReducedMotion()
  updateSave({ reducedMotion: next })
  return next
}
