// Designer art v3 / v3.1 (hazards, caves, one-way ledges, moving platforms): optional and loaded per level GROUP.
//   haz   : the hazard atlas (rotators, pushers, snowman throw, snowball, splats, alert, icicles, checkpoint, push puff, snow trail) + a few strips
//   cave  : cave tile set, cave ledges, one-way cave shelves, shaft rim caps (only levels with a cave)
//   snow  : one-way snow planks (surface levels with one-way ledges)
//   mplat : the 96 gp moving platform and its rail
//   bg:<theme> : cave backdrop layers (sky/far/mid), baked into ONE texture then freed (only cave levels)
// A level that needs none of them (classic levels) loads nothing from assets/v3. Every runtime texture falls back to the generated
// placeholder from assets.js when a file is missing or fails to decode (tested with every v3 request blocked).
import { TEX, ASSET_DIR, makeCanvas, drawScaled, newTexture } from './assets.js'
import { RES } from './res.js'

const ATLAS = 'rr3'
const TILE_PARTS = ['edge_t', 'edge_b', 'edge_l', 'edge_r', 'outer_tl', 'outer_tr', 'outer_bl', 'outer_br', 'inner_tl', 'inner_tr', 'inner_bl', 'inner_br']
const GROUPS = {
  haz: { atlas: true, solo: ['rotator_arm_seg', 'rotator_post_seg', 'pusher_shaft_seg', 'fx_glow_warm'] },
  cave: {
    solo: ['cave_ledge_left', 'cave_ledge_mid', 'cave_ledge_right', 'cave_ledge_small', 'cave_fill', 'cave_fill_b', 'oneway_cave_left', 'oneway_cave_mid', 'oneway_cave_right',
      'shaft_rim_left', 'shaft_rim_mid', 'shaft_rim_right', ...TILE_PARTS.map(n => 'cave_' + n)]
  },
  snow: { solo: ['oneway_snow_left', 'oneway_snow_mid', 'oneway_snow_right'] },
  mplat: { solo: ['mplatform_96', 'mrail_h_mid', 'mrail_end_l', 'mrail_end_r'] }
}
const BG = { cave: [['sky', 'bg_cave_sky.jpg'], ['far', 'bg_cave_far.png'], ['mid', 'bg_cave_mid.png']], cavea: [['sky', 'bg_cavea_sky.jpg'], ['far', 'bg_cavea_far.png'], ['mid', 'bg_cavea_mid.png']] }

// extra runtime texture keys that only exist when the art is present
export const TEX3 = {
  thr: [0, 1, 2, 3, 4].map(i => 'spr_thr' + i), pbaseOn: 'spr_pbase_on', pheadHit: 'spr_phead_hit', mount: 'spr_mount',
  lit: [0, 1, 2, 3].map(i => 'spr_lit' + i), splatG: [0, 1, 2, 3].map(i => 'spr_splatg' + i), splatH: [0, 1, 2, 3].map(i => 'spr_splath' + i),
  puff: [0, 1, 2, 3].map(i => 'spr_puff' + i), trail: [0, 1, 2].map(i => 'spr_trail' + i),
  iciS: ['hang', 'tremble', 'fall'].map(n => 'spr_icis_' + n), iciL: ['hang', 'tremble', 'fall'].map(n => 'spr_icil_' + n), shatter: [0, 1, 2, 3].map(i => 'spr_shatter' + i),
  mplat: 'spr_mplat96', railMid: 'spr_rail_mid', railL: 'spr_rail_l', railR: 'spr_rail_r', rimL: 'spr_rim_l', rimR: 'spr_rim_r', rimM: 'spr_rim_m'
}
export const cavebgKey = theme => 'spr_cavebg_' + (theme || 'cave')

/** Which art groups a level needs. Classic levels need none. */
export function groupsFor(level) {
  const g = new Set()
  const hazards = (level.rotators || []).length || (level.pushers || []).length || (level.throwers || []).length || (level.checkpoints || []).length || (level.icicles || []).length
  if (hazards) g.add('haz')
  if ((level.caves || []).length) g.add('cave')
  if ((level.platforms || []).some(p => p.kind === 'oneway_snow')) g.add('snow')
  if ((level.platforms || []).some(p => p.kind === 'oneway_cave')) g.add('cave')
  if ((level.mplatforms || []).length) g.add('mplat')
  return g
}
const themeOf = level => level.caveTheme || 'cave'

export function queueV3(loader, level) {
  const game = loader.scene.game
  game.v3Queued = game.v3Queued || new Set()
  loader.setPath(ASSET_DIR + 'v3/')
  for (const g of groupsFor(level)) {
    if (game.v3Queued.has(g)) continue
    game.v3Queued.add(g)
    const def = GROUPS[g]
    if (def.atlas) loader.multiatlas(ATLAS, 'hazards_atlas.json')
    for (const n of def.solo) loader.image('v3_' + n, n + '.png')
  }
  if ((level.caves || []).length) {
    const th = themeOf(level), key = 'bg:' + th
    if (!game.v3Queued.has(key) && !loader.scene.textures.exists(cavebgKey(th))) {
      game.v3Queued.add(key)
      for (const [part, f] of BG[th] || BG.cave) loader.image('v3_bg_' + th + '_' + part, f)
    }
  }
  loader.setPath(ASSET_DIR)
}

const src = (scene, key) => (scene.textures.exists(key) ? scene.textures.get(key).getSourceImage() : null)
function frameImg(scene, name) {
  if (!scene.textures.exists(ATLAS)) return null
  const f = scene.textures.getFrame(ATLAS, name)
  return f && f.source && f.source.image ? f : null
}
const solo = n => 'v3_' + n

/** Build the runtime textures for the groups this level needs (idempotent). Returns the keys that were replaced. */
export function applyV3Art(scene, level) {
  const game = scene.game
  game.v3Applied = game.v3Applied || new Set()
  const K = RES, done = []
  const todo = [...groupsFor(level)].filter(g => !game.v3Applied.has(g))
  const fromFrame = (key, name, w, h) => {
    const f = frameImg(scene, name)
    if (!f) return false
    const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
    drawScaled(f.source.image, { x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight }, ctx, 0, 0, w * K, h * K)
    newTexture(scene, key, c); done.push(key)
    return true
  }
  const fromSolo = (key, name, w, h) => {
    const img = src(scene, solo(name))
    if (!img) return false
    const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
    drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, ctx, 0, 0, w * K, h * K)
    newTexture(scene, key, c); done.push(key)
    return true
  }
  for (const g of todo) {
    game.v3Applied.add(g)
    if (g === 'haz') {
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
      for (let i = 0; i < 4; i++) {
        fromFrame(TEX3.lit[i], 'checkpoint_lit_' + i, 24, 48); fromFrame(TEX3.splatG[i], 'fx_splat_ground_' + i, 40, 32)
        fromFrame(TEX3.splatH[i], 'fx_splat_hit_' + i, 40, 40); fromFrame(TEX3.puff[i], 'fx_push_puff_' + i, 40, 40); fromFrame(TEX3.shatter[i], 'icicle_shatter_' + i, 40, 40)
      }
      for (let i = 0; i < 3; i++) {
        fromFrame(TEX3.trail[i], 'fx_trail_' + i, 16, 16)
        fromFrame(TEX3.iciS[i], 'icicle_s_' + ['hang', 'tremble', 'fall'][i], 20, 44); fromFrame(TEX3.iciL[i], 'icicle_l_' + ['hang', 'tremble', 'fall'][i], 28, 64)
      }
      if (scene.textures.exists(TEX3.lit[0])) { newTexture(scene, TEX.lanternLit, cloneCanvas(scene, TEX3.lit[0])); done.push(TEX.lanternLit) }
      fromSolo(TEX.glow, 'fx_glow_warm', 96, 96)
    } else if (g === 'cave') {
      fromSolo(TEX3.rimL, 'shaft_rim_left', 28, 20); fromSolo(TEX3.rimR, 'shaft_rim_right', 28, 20); fromSolo(TEX3.rimM, 'shaft_rim_mid', 52, 20)
    } else if (g === 'mplat') {
      fromSolo(TEX3.mplat, 'mplatform_96', 96, 22); fromSolo(TEX3.railMid, 'mrail_h_mid', 16, 14); fromSolo(TEX3.railL, 'mrail_end_l', 14, 26); fromSolo(TEX3.railR, 'mrail_end_r', 14, 26)
    }
  }
  // cave backdrop: sky + far + mid baked into ONE 960x540 (x min(RES,2)) texture, then the three 1920x1080 sources are freed
  if ((level.caves || []).length) {
    const th = themeOf(level)
    const names = (BG[th] || BG.cave).map(([p]) => 'v3_bg_' + th + '_' + p)
    const imgs = names.map(n => src(scene, n))
    if (imgs[0] && !scene.textures.exists(cavebgKey(th))) {
      const bk = Math.min(K, 2), c = makeCanvas(960 * bk, 540 * bk), ctx = c.getContext('2d')
      for (const img of imgs) if (img) drawScaled(img, { x: 0, y: 0, w: img.width, h: img.height }, ctx, 0, 0, 960 * bk, 540 * bk)
      newTexture(scene, cavebgKey(th), c); done.push(cavebgKey(th))
      scene.game.cavebgScale = bk
    }
    for (const n of names) if (scene.textures.exists(n)) scene.textures.remove(n)
  }
  scene.game.v3Art = scene.game.v3Art || done.length > 0
  scene.game.v3Have = scene.game.v3Have || new Set()
  for (const g of todo) scene.game.v3Have.add(g)
  return done
}
export const hasGroup = (scene, g) => !!(scene.game.v3Art && scene.game.v3Have && scene.game.v3Have.has(g) && scene.textures.exists(g === 'cave' ? 'v3_cave_fill' : g === 'snow' ? 'v3_oneway_snow_mid' : g === 'haz' ? ATLAS : TEX3.mplat))

function cloneCanvas(scene, key) {
  const img = scene.textures.get(key).getSourceImage()
  const c = makeCanvas(img.width, img.height)
  c.getContext('2d').drawImage(img, 0, 0)
  return c
}

// ---- terrain: autotiled cave slabs (32 gp tiles), baked in 256 gp wide CHUNKS that are deduplicated ------------------------------
// A long slab is mostly identical interior chunks, so a 3,840 gp floor costs a handful of small textures instead of one huge canvas.
// Chunks are baked at min(RES, 2) because the art is 2 texture px per gp (a bigger bake would only upscale it).
const T = 32, CHUNK = 8
function pickTile(solid, r, c) {
  if (!solid(r, c)) return null
  const u = !solid(r - 1, c), d = !solid(r + 1, c), l = !solid(r, c - 1), rt = !solid(r, c + 1)
  let n
  if (u && l) n = 'outer_tl'; else if (u && rt) n = 'outer_tr'; else if (d && l) n = 'outer_bl'; else if (d && rt) n = 'outer_br'
  else if (u) n = 'edge_t'; else if (d) n = 'edge_b'; else if (l) n = 'edge_l'; else if (rt) n = 'edge_r'
  else if (!solid(r - 1, c - 1)) n = 'inner_tl'; else if (!solid(r - 1, c + 1)) n = 'inner_tr'; else if (!solid(r + 1, c - 1)) n = 'inner_bl'; else if (!solid(r + 1, c + 1)) n = 'inner_br'
  else n = (r * 7 + (c % CHUNK) * 3) % 6 === 0 ? 'fill_b' : 'fill'
  return n
}
export const slabBake = () => Math.min(RES, 2)

/** Image placements for a rock slab of p.width x p.height gp: [{ key, x, y, w, h }] (origin 0,0, scale 1/slabBake()). Outside the level counts as solid. */
export function slabChunks(scene, p, worldW, worldH) {
  const kb = slabBake()
  const cols = Math.ceil(p.width / T), rows = Math.ceil(p.height / T)
  const left = p.x - p.width / 2, top = p.y - p.height / 2
  const solid = (r, c) => {
    if (r >= 0 && c >= 0 && r < rows && c < cols) return true
    const wx = left + (c + 0.5) * T, wy = top + (r + 0.5) * T
    return wx < 0 || wx > worldW || wy > worldH // map edge = solid
  }
  const out = []
  for (let c0 = 0; c0 < cols; c0 += CHUNK) {
    const c1 = Math.min(cols, c0 + CHUNK)
    const wGp = Math.min(c1 * T, p.width) - c0 * T
    const names = []
    for (let r = 0; r < rows; r++) for (let c = c0; c < c1; c++) names.push(pickTile(solid, r, c))
    const key = 'spr_sc' + kb + '_' + wGp + 'x' + p.height + '_' + hash(names.join(','))
    if (!scene.textures.exists(key)) {
      const cv = makeCanvas(wGp * kb, p.height * kb), ctx = cv.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      let i = 0
      for (let r = 0; r < rows; r++) {
        for (let c = c0; c < c1; c++) {
          const n = names[i++]
          const img = src(scene, 'v3_cave_' + n) || src(scene, 'v3_cave_' + (n === 'fill_b' ? 'fill_b' : 'fill')) || src(scene, 'v3_cave_fill')
          if (!img) continue
          const w = Math.min(T, p.width - c * T), h = Math.min(T, p.height - r * T)
          ctx.drawImage(img, 0, 0, img.width * (w / T), img.height * (h / T), (c - c0) * T * kb, r * T * kb, w * kb, h * kb)
        }
      }
      newTexture(scene, key, cv)
    }
    out.push({ key, x: left + c0 * T, y: top, w: wGp, h: p.height })
  }
  return out
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return (h >>> 0).toString(36) }

/** Texture for a thin ledge of width w (multiple of 32): kind 'ledge' = solid cave ledge (22 gp), 'oneway_cave' / 'oneway_snow' = jump-through shelf (13 gp). */
export function ledgeTexture(scene, w, kind = 'ledge') {
  const key = 'spr_' + kind + '_' + w
  if (scene.textures.exists(key)) return key
  const K = RES
  const prefix = kind === 'ledge' ? 'cave_ledge' : kind
  const H = kind === 'ledge' ? 22 : 13
  const L = src(scene, solo(prefix + '_left')), M = src(scene, solo(prefix + '_mid')), R = src(scene, solo(prefix + '_right'))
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
