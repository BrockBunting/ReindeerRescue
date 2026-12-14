// Render resolution multiplier. The game logic, physics and UI all work in a fixed 960x540 "logical"
// space; the canvas backing store is RES times bigger (1 or 2) and every camera zooms by RES, so
// text and sprites are drawn at native device resolution while physics/tuning stay untouched.
export let RES = 1

// Software GL (SwiftShader / llvmpipe, i.e. no GPU) cannot fill a 1920x1080 backing store at 60 fps (review M3: 13 fps vs 55 at RES 1),
// so it gets RES 1. ?hw=1 forces the hardware assumption (QA of the size maths), ?res=N forces a value.
function softwareGL(win) {
  try {
    const gl = win.document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: false, depth: false, stencil: false, antialias: false })
    if (!gl) return true
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)
  } catch (e) {
    return false
  }
}

export function chooseRes(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return 1
  const m = /[?&]res=(\d)/.exec(win.location.search)
  if (m) return Math.min(3, Math.max(1, Number(m[1])))
  if (!/[?&]hw=1/.test(win.location.search) && softwareGL(win)) return 1
  const dpr = Math.min(2, win.devicePixelRatio || 1)
  // physical pixels the 16:9 canvas will cover on screen, in units of the 960px logical width
  const ratio = (Math.min(win.innerWidth, (win.innerHeight * 16) / 9) * dpr) / 960
  return Math.min(2, Math.max(1, Math.round(ratio + 0.25)))
}

export function setRes(n) { RES = n }
