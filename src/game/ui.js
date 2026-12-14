import Phaser from 'phaser'
import { RES } from './res.js'

export const W = 960
export const H = 540
export const FONT = 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

export function text(scene, x, y, str, size = 22, color = '#ffffff', extra = {}) {
  return scene.add.text(x, y, str, {
    fontFamily: FONT, fontSize: size + 'px', color, align: 'center', resolution: RES,
    stroke: '#0a1628', strokeThickness: Math.max(2, Math.round(size / 8)), ...extra
  }).setOrigin(0.5)
}

export function heading(scene, x, y, str, size = 56, color = '#ffd54f') {
  const t = text(scene, x, y, str, size, color, { fontStyle: 'bold', strokeThickness: Math.round(size / 7) })
  t.setShadow(0, 4, '#000000', 8, true, true)
  return t
}

// Full-screen dim + centred panel used by every overlay scene.
export function panel(scene, w = 560, h = 380, alpha = 0.6) {
  scene.add.rectangle(W / 2, H / 2, W, H, 0x000814, alpha).setInteractive() // also swallows clicks
  const p = scene.add.rectangle(W / 2, H / 2, w, h, 0x10233f, 0.96).setStrokeStyle(3, 0x6c8ebf)
  return p
}

/**
 * Vertical keyboard + pointer menu.
 * items: [{ label: string | () => string, onSelect(), onLeft?(), onRight? () }]
 * Returns { setSelected, refresh, destroy }.
 */
export function createMenu(scene, items, { x = W / 2, y = 260, w = 340, h = 46, gap = 12, audio } = {}) {
  let selected = 0
  const rows = items.map((it, i) => {
    const cy = y + i * (h + gap)
    const bg = scene.add.rectangle(x, cy, w, h, 0x1b2a41, 0.94).setStrokeStyle(2, 0x6c8ebf)
    const label = text(scene, x, cy, '', 22)
    bg.setInteractive({ useHandCursor: true })
    bg.on('pointerover', () => { selected = i; paint() })
    bg.on('pointerdown', pointer => {
      selected = i; paint()
      if (it.onLeft && pointer.x < x - w / 4) it.onLeft()
      else if (it.onRight && pointer.x > x + w / 4) it.onRight()
      else it.onSelect && it.onSelect()
      refresh()
    })
    return { bg, label, it }
  })

  function refresh() {
    rows.forEach(r => r.label.setText(typeof r.it.label === 'function' ? r.it.label() : r.it.label))
  }
  function paint() {
    rows.forEach((r, i) => {
      const on = i === selected
      r.bg.setFillStyle(on ? 0xc41e3a : 0x1b2a41, on ? 1 : 0.94)
      r.bg.setStrokeStyle(2, on ? 0xffd54f : 0x6c8ebf)
    })
  }
  function move(d) {
    selected = (selected + d + rows.length) % rows.length
    paint()
    if (audio) audio.sfx('click')
  }

  const onKey = ev => {
    const c = ev.code
    if (c === 'ArrowDown' || c === 'KeyS') move(1)
    else if (c === 'ArrowUp' || c === 'KeyW') move(-1)
    else if (c === 'ArrowLeft' || c === 'KeyA') { const it = items[selected]; if (it.onLeft) { it.onLeft(); refresh() } }
    else if (c === 'ArrowRight' || c === 'KeyD') { const it = items[selected]; if (it.onRight) { it.onRight(); refresh() } }
    else if (c === 'Enter' || c === 'Space') { const it = items[selected]; it.onSelect && it.onSelect(); refresh() }
  }
  scene.input.keyboard.on('keydown', onKey)
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.input.keyboard && scene.input.keyboard.off('keydown', onKey))

  refresh(); paint()
  return { setSelected(i) { selected = i; paint() }, refresh }
}

// Offsets between logical coordinates and the zoomed camera (see res.js).
export const zoomOffsetX = () => ((RES - 1) * W) / 2
export const zoomOffsetY = () => ((RES - 1) * H) / 2

// Zoom a camera by RES and scroll it so logical (0,0) is the top-left of the screen.
export function setupCamera(scene, cam = scene.cameras.main) {
  cam.setZoom(RES)
  cam.setScroll(-zoomOffsetX(), -zoomOffsetY())
  return cam
}

// Snow that falls forever; uses one pooled particle emitter (no per-frame allocation).
export function snow(scene, depth = 5, { max = 120, speed = 1, size = 1, alpha = 1, frequency = 90 } = {}) {
  return scene.add.particles(0, 0, 'spr_flake', {
    x: { min: -20, max: W + 20 }, y: -10,
    lifespan: 7000 / speed, speedY: { min: 35 * speed, max: 80 * speed }, speedX: { min: -18, max: 18 },
    scale: { min: (0.6 * size) / RES, max: (1.6 * size) / RES }, alpha: { min: 0.4 * alpha, max: 0.9 * alpha },
    frequency, quantity: 1, maxAliveParticles: max
  }).setDepth(depth)
}

// Cover-fits an image to the 960x540 view (never stretches: uniform scale + crop-by-overscan).
export function coverImage(scene, key, parallax = 1) {
  const img = scene.add.image(W / 2, H / 2, key)
  const s = Math.max(W / img.width, H / img.height)
  img.setScale(s).setScrollFactor(parallax)
  return img
}
