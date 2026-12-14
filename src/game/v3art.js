// Designer art v3 (hazards, caves): optional. Loaded only by levels that use hazards / caves (today: the /?debug&test=N prototypes);
// every runtime texture falls back to the generated placeholder from assets.js when a file is missing or fails to decode.
// Files live in public/assets/v3/ (a trimmed copy of /workspace/reindeer-rescue-art/export: hazards_atlas.json + sheets + terrain + cave bg).
import { TEX, ASSET_DIR, makeCanvas, drawScaled, newTexture } from './assets.js'
import { RES } from './res.js'

const ATLAS = 'rr3'
const SOLO = ['rotator_arm_seg', 'rotator_post_seg', 'pusher_shaft_seg', 'fx_glow_warm', 'cave_ledge_left', 'cave_ledge_mid', 'cave_ledge_right', 'cave_ledge_small', 'cave_fill', 'cave_fill_b']
const TILE_PARTS = ['edge_t', 'edge_b', 'edge_l', 'edge_r', 'outer_tl', 'outer_tr', 'outer_bl', 'outer_br', 'inner_tl', 'inner_tr', 'inner_bl', 'inner_br']
const CAVE_BG = [['v3_bg_cave_sky', 'bg_cave_sky.jpg'], ['v3_bg_cave_far', 'bg_cave_far.png'], ['v3_bg_cave_mid', 'bg_cave_mid.png']]

// extra runtime texture keys that only exist when the art is present
export const TEX3 = {
  thr: [0, 1, 2, 3, 4].map(i => 'spr_thr' + i), pbaseOn: 'spr_pbase_on', pheadHit: 'spr_phead_hit', mount: 'spr_mount',
  lit: [0, 1, 2, 3].map(i => 'spr_lit' + i), splatG: [0, 1, 2, 3].map(i => 'spr_splatg' + i), splatH: [0, 1, 2, 3].map(i => 'spr_splath' + i)
}

export function queueV3(loader) {
  loader.setPath(ASSET_DIR + 'v3/')
  loader.multiatlas(ATLAS, 'hazards_atlas.json')
  for (const n of SOLO) loader.image('v3_' + n, n + '.png')
  for (const n of TILE_PARTS) loader.image('v3_cave_' + n, 'cave_' + n + '.png')
  for (const [k, f] of CAVE_BG) loader.image(k, f)
  loader.setPath(ASSET_DIR)
}

const src = (scene, key) => (scene.textures.exists(key) ? scene.textures.get(key).getSourceImage() : null)
function frameImg(scene, name) {
  if (!scene.textures.exists(ATLAS)) return null
  const f = scene.textures.getFrame(ATLAS, name)
  return f && f.source && f.source.image ? f : null
}

// build every runtime texture the art covers; returns the list of keys that were replaced (empty = nothing loaded)
export function applyV3Art(scene) {
  const K = RES, done = []
  const fromFrame = (key, name, w, h) => {
    const f = frameImg(scene, name)
    if (!f) return false
    const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
    drawScaled(f.source.image, { x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight }, ctx, 0, 0, w * K, h * K)
    newTexture(scene, key, c); done.push(key)
    return true
  }
  const fromSolo = (key, name, w, h) => {
    const img = src(scene, 'v3_' + name)
    if (!img) return false
    const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
    drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, ctx, 0, 0, w * K, h * K)
    newTexture(scene, key, c); done.push(key)
    return true
  }
  fromFrame(TEX.hub, 'rotator_hub_0', 40, 40)
  fromFrame(TEX.tip, 'rotator_arm_tip', 40, 40)
  fromFrame(TEX3.mount, 'rotator_mount_floor', 48, 16)
  fromSolo(TEX.arm, 'rotator_arm_seg', 32, 20)
  fromSolo(TEX.post, 'rotator_post_seg', 16, 16)
  fromFrame(TEX.pbase, 'pusher_housing_0', 48, 48)
  fromFrame(TEX3.pbaseOn, 'pusher_housing_1', 48, 48)
  fromSolo(TEX.pshaft, 'pusher_shaft_seg', 16, 16)
  fromFrame(TEX.phead, 'pusher_head_idle', 40, 64)
  fromFrame(TEX.pheadTell, 'pusher_head_tell', 40, 64)
  fromFrame(TEX3.pheadHit, 'pusher_head_hit', 40, 64)
  for (let i = 0; i < 5; i++) fromFrame(TEX3.thr[i], 'enemy_throw_' + i, 56, 56)
  fromFrame(TEX.ball, 'snowball_0', 20, 20)
  fromFrame(TEX.alert, 'fx_alert_0', 16, 24)
  fromFrame(TEX.icicle, 'icicle_hang', 24, 56)
  fromFrame(TEX.lantern, 'checkpoint_off', 24, 48)
  for (let i = 0; i < 4; i++) { fromFrame(TEX3.lit[i], 'checkpoint_lit_' + i, 24, 48); fromFrame(TEX3.splatG[i], 'fx_splat_ground_' + i, 40, 32); fromFrame(TEX3.splatH[i], 'fx_splat_hit_' + i, 40, 40) }
  if (scene.textures.exists(TEX3.lit[0])) { newTexture(scene, TEX.lanternLit, cloneCanvas(scene, TEX3.lit[0])); done.push(TEX.lanternLit) }
  fromSolo(TEX.glow, 'fx_glow_warm', 96, 96)

  // cave backdrop: sky + far + mid baked into ONE 960x540 (x min(RES,2)) texture, then the three 1920x1080 sources are freed
  const sky = src(scene, 'v3_bg_cave_sky'), far = src(scene, 'v3_bg_cave_far'), mid = src(scene, 'v3_bg_cave_mid')
  if (sky) {
    const bk = Math.min(K, 2), c = makeCanvas(960 * bk, 540 * bk), ctx = c.getContext('2d')
    for (const img of [sky, far, mid]) if (img) drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, ctx, 0, 0, 960 * bk, 540 * bk)
    newTexture(scene, TEX.cavebg, c); done.push(TEX.cavebg)
    scene.game.cavebgScale = bk
  }
  for (const [k] of CAVE_BG) if (scene.textures.exists(k)) scene.textures.remove(k)
  scene.game.v3Art = done.length > 0
  return done
}

function cloneCanvas(scene, key) {
  const img = scene.textures.get(key).getSourceImage()
  const c = makeCanvas(img.width, img.height)
  c.getContext('2d').drawImage(img, 0, 0)
  return c
}

// ---- terrain: autotiled cave slabs (32 gp tiles) and thin ledges ---------------------------------------------------------------
function pickTile(solid, r, c) {
  if (!solid(r, c)) return null
  const u = !solid(r - 1, c), d = !solid(r + 1, c), l = !solid(r, c - 1), rt = !solid(r, c + 1)
  let n
  if (u && l) n = 'outer_tl'; else if (u && rt) n = 'outer_tr'; else if (d && l) n = 'outer_bl'; else if (d && rt) n = 'outer_br'
  else if (u) n = 'edge_t'; else if (d) n = 'edge_b'; else if (l) n = 'edge_l'; else if (rt) n = 'edge_r'
  else if (!solid(r - 1, c - 1)) n = 'inner_tl'; else if (!solid(r - 1, c + 1)) n = 'inner_tr'; else if (!solid(r + 1, c - 1)) n = 'inner_bl'; else if (!solid(r + 1, c + 1)) n = 'inner_br'
  else n = (r * 7 + c * 3) % 6 === 0 ? 'fill_b' : 'fill'
  return n
}

/** Texture key for a rock slab of w x h gp (cave_* autotile). Outside the level counts as solid (spec), everything else as air. */
export function slabTexture(scene, key, p, worldW, worldH) {
  if (scene.textures.exists(key)) return key
  const K = RES, T = 32
  const cols = Math.ceil(p.width / T), rows = Math.ceil(p.height / T)
  const left = p.x - p.width / 2, top = p.y - p.height / 2
  const solid = (r, c) => {
    if (r >= 0 && c >= 0 && r < rows && c < cols) return true
    const wx = left + (c + 0.5) * T, wy = top + (r + 0.5) * T
    return wx < 0 || wx > worldW || wy > worldH // map edge = solid
  }
  const cv = makeCanvas(p.width * K, p.height * K), ctx = cv.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const n = pickTile(solid, r, c)
      const img = src(scene, 'v3_cave_' + n) || src(scene, 'v3_' + (n === 'fill_b' ? 'cave_fill_b' : 'cave_fill')) || src(scene, 'v3_cave_fill')
      if (!img) continue
      const w = Math.min(T, p.width - c * T), h = Math.min(T, p.height - r * T)
      ctx.drawImage(img, 0, 0, img.width * (w / T), img.height * (h / T), c * T * K, r * T * K, w * K, h * K)
    }
  }
  newTexture(scene, key, cv)
  return key
}

/** Texture for a thin cave ledge of width w: left cap + tiled mid + right cap (the v2 platform build, 22 gp high). */
export function ledgeTexture(scene, w) {
  const key = 'spr_ledge_' + w
  if (scene.textures.exists(key)) return key
  const K = RES, H = 22
  const L = src(scene, 'v3_cave_ledge_left'), M = src(scene, 'v3_cave_ledge_mid'), R = src(scene, 'v3_cave_ledge_right')
  if (!L || !M || !R) return null
  const cv = makeCanvas(w * K, H * K), ctx = cv.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  const cap = 32
  for (let x = cap; x < w - cap; x += 32) { const seg = Math.min(32, w - cap - x); ctx.drawImage(M, 0, 0, M.width * (seg / 32), M.height, x * K, 0, seg * K, H * K) }
  ctx.drawImage(L, 0, 0, L.width, L.height, 0, 0, cap * K, H * K)
  ctx.drawImage(R, 0, 0, R.width, R.height, (w - cap) * K, 0, cap * K, H * K)
  newTexture(scene, key, cv)
  return key
}
