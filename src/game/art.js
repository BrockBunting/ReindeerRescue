// Designer's main art set (public/assets/main): reindeer / snowman / present animation frames, platform + ground tiles, UI, ladder art.
// Everything is baked into runtime textures at RES x logical size (same contract as assets.js / v3art.js): the game code only ever
// sees the keys in TEXM. A file that is missing or fails to decode leaves the generated fallback texture in place (game.mainArt.* = false).
import { TEX, ASSET_DIR, makeCanvas, drawScaled, newTexture } from './assets.js'
import { RES } from './res.js'

const ATLAS = 'rrm'
const seq = (p, n) => Array.from({ length: n }, (_, i) => p + i)
export const TEXM = {
  idle: seq('m_idle', 4), run: seq('m_run', 8), rise: 'm_rise', apex: 'm_apex', fall: 'm_fall', hurt: 'm_hurt',
  walk: seq('m_walk', 4), squash: 'm_squash', defeated: 'm_defeated', pIdle: seq('m_pidle', 6), burst: seq('m_burst', 6),
  heart: 'm_heart', heartEmpty: 'm_heart_e', presentIcon: 'm_icon_present', star: 'm_icon_star', pause: 'm_pause', pauseDown: 'm_pause_d'
}
TEXM.idle[0] = TEX.idle; TEXM.walk[0] = TEX.enemy; TEXM.pIdle[0] = TEX.present

const UI_SRC = ['icon_heart', 'icon_heart_empty', 'icon_present', 'icon_star', 'btn_pause', 'btn_pause_down', 'btn_wide_blue', 'btn_wide_red', 'btn_wide_red_down']
const TILE_SRC = ['platform_left', 'platform_mid', 'platform_right', 'ground_left', 'ground_mid', 'ground_right', 'ladder_mid', 'ladder_top']

/** Core files (needed by every level and the menus). Ladder art is registered (loaded + kept) but no level uses it yet. */
export function queueMain(loader) {
  loader.setPath(ASSET_DIR + 'main/')
  loader.multiatlas(ATLAS, 'main_atlas.json')
  for (const n of UI_SRC) loader.image('mu_' + n, 'ui/' + n + '.png')
  for (const n of TILE_SRC) loader.image('mt_' + n, n + '.png')
  loader.setPath(ASSET_DIR)
}

/** Scene-scoped UI pictures (logo, banners, title backdrop): queue in preload, bake in create, free on shutdown. */
export function queueUiFiles(scene, files) {
  const l = scene.load
  l.setPath(ASSET_DIR + 'main/ui/')
  l.on('loaderror', f => scene.game.failedAssets && scene.game.failedAssets.add(f.key))
  for (const [key, file] of Object.entries(files)) if (!scene.textures.exists(key)) l.image(key, file)
  l.setPath(ASSET_DIR)
  scene.events.once('shutdown', () => { for (const key of Object.keys(files)) if (scene.textures.exists(key)) scene.textures.remove(key) })
}

const srcOf = (scene, key) => {
  if (!scene.textures.exists(key)) return null
  const img = scene.textures.get(key).getSourceImage()
  return img && img.width > 1 && img.height > 1 ? img : null
}

/** Draw a loaded picture into a new w x h gp texture (null when the source is missing). */
export function bakeSrc(scene, srcKey, key, w, h) {
  const img = srcOf(scene, srcKey)
  if (!img) return null
  if (scene.textures.exists(key)) return key
  const c = makeCanvas(w * RES, h * RES)
  drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, c.getContext('2d'), 0, 0, w * RES, h * RES)
  newTexture(scene, key, c)
  return key
}

export function applyMain(scene) {
  const K = RES, have = { player: false, enemy: false, present: false, ui: false, tiles: false, btn: false }
  const frame = name => {
    if (!scene.textures.exists(ATLAS)) return null
    const f = scene.textures.getFrame(ATLAS, name)
    return f && f.source && f.source.image ? f : null
  }
  const bake = (key, name, w, h) => {
    const f = frame(name)
    if (!f) return false
    const c = makeCanvas(w * K, h * K)
    drawScaled(f.source.image, { x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight }, c.getContext('2d'), 0, 0, w * K, h * K)
    newTexture(scene, key, c)
    return true
  }
  const all = (keys, names, w, h) => names.map((n, i) => bake(keys[i], n, w, h)).every(Boolean)
  have.player = all(TEXM.idle, seq('reindeer_idle_', 4), 64, 64) && all(TEXM.run, seq('reindeer_run_', 8), 64, 64) &&
    all([TEXM.rise, TEXM.apex, TEXM.fall, TEXM.hurt], ['reindeer_rise', 'reindeer_apex', 'reindeer_fall', 'reindeer_hurt'], 64, 64)
  have.enemy = all(TEXM.walk, seq('enemy_walk_', 4), 56, 56) && all([TEXM.squash, TEXM.defeated], ['enemy_squash', 'enemy_defeated'], 56, 56)
  have.present = all(TEXM.pIdle, seq('present_idle_', 6), 40, 40) && all(TEXM.burst, seq('present_burst_', 6), 96, 96)
  if (scene.textures.exists(ATLAS)) scene.textures.remove(ATLAS)
  have.ui = [[TEXM.heart, 'icon_heart', 30, 30], [TEXM.heartEmpty, 'icon_heart_empty', 30, 30], [TEXM.presentIcon, 'icon_present', 22, 22], [TEXM.star, 'icon_star', 22, 22],
    [TEXM.pause, 'btn_pause', 44, 44], [TEXM.pauseDown, 'btn_pause_down', 44, 44]].map(([k, n, w, h]) => !!bakeSrc(scene, 'mu_' + n, k, w, h)).every(Boolean)
  for (const n of ['icon_heart', 'icon_heart_empty', 'icon_present', 'icon_star', 'btn_pause', 'btn_pause_down']) if (scene.textures.exists('mu_' + n)) scene.textures.remove('mu_' + n)
  have.btn = ['blue', 'red', 'red_down'].every(v => !!srcOf(scene, 'mu_btn_wide_' + v))
  have.tiles = ['platform_left', 'platform_mid', 'platform_right', 'ground_left', 'ground_mid', 'ground_right'].every(n => !!srcOf(scene, 'mt_' + n))
  scene.game.mainArt = have
  return have
}

// ---- menu buttons: the 436x128 wide button as a 3-slice (round caps + stretched middle) at any w x h gp --------------------------------
export function wideButton(scene, variant, w, h) {
  const key = 'mb_' + variant + '_' + w + 'x' + h
  if (scene.textures.exists(key)) return key
  const img = srcOf(scene, 'mu_btn_wide_' + variant)
  if (!img) return null
  const K = RES, cap = Math.min(h / 2, w / 2), c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
  const sc = img.width * (64 / 436) // source cap width in texture px (the pill's round end)
  drawScaled(img, { x: 0, y: 0, w: sc, h: img.height }, ctx, 0, 0, cap * K, h * K)
  drawScaled(img, { x: img.width - sc, y: 0, w: sc, h: img.height }, ctx, (w - cap) * K, 0, cap * K, h * K)
  if (w > 2 * cap) drawScaled(img, { x: sc, y: 0, w: img.width - 2 * sc, h: img.height }, ctx, cap * K, 0, (w - 2 * cap) * K, h * K)
  newTexture(scene, key, c)
  return key
}

// ---- platform (caps + 16 gp mid slices, visual width snapped to 16 gp, min 80) and ground (32x80 tiles, baked in 256 gp chunks) -----------------
export const platformWidth = w => Math.max(80, Math.round(w / 16) * 16)
export function platformTexture(scene, width) {
  const vw = platformWidth(width), key = 'spr_pl_' + vw
  if (scene.textures.exists(key)) return { key, vw }
  const L = srcOf(scene, 'mt_platform_left'), M = srcOf(scene, 'mt_platform_mid'), R = srcOf(scene, 'mt_platform_right')
  if (!L || !M || !R) return null
  const K = RES, c = makeCanvas(vw * K, 22 * K), ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  for (let x = 32; x < vw - 32; x += 16) ctx.drawImage(M, 0, 0, M.width / 2, M.height, x * K, 0, 16 * K, 22 * K)
  ctx.drawImage(L, 0, 0, L.width, L.height, 0, 0, 32 * K, 22 * K)
  ctx.drawImage(R, 0, 0, R.width, R.height, (vw - 32) * K, 0, 32 * K, 22 * K)
  newTexture(scene, key, c)
  return { key, vw }
}

const GT = 32, GCHUNK = 8
/** Image placements for a ground strip of p.width x p.height gp: [{ key, x, y, w, h }] (origin 0,0, scale 1/RES). */
export function groundChunks(scene, p) {
  const L = srcOf(scene, 'mt_ground_left'), M = srcOf(scene, 'mt_ground_mid'), R = srcOf(scene, 'mt_ground_right')
  if (!L || !M || !R) return null
  const K = RES, cols = Math.ceil(p.width / GT), left = p.x - p.width / 2, top = p.y - p.height / 2, out = []
  for (let c0 = 0; c0 < cols; c0 += GCHUNK) {
    const c1 = Math.min(cols, c0 + GCHUNK), wGp = Math.min(c1 * GT, p.width) - c0 * GT
    const hasL = c0 === 0, hasR = c1 === cols
    const key = 'spr_gc' + K + '_' + wGp + 'x' + p.height + (hasL ? 'L' : '') + (hasR ? 'R' : '')
    if (!scene.textures.exists(key)) {
      const c = makeCanvas(wGp * K, p.height * K), ctx = c.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      for (let col = c0; col < c1; col++) {
        const x = (col - c0) * GT
        ctx.drawImage(M, 0, 0, M.width, M.height, x * K, 0, GT * K, p.height * K)
      }
      if (hasL) ctx.drawImage(L, 0, 0, L.width, L.height, 0, 0, GT * K, p.height * K)
      if (hasR) ctx.drawImage(R, 0, 0, R.width, R.height, (wGp - GT) * K, 0, GT * K, p.height * K)
      newTexture(scene, key, c)
    }
    out.push({ key, x: left + c0 * GT, y: top, w: wGp, h: p.height })
  }
  return out
}
