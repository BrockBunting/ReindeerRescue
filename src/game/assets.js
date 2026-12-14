// Single source of truth for every asset key, path and fallback.
// Drop new art in public/assets/ using the filenames below and it just works (see ASSETS.md).
import { PLAYER_BODY_W, PLAYER_BODY_H } from './physics.js'
import { RES } from './res.js'

export const ASSET_DIR = 'assets/' // relative to index.html, works with base './'

// ---- raw files -------------------------------------------------------------------------
// key -> file. All sprite files are transparent PNGs of ANY size; they are auto-trimmed and
// scaled at load time (see normalizeTextures) so the designer never has to match pixel sizes.
export const SPRITE_FILES = {
  reindeer_idle: 'reindeer_idle.png',
  reindeer_run: 'reindeer_run.png',
  reindeer_jump: 'reindeer_jump.png',
  present: 'present.png',
  enemy: 'enemy.png',
  platform: 'platform.png'
}

// 16:9 images, any resolution >= 960x540. bg_night is needed by the title screen, the rest
// are loaded on demand by the first level that uses them.
export const BACKGROUND_FILES = {
  bg_night: 'bg_night.jpg',
  bg_village: 'bg_village.jpg',
  bg_aurora: 'bg_aurora.jpg'
}
export const BACKGROUND_SKY = {
  bg_night: ['#0a1628', '#1d3b66'],
  bg_village: ['#2b5a8c', '#a9d3f0'],
  bg_aurora: ['#06132a', '#1f7a6a']
}

// Optional: the game runs silently if this is missing or can't be decoded.
export const AUDIO_FILES = { bgm: ['bgm.ogg', 'bgm.mp3'] } // first playable format wins

// ---- runtime textures (what the game actually uses) ----------------------------------
export const TEX = {
  idle: 'spr_idle',
  run: 'spr_run',
  jump: 'spr_jump',
  present: 'spr_present',
  enemy: 'spr_enemy',
  platform: 'spr_platform',
  ground: 'spr_ground',
  spark: 'spr_spark',
  flake: 'spr_flake',
  // v6 prototype art (generated placeholders; replace with the designer's sheets, see docs/DESIGN_PLAN_v6.md)
  hub: 'spr_hub', arm: 'spr_arm', tip: 'spr_tip', post: 'spr_post',
  pbase: 'spr_pbase', pshaft: 'spr_pshaft', phead: 'spr_phead', pheadTell: 'spr_phead_tell', lamp: 'spr_lamp',
  thrower: 'spr_thrower', throwArm: 'spr_tarm', alert: 'spr_alert', ball: 'spr_ball',
  ice: 'spr_ice', cavebg: 'spr_cavebg', icicle: 'spr_icicle', lantern: 'spr_lantern', lanternLit: 'spr_lantern_lit', glow: 'spr_glow'
}

export const PLAYER_CELL = { w: 64, h: 64 } // all three reindeer poses share this cell
export const PLAYER_HEIGHT = 56 // idle pose is scaled so its trimmed art is this tall
export const PRESENT_SIZE = 40 // the designer's present cell (art bottom-aligned)
export const ENEMY_CELL = { w: 56, h: 56 } // the designer's snowman cell; the hitbox below is unchanged
export const ENEMY_BODY = { w: 36, h: 40 }
export const PLATFORM_TEX = { w: 432, h: 72 } // stretched to every platform's size at draw time
export const GROUND_TEX = { w: 320, h: 80 } // one seamless (mirrored) repeat unit for the ground strip

export const PLAYER_BODY_OFFSET = {
  x: (PLAYER_CELL.w - PLAYER_BODY_W) / 2,
  y: PLAYER_CELL.h - PLAYER_BODY_H // feet are aligned to the bottom of the cell
}

// ---- loading -----------------------------------------------------------------------------
export function queueCoreAssets(loader) {
  loader.setPath(ASSET_DIR)
  for (const [key, file] of Object.entries(SPRITE_FILES)) loader.image(key, file)
  for (const [key, files] of Object.entries(AUDIO_FILES)) loader.audio(key, files)
}

export function queueBackground(loader, key) {
  loader.setPath(ASSET_DIR)
  loader.image(key, BACKGROUND_FILES[key])
}

// ---- helpers: bbox + high quality downscale -------------------------------------------
export function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

function alphaBBox(img) {
  const w = img.width, h = img.height
  const c = makeCanvas(w, h)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, w, h).data
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 40) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) return { x: 0, y: 0, w, h }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }
}

// draw a source rect into a destination rect, halving step by step so big downscales stay sharp
export function drawScaled(img, sb, ctx, dx, dy, dw, dh) {
  let cur = img, sx = sb.x, sy = sb.y, sw = sb.w, sh = sb.h
  while (sw > dw * 2 && sh > dh * 2) {
    const nw = Math.max(Math.ceil(sw / 2), 1), nh = Math.max(Math.ceil(sh / 2), 1)
    const t = makeCanvas(nw, nh)
    const tc = t.getContext('2d')
    tc.imageSmoothingQuality = 'high'
    tc.drawImage(cur, sx, sy, sw, sh, 0, 0, nw, nh)
    cur = t; sx = 0; sy = 0; sw = nw; sh = nh
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cur, sx, sy, sw, sh, dx, dy, dw, dh)
}

function sourceOf(scene, key, failed) {
  if (failed && failed.has(key)) return null
  if (!scene.textures.exists(key)) return null
  const img = scene.textures.get(key).getSourceImage()
  return img && img.width > 1 && img.height > 1 ? img : null
}

// ---- fallback art (used when a file is missing/corrupt) -------------------------------
const FALLBACK = {
  reindeer(ctx, w, h, pose) {
    const bob = pose === 'jump' ? -4 : 0
    ctx.fillStyle = '#8b5a2b'
    ctx.fillRect(w * 0.28, h * 0.52 + bob, w * 0.42, h * 0.22) // body
    ctx.fillRect(w * 0.3, h * 0.72 + bob, 5, h * 0.26 - bob) // legs
    ctx.fillRect(w * 0.6, h * 0.72 + bob, 5, h * 0.26 - bob)
    ctx.beginPath(); ctx.arc(w * 0.72, h * 0.4 + bob, 9, 0, 7); ctx.fill() // head
    ctx.strokeStyle = '#5d3a1a'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(w * 0.7, h * 0.3 + bob); ctx.lineTo(w * 0.66, h * 0.12); ctx.moveTo(w * 0.76, h * 0.3 + bob); ctx.lineTo(w * 0.82, h * 0.12); ctx.stroke()
    ctx.fillStyle = '#e53935'
    ctx.beginPath(); ctx.arc(w * 0.82, h * 0.42 + bob, 3.5, 0, 7); ctx.fill() // nose
  },
  present(ctx, w, h) {
    ctx.fillStyle = '#d32f2f'; ctx.fillRect(2, 8, w - 4, h - 10)
    ctx.fillStyle = '#ffd54f'; ctx.fillRect(w / 2 - 3, 8, 6, h - 10); ctx.fillRect(2, h / 2, w - 4, 6)
    ctx.beginPath(); ctx.arc(w / 2 - 6, 6, 6, 0, 7); ctx.arc(w / 2 + 6, 6, 6, 0, 7); ctx.fill()
  },
  enemy(ctx, w, h) {
    ctx.fillStyle = '#f5f9ff'
    ctx.beginPath(); ctx.arc(w / 2, h - 13, 13, 0, 7); ctx.fill()
    ctx.beginPath(); ctx.arc(w / 2, h * 0.34, 9, 0, 7); ctx.fill()
    ctx.fillStyle = '#222'; ctx.fillRect(w / 2 - 8, h * 0.06, 16, 7)
    ctx.fillRect(w / 2 - 4, h * 0.3, 2, 2); ctx.fillRect(w / 2 + 2, h * 0.3, 2, 2)
    ctx.fillStyle = '#ff9800'; ctx.fillRect(w / 2, h * 0.36, 8, 3)
  },
  platform(ctx, w, h) {
    ctx.fillStyle = '#6d4c2f'; ctx.fillRect(0, 6, w, h - 6)
    ctx.fillStyle = '#f4f9ff'; ctx.fillRect(0, 0, w, 14)
  }
}

export function newTexture(scene, key, canvas) {
  if (scene.textures.exists(key)) scene.textures.remove(key)
  scene.textures.addCanvas(key, canvas)
}

// ---- build every runtime texture from whatever loaded (or a fallback) ----------------
export function normalizeTextures(scene, failed) {
  const K = RES // every runtime texture is drawn K times larger than its logical size (see res.js)
  const missing = []
  const idleImg = sourceOf(scene, 'reindeer_idle', failed)
  const idleBox = idleImg ? alphaBBox(idleImg) : null
  const scale = idleBox ? (PLAYER_HEIGHT * K) / idleBox.h : 1

  // run a fallback drawer in logical units on a K-times larger canvas
  const fallback = (ctx, fn, w, h, ...args) => { ctx.save(); ctx.scale(K, K); fn(ctx, w, h, ...args); ctx.restore() }

  for (const [srcKey, texKey, pose] of [
    ['reindeer_idle', TEX.idle, 'idle'], ['reindeer_run', TEX.run, 'run'], ['reindeer_jump', TEX.jump, 'jump']
  ]) {
    const cw = PLAYER_CELL.w * K, ch = PLAYER_CELL.h * K
    const c = makeCanvas(cw, ch)
    const ctx = c.getContext('2d')
    const img = sourceOf(scene, srcKey, failed)
    if (img && idleBox) {
      const b = alphaBBox(img)
      const s2 = Math.min(scale, (cw - 2 * K) / b.w, (ch - 2 * K) / b.h)
      const dw = b.w * s2, dh = b.h * s2
      drawScaled(img, b, ctx, (cw - dw) / 2, ch - dh, dw, dh)
    } else {
      missing.push(srcKey)
      fallback(ctx, FALLBACK.reindeer, PLAYER_CELL.w, PLAYER_CELL.h, pose)
    }
    newTexture(scene, texKey, c)
  }

  // present: centred, fitted into a square
  {
    const n = PRESENT_SIZE * K
    const c = makeCanvas(n, n), ctx = c.getContext('2d')
    const img = sourceOf(scene, 'present', failed)
    if (img) {
      const b = alphaBBox(img), s2 = Math.min(n / b.w, n / b.h)
      drawScaled(img, b, ctx, (n - b.w * s2) / 2, (n - b.h * s2) / 2, b.w * s2, b.h * s2)
    } else { missing.push('present'); fallback(ctx, FALLBACK.present, PRESENT_SIZE, PRESENT_SIZE) }
    newTexture(scene, TEX.present, c)
  }

  // enemy: bottom-aligned
  {
    const w = ENEMY_CELL.w * K, h = ENEMY_CELL.h * K
    const c = makeCanvas(w, h), ctx = c.getContext('2d')
    const img = sourceOf(scene, 'enemy', failed)
    if (img) {
      const b = alphaBBox(img), s2 = Math.min((w - 2 * K) / b.w, (46 * K) / b.h)
      drawScaled(img, b, ctx, (w - b.w * s2) / 2, h - b.h * s2, b.w * s2, b.h * s2)
    } else { missing.push('enemy'); fallback(ctx, FALLBACK.enemy, ENEMY_CELL.w, ENEMY_CELL.h) }
    newTexture(scene, TEX.enemy, c)
  }

  // platform: trimmed art stretched to a standard strip (stretched again to each platform)
  {
    const w = PLATFORM_TEX.w * K, h = PLATFORM_TEX.h * K
    const c = makeCanvas(w, h), ctx = c.getContext('2d')
    const img = sourceOf(scene, 'platform', failed)
    if (img) drawScaled(img, alphaBBox(img), ctx, 0, 0, w, h)
    else { missing.push('platform'); fallback(ctx, FALLBACK.platform, PLATFORM_TEX.w, PLATFORM_TEX.h) }
    newTexture(scene, TEX.platform, c)

    // ground: the middle of the platform art (no rounded end caps) + its mirror image, so the
    // repeat joins are seamless; drawn at the real ground height so no tile scaling is needed
    const gw = GROUND_TEX.w * K, gh = GROUND_TEX.h * K
    const g = makeCanvas(gw * 2, gh), gctx = g.getContext('2d')
    gctx.imageSmoothingQuality = 'high'
    gctx.drawImage(c, w * 0.15, 0, w * 0.7, h, 0, 0, gw, gh)
    gctx.save(); gctx.translate(gw * 2, 0); gctx.scale(-1, 1)
    gctx.drawImage(c, w * 0.15, 0, w * 0.7, h, 0, 0, gw, gh)
    gctx.restore()
    newTexture(scene, TEX.ground, g)
  }

  // tiny effect textures (always generated, no file needed)
  {
    const c = makeCanvas(8 * K, 8 * K), ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(4 * K, 4 * K, 3.5 * K, 0, 7); ctx.fill()
    newTexture(scene, TEX.spark, c)
    const f = makeCanvas(6 * K, 6 * K), fc = f.getContext('2d')
    const g = fc.createRadialGradient(3 * K, 3 * K, 0, 3 * K, 3 * K, 3 * K)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    fc.fillStyle = g; fc.fillRect(0, 0, 6 * K, 6 * K)
    newTexture(scene, TEX.flake, f)
  }

  makeHazardTextures(scene)

  // free the big source images, we only keep the small normalised textures
  for (const key of Object.keys(SPRITE_FILES)) if (scene.textures.exists(key)) scene.textures.remove(key)
  return missing
}

// Make sure a background texture exists (loaded file, or a generated gradient sky).
export function ensureBackground(scene, key, failed) {
  const img = sourceOf(scene, key, failed)
  if (img) return key
  if (scene.textures.exists(key)) scene.textures.remove(key)
  const c = makeCanvas(960, 540), ctx = c.getContext('2d')
  const [top, bottom] = BACKGROUND_SKY[key] || BACKGROUND_SKY.bg_night
  const g = ctx.createLinearGradient(0, 0, 0, 540)
  g.addColorStop(0, top); g.addColorStop(1, bottom)
  ctx.fillStyle = g; ctx.fillRect(0, 0, 960, 540)
  ctx.fillStyle = 'rgba(255,255,255,0.8)'
  let seed = 7
  for (let i = 0; i < 70; i++) { seed = (seed * 16807) % 2147483647; const x = seed % 960; seed = (seed * 16807) % 2147483647; const y = seed % 300; ctx.fillRect(x, y, 2, 2) }
  ctx.fillStyle = '#e8f1fb'
  ctx.beginPath(); ctx.moveTo(0, 540); for (let x = 0; x <= 960; x += 60) ctx.lineTo(x, 470 + 18 * Math.sin(x * 0.02)); ctx.lineTo(960, 540); ctx.fill()
  newTexture(scene, key, c)
  return key
}


// ---- generated placeholder art for the v6 hazards / ice caves ------------------------------------------------------------
// Everything here is drawn in logical units (gp) on a RES-times larger canvas, so it is as sharp as the rest of the game.
// When the designer's real sheets land (docs/DESIGN_PLAN_v6.md section 9) only this function needs to be replaced by a loader.
const OUTLINE = '#2a2342'
function draw(scene, key, w, h, fn) {
  const K = RES
  const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
  ctx.scale(K, K)
  ctx.lineJoin = 'round'; ctx.lineCap = 'round'
  fn(ctx, w, h)
  newTexture(scene, key, c)
}
function makeHazardTextures(scene) {
  const stroke = (ctx, w = 1.4) => { ctx.strokeStyle = OUTLINE; ctx.lineWidth = w; ctx.stroke() }

  // rotator: gear hub (40), candy-stripe arm segment (32x20), spiked tip (40), post segment (16)
  draw(scene, TEX.hub, 40, 40, (ctx) => {
    ctx.fillStyle = '#f5c542'
    for (let i = 0; i < 8; i++) { ctx.save(); ctx.translate(20, 20); ctx.rotate((i * Math.PI) / 4); ctx.fillRect(-3, -19, 6, 8); ctx.restore() }
    ctx.beginPath(); ctx.arc(20, 20, 15, 0, 7); ctx.fill(); stroke(ctx)
    ctx.fillStyle = '#b8862a'; ctx.beginPath(); ctx.arc(20, 20, 7, 0, 7); ctx.fill(); stroke(ctx, 1)
  })
  draw(scene, TEX.arm, 32, 20, (ctx) => {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(1, 3, 30, 14)
    ctx.fillStyle = '#d93a4a'
    for (let x = -8; x < 32; x += 12) { ctx.beginPath(); ctx.moveTo(x, 17); ctx.lineTo(x + 6, 17); ctx.lineTo(x + 14, 3); ctx.lineTo(x + 8, 3); ctx.fill() }
    ctx.save(); ctx.beginPath(); ctx.rect(1, 3, 30, 14); ctx.clip(); ctx.restore()
    ctx.beginPath(); ctx.rect(1, 3, 30, 14); stroke(ctx)
  })
  draw(scene, TEX.tip, 40, 40, (ctx) => {
    ctx.fillStyle = '#d93a4a'
    for (let i = 0; i < 4; i++) { ctx.save(); ctx.translate(20, 20); ctx.rotate((i * Math.PI) / 2 + Math.PI / 4); ctx.beginPath(); ctx.moveTo(-5, -12); ctx.lineTo(0, -19); ctx.lineTo(5, -12); ctx.closePath(); ctx.fill(); stroke(ctx, 1.2); ctx.restore() }
    ctx.beginPath(); ctx.arc(20, 20, 13, 0, 7); ctx.fill(); stroke(ctx)
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4
    ctx.beginPath(); ctx.arc(20, 20, 7, 0.4, 4.4); ctx.stroke()
    ctx.fillStyle = '#f5c542'; ctx.beginPath(); ctx.arc(20, 20, 2.6, 0, 7); ctx.fill()
  })
  draw(scene, TEX.post, 16, 16, (ctx) => { ctx.fillStyle = '#7d8ba6'; ctx.fillRect(4, 0, 8, 16); ctx.beginPath(); ctx.rect(4, -1, 8, 18); stroke(ctx, 1.2) })

  // pusher: 48x48 housing, 16 gp shaft segment, 24x48 head (idle / tell), lamp
  draw(scene, TEX.pbase, 48, 48, (ctx) => {
    ctx.fillStyle = '#5b6e91'; ctx.beginPath(); ctx.roundRect(1, 1, 46, 46, 6); ctx.fill(); stroke(ctx)
    ctx.fillStyle = '#7b8fb5'; ctx.fillRect(5, 5, 38, 6)
    ctx.fillStyle = '#3d4b69'; for (const [x, y] of [[8, 38], [40, 38], [8, 14], [40, 14]]) { ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill() }
    ctx.fillStyle = '#2f3b55'; ctx.fillRect(34, 18, 12, 12) // the slot the shaft comes out of (right side; flipped for left-facing pushers)
  })
  draw(scene, TEX.pshaft, 16, 16, (ctx) => { ctx.fillStyle = '#b9c4d8'; ctx.fillRect(0, 2, 16, 12); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.2; ctx.strokeRect(0, 2, 16, 12); ctx.fillStyle = '#8795b0'; ctx.fillRect(0, 10, 16, 4) })
  for (const [key, col] of [[TEX.phead, '#2ec4b6'], [TEX.pheadTell, '#ff8a2b']]) {
    draw(scene, key, 24, 48, (ctx) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(1, 1, 22, 46, 5); ctx.fill(); stroke(ctx)
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(5, 5, 4, 38)
      ctx.fillStyle = OUTLINE; for (let y = 8; y < 44; y += 10) ctx.fillRect(14, y, 6, 3)
    })
  }
  draw(scene, TEX.lamp, 10, 10, (ctx) => { ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(5, 5, 4, 0, 7); ctx.fill(); stroke(ctx, 1) })

  // snowman thrower (the walking snowman with a red scarf + hat so it reads as a different enemy), throwing arm, alert bubble, snowball
  {
    const K = RES, w = ENEMY_CELL.w, h = ENEMY_CELL.h
    const c = makeCanvas(w * K, h * K), ctx = c.getContext('2d')
    const src = scene.textures.exists(TEX.enemy) ? scene.textures.get(TEX.enemy).getSourceImage() : null
    if (src) ctx.drawImage(src, 0, 0)
    ctx.scale(K, K)
    ctx.fillStyle = '#d93a4a'; ctx.fillRect(w / 2 - 12, h * 0.46, 24, 5) // scarf
    ctx.fillRect(w / 2 - 12 + 18, h * 0.46, 5, 14)
    ctx.fillRect(w / 2 - 8, h * 0.02, 16, 5) // hat band
    newTexture(scene, TEX.thrower, c)
  }
  draw(scene, TEX.throwArm, 20, 6, (ctx) => { ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = 3.2; ctx.beginPath(); ctx.moveTo(1, 3); ctx.lineTo(18, 3); ctx.stroke(); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(12, 3); ctx.lineTo(18, 0.5); ctx.stroke() })
  draw(scene, TEX.alert, 16, 24, (ctx) => {
    ctx.fillStyle = '#e53935'; ctx.beginPath(); ctx.arc(8, 9, 8, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(5, 15); ctx.lineTo(8, 23); ctx.lineTo(11, 15); ctx.fill(); stroke(ctx, 1.2)
    ctx.fillStyle = '#fff'; ctx.fillRect(7, 3, 2.4, 7); ctx.fillRect(7, 11.5, 2.4, 2.4)
  })
  draw(scene, TEX.ball, 16, 16, (ctx) => {
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(8, 8, 7, 0, 7); ctx.fill(); stroke(ctx, 1.4)
    ctx.fillStyle = '#c9d8ee'; ctx.beginPath(); ctx.arc(10, 10.5, 3.6, 0, 7); ctx.fill()
  })

  // ice cave: 32x32 solid tile, tiling cave backdrop, icicle, lantern (off / lit), warm glow
  draw(scene, TEX.ice, 32, 32, (ctx) => {
    ctx.fillStyle = '#35587f'; ctx.fillRect(0, 0, 32, 32)
    ctx.fillStyle = '#2b4a6e'; ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(14, 8); ctx.lineTo(32, 18); ctx.lineTo(32, 32); ctx.lineTo(0, 32); ctx.fill()
    ctx.fillStyle = '#4d78a6'; ctx.beginPath(); ctx.moveTo(6, 4); ctx.lineTo(18, 2); ctx.lineTo(12, 12); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(0, 0, 32, 3)
    ctx.strokeStyle = 'rgba(10,20,40,0.55)'; ctx.lineWidth = 1; ctx.strokeRect(0.5, 0.5, 31, 31)
  })
  draw(scene, TEX.cavebg, 256, 256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256)
    g.addColorStop(0, '#0a1530'); g.addColorStop(1, '#13264a')
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256)
    let seed = 99
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    ctx.fillStyle = 'rgba(40,70,120,0.35)'
    for (let i = 0; i < 4; i++) { const x = 20 + rnd() * 200, w = 14 + rnd() * 22; ctx.fillRect(x, 0, w, 256) } // faint rock pillars
    for (let i = 0; i < 9; i++) {
      const x = 12 + rnd() * 232, y = 12 + rnd() * 232, s = 4 + rnd() * 8
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(80,220,200,0.55)' : 'rgba(170,120,255,0.5)'
      ctx.beginPath(); ctx.moveTo(x, y - s * 1.6); ctx.lineTo(x + s * 0.6, y); ctx.lineTo(x, y + s * 0.8); ctx.lineTo(x - s * 0.6, y); ctx.fill()
    }
  })
  draw(scene, TEX.icicle, 24, 40, (ctx) => {
    ctx.fillStyle = '#bfe6ff'; ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(23, 0); ctx.lineTo(12, 39); ctx.closePath(); ctx.fill(); stroke(ctx, 1.2)
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.moveTo(5, 2); ctx.lineTo(9, 2); ctx.lineTo(11, 22); ctx.fill()
  })
  for (const [key, glass] of [[TEX.lantern, '#7d8aa3'], [TEX.lanternLit, '#ffd54f']]) {
    draw(scene, key, 24, 48, (ctx) => {
      ctx.fillStyle = '#6b4a2a'; ctx.fillRect(10, 16, 4, 32); ctx.strokeStyle = OUTLINE; ctx.lineWidth = 1.2; ctx.strokeRect(10, 16, 4, 32)
      ctx.fillStyle = '#4a4260'; ctx.fillRect(5, 12, 14, 3); ctx.fillRect(5, 31, 14, 3)
      ctx.fillStyle = glass; ctx.beginPath(); ctx.roundRect(6, 15, 12, 17, 3); ctx.fill(); stroke(ctx, 1.2)
      if (key === TEX.lanternLit) { ctx.fillStyle = '#fff6c9'; ctx.beginPath(); ctx.arc(12, 24, 3.2, 0, 7); ctx.fill() }
    })
  }
  draw(scene, TEX.glow, 96, 96, (ctx) => {
    const g = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
    g.addColorStop(0, 'rgba(255,214,120,0.75)'); g.addColorStop(1, 'rgba(255,214,120,0)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 96)
  })
}
