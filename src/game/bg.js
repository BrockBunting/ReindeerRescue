// Designer's 4-layer parallax backgrounds (public/assets/main/bg): sky + far + mid + near, 1920x1080 tex = 960x540 gp, seamless in x
// (nightvt and cave also in y). Layers are loaded per level, baked to a smaller texture to stay inside the memory budget (the art is soft
// and outline free) and the full-size sources are freed. Every layer is a grid of plain images with native scroll factors (no TileSprite,
// no mirroring, no per-frame code, so there is nothing that can drift).
//   classic levels   night | village | aurora   x-periodic, vertically screen-fixed
//   vertical levels  nightvt                    x + y periodic, moves on both axes
//   cave levels      nightvt above ground, trans_night_cave baked into ONE backdrop that fills the first 540 gp under the surface
import { ASSET_DIR, makeCanvas, drawScaled, newTexture } from './assets.js'
import { RES } from './res.js'
import { W, H, zoomOffsetX, zoomOffsetY } from './ui.js'

export const LAYERS4 = [
  { id: 'sky', fx: 0, fxv: 0.02, depth: -40, bake: () => 1 },
  { id: 'far', fx: 0.12, fxv: 0.12, depth: -30, bake: () => 1 },
  { id: 'mid', fx: 0.3, fxv: 0.3, depth: -20, bake: () => Math.min(RES, 1.5) },
  { id: 'near', fx: 0.55, fxv: 0.55, depth: -10, bake: () => Math.min(RES, 1.5) }
]
export const THEME4 = { bg_night: 'night', bg_village: 'village', bg_aurora: 'aurora' }
const fileOf = (theme, id) => 'bg_' + theme + '_' + id + (id === 'sky' ? '.jpg' : '.png')
const srcKey = (theme, id) => 'mbg_' + theme + '_' + id
export const layerKey = (theme, id) => 'spr_bg4_' + theme + '_' + id
export const transKey = () => 'spr_bg4_trans'

export function queueBg4(scene, theme) {
  const l = scene.load, game = scene.game
  game.bg4Queued = game.bg4Queued || new Set()
  if (game.bg4Queued.has(theme) && scene.textures.exists(theme === 'trans_night_cave' ? transKey() : layerKey(theme, 'near'))) return
  l.setPath(ASSET_DIR + 'main/bg/')
  for (const L of LAYERS4) if (!scene.textures.exists(srcKey(theme, L.id))) l.image(srcKey(theme, L.id), fileOf(theme, L.id))
  l.setPath(ASSET_DIR)
  game.bg4Queued.add(theme)
}

const src = (scene, k) => (scene.textures.exists(k) ? scene.textures.get(k).getSourceImage() : null)

/** Bake the loaded layers of a theme (idempotent) and free the sources. Returns true when the whole theme is usable. */
export function bakeBg4(scene, theme) {
  const imgs = LAYERS4.map(L => src(scene, srcKey(theme, L.id)))
  const done = theme === 'trans_night_cave' ? scene.textures.exists(transKey()) : scene.textures.exists(layerKey(theme, 'near'))
  if (!done && imgs.every(i => i && i.width > 1)) {
    if (theme === 'trans_night_cave') { // one composite backdrop (all four layers), baked at min(RES, 1.5)
      const k = Math.min(RES, 1.5), c = makeCanvas(W * k, H * k), ctx = c.getContext('2d')
      for (const img of imgs) drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, ctx, 0, 0, W * k, H * k)
      newTexture(scene, transKey(), c)
    } else {
      LAYERS4.forEach((L, i) => {
        const k = L.bake(), c = makeCanvas(W * k, H * k)
        drawScaled(imgs[i], { x: 0, y: 0, w: imgs[i].width, h: imgs[i].height }, c.getContext('2d'), 0, 0, W * k, H * k)
        newTexture(scene, layerKey(theme, L.id), c)
      })
    }
  }
  for (const L of LAYERS4) if (scene.textures.exists(srcKey(theme, L.id))) scene.textures.remove(srcKey(theme, L.id))
  return theme === 'trans_night_cave' ? scene.textures.exists(transKey()) : scene.textures.exists(layerKey(theme, 'near'))
}

/** Place the layers: images with native scroll factors, enough of them to cover the level. Returns the images (owned by the scene). */
export function buildBg4(scene, theme, worldW, worldH, vertical) {
  const out = []
  for (const L of LAYERS4) {
    const key = layerKey(theme, L.id)
    const k = scene.textures.get(key).getSourceImage().width / W // bake scale
    const fx = vertical ? L.fxv : L.fx, fy = vertical ? L.fxv : 0
    const cols = Math.ceil((worldW * fx + W) / W) + 1
    const rows = vertical ? Math.ceil((worldH * fy + H) / H) + 1 : 1
    const ox = zoomOffsetX() * (1 - fx), oy = zoomOffsetY() * (1 - fy)
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      out.push(scene.add.image(i * W + ox, j * H + oy, key).setOrigin(0, 0).setScale(1 / k).setScrollFactor(fx, fy).setDepth(L.depth).setData('fx', fx).setData('fy', fy))
    }
  }
  return out
}
