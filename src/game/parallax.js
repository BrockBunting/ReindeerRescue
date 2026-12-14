import { RES } from './res.js'
import { W, H, zoomOffsetX, zoomOffsetY } from './ui.js'

// Three depth layers built from the level's background picture plus a procedural treeline:
//   far   (0.12)  the whole picture            -> sky, aurora, mountains
//   mid   (0.35)  its lower half, faded on top -> hills / village / forest, moves faster than the sky
//   near  (0.65)  generated pine silhouettes   -> dark trees close to the camera
// Every layer is a row of horizontally mirrored tiles, so it repeats seamlessly at any level length.
const LAYERS = [
  { id: 'far', fx: 0.12, fy: 0.0, depth: -30 },
  { id: 'mid', fx: 0.35, fy: 0.12, depth: -20 },
  { id: 'near', fx: 0.65, fy: 0.5, depth: -10 }
]
const TREE_COLOR = { bg_night: '#101d44', bg_village: '#5f8f92', bg_aurora: '#12254f' }
const MID_FRACTION = 0.46 // share of the picture height used for the mid layer (taken from the bottom)

function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.round(w); c.height = Math.round(h)
  return c
}

function midTexture(scene, key, srcKey) {
  const name = 'par_mid_' + key
  if (scene.textures.exists(name)) return name
  const img = scene.textures.get(srcKey).getSourceImage()
  const sh = img.height * MID_FRACTION
  const c = canvas(W * RES, H * MID_FRACTION * RES)
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, img.height - sh, img.width, sh, 0, 0, c.width, c.height)
  // fade the top edge into transparency so the strip melts into the far layer
  ctx.globalCompositeOperation = 'destination-in'
  const g = ctx.createLinearGradient(0, 0, 0, c.height)
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.45, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height)
  scene.textures.addCanvas(name, c)
  return name
}

function nearTexture(scene, key) {
  const name = 'par_near_' + key
  if (scene.textures.exists(name)) return name
  const h = 170
  const c = canvas(W * RES, h * RES)
  const ctx = c.getContext('2d')
  ctx.scale(RES, RES)
  const col = TREE_COLOR[key] || TREE_COLOR.bg_night
  let seed = 11
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const tree = (x, base, th, tw) => {
    ctx.fillStyle = col
    const tiers = 4
    for (let i = 0; i < tiers; i++) {
      const top = base - th + (i * th) / (tiers + 0.6)
      const bottom = base - th + ((i + 1.6) * th) / (tiers + 0.6)
      const half = (tw / 2) * ((i + 1.4) / (tiers + 0.4))
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + half, bottom); ctx.lineTo(x - half, bottom); ctx.closePath(); ctx.fill()
    }
    ctx.fillRect(x - tw * 0.05, base - th * 0.08, tw * 0.1, th * 0.1)
  }
  for (let x = 30; x < W - 30; x += 34 + rnd() * 70) {
    const th = 70 + rnd() * 90
    tree(x, h, th, th * (0.42 + rnd() * 0.14))
  }
  // a soft snow bank along the bottom
  ctx.fillStyle = col
  ctx.fillRect(0, h - 16, W, 16)
  scene.textures.addCanvas(name, c)
  return name
}

/** Reduced motion: the layers stop scrolling horizontally (scroll factor 0, shifted by the zoom offset so the picture stays put). Live: safe to call any time. */
export function setParallaxReduced(images, reduced) {
  for (const img of images || []) {
    const fx = img.getData('fx'), ox = img.getData('ox'), fy = img.getData('fy')
    if (fx === undefined) continue
    const now = img.getData('still') === true
    if (reduced === now) continue
    img.setScrollFactor(reduced ? 0 : fx, fy)
    img.x += reduced ? zoomOffsetX() * fx : -zoomOffsetX() * fx
    img.setData('still', reduced)
  }
}

/** Builds the layers. Returns { layers } (the images live in the scene, destroyed with it). */
export function buildParallax(scene, key, srcKey, worldWidth, tall = null) {
  const out = []
  const src = scene.textures.get(srcKey).getSourceImage()
  const farScale = H / src.height
  const tileW = src.width * farScale
  const tex = { far: srcKey, mid: midTexture(scene, key, srcKey), near: nearTexture(scene, key) }

  for (const L of LAYERS) {
    const t = tex[L.id]
    const frame = scene.textures.get(t).getSourceImage()
    // logical size of this layer's tile; far uses the picture height, mid/near are authored at W wide
    const logicalW = L.id === 'far' ? tileW : W
    const logicalH = (frame.height / frame.width) * logicalW
    const count = Math.ceil((worldWidth * L.fx + W) / logicalW) + 1
    // anchor: far fills the view, mid sits on the bottom of the screen, near stands on the ground line
    // tall (vertical) levels: the far picture stays screen-fixed, mid/near move with the world vertically and stand on the surface line
    const fy = tall && L.id !== 'far' ? 1 : L.fy
    const bottom = tall && L.id !== 'far' ? tall.surfaceY + (L.id === 'near' ? 30 : 60) : L.id === 'near' ? H - 10 : H
    const baseY = L.id === 'far' ? H / 2 : bottom - logicalH / 2
    const ox = zoomOffsetX() * (1 - L.fx), oy = zoomOffsetY() * (1 - fy)
    for (let i = 0; i < count; i++) {
      const img = scene.add.image(i * logicalW + logicalW / 2 + ox, baseY + oy, t)
        .setScrollFactor(L.fx, fy).setDepth(L.depth).setFlipX(i % 2 === 1)
      img.setData('fx', L.fx).setData('ox', ox).setData('fy', fy)
      img.setScale(L.id === 'far' ? farScale : logicalW / frame.width)
      if (L.id === 'near') img.setAlpha(0.85)
      out.push(img)
    }
  }
  return out
}
