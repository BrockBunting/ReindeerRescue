// Render resolution multiplier. The game logic, physics and UI all work in a fixed 960x540 "logical"
// space; the canvas backing store is RES times bigger (1 to 3) and every camera zooms by RES, so
// text and sprites are drawn at native device resolution while physics/tuning stay untouched.
export let RES = 1

export function chooseRes(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return 1
  const m = /[?&]res=(\d)/.exec(win.location.search)
  if (m) return Math.min(3, Math.max(1, Number(m[1])))
  const dpr = Math.min(2, win.devicePixelRatio || 1)
  // physical pixels the 16:9 canvas will cover on screen, in units of the 960px logical width
  const ratio = (Math.min(win.innerWidth, (win.innerHeight * 16) / 9) * dpr) / 960
  return Math.min(3, Math.max(1, Math.round(ratio + 0.25)))
}

export function setRes(n) { RES = n }
