import Phaser from 'phaser'
import { generateLevel } from '../levels.js'
import { MAX_LEVEL, clampLevel } from '../config.js'
import { DEBUG } from '../debug.js'
import HazardSystem from '../hazardSystem.js'
import { queueV3, applyV3Art, groupsFor, slabChunks, slabBake, ledgeTexture, hasGroup } from '../v3art.js'
import {
  RUN_SPEED, JUMP_V, COYOTE_MS, JUMP_BUFFER_MS, PLAYER_BODY_W, PLAYER_BODY_H
} from '../physics.js'
import {
  TEX, PLAYER_BODY_OFFSET, ENEMY_CELL, ENEMY_BODY, BACKGROUND_FILES, queueBackground, ensureBackground
} from '../assets.js'
import { unlockLevel, updateSave, loadSave } from '../storage.js'
import { W, H, FONT, snow, setupCamera } from '../ui.js'
import { RES } from '../res.js'
import { buildParallax, setParallaxReduced } from '../parallax.js'
import { TEXM, groundChunks, platformTexture } from '../art.js'
import { THEME4, queueBg4, bakeBg4, buildBg4, layerKey } from '../bg.js'
import Feel from '../fx.js'
import { isReducedMotion } from '../settings.js'
import { readPad } from '../input.js'

const MAX_DT = 50 // ms: clamp so a stalled tab / slow frame can't skip timers or teleport the player
const INVULN_MS = 1500
const KNOCKBACK_MS = 260
const START_LIVES = 3
const JUMP_CODES = new Set(['ArrowUp', 'KeyW', 'Space'])

export default class GameScene extends Phaser.Scene {
  constructor() { super('Game') }

  init(data) {
    this.levelNum = clampLevel((data && data.level) || 1)
    this.startScore = (data && data.score) || 0
    // dev-only prototype levels (/?debug&test=N): never part of the 25-level campaign, never saved
    const test = DEBUG && data && data.test && this.game.testLevels ? this.game.testLevels.getTestLevel(data.test) : null
    this.testId = test ? test.id : 0
    this.level = test || generateLevel(this.levelNum)
    if (this.level.killY === undefined) this.level.killY = this.level.worldHeight + 40 // kill plane: below it you fall out of the level
    this.tall = this.level.worldHeight > 700
  }

  preload() {
    // the 4 parallax layers of the themes this level needs (the rest are fetched when first used)
    this.load.on('loaderror', f => this.game.failedAssets && this.game.failedAssets.add(f.key))
    this.bgThemes().forEach(t => queueBg4(this, t))
    // designer art v3 (hazards, caves, one-way ledges): only the levels that use a group load it, once per page; missing files fall back to placeholders
    if (groupsFor(this.level).size || (this.level.caves || []).length) {
      this.load.on('loaderror', f => this.game.failedAssets && this.game.failedAssets.add(f.key))
      queueV3(this.load, this.level)
    }
  }

  // parallax themes: vertical + cave levels use nightvt (caves add the trans_night_cave backdrop), classic levels night / village / aurora
  bgThemes() {
    const L = this.level, t = this.tall ? 'nightvt' : THEME4[L.bgTheme]
    return [t, ...((L.caves || []).length ? ['trans_night_cave'] : [])].filter(Boolean)
  }

  create() {
    this.audio = this.game.audio
    this.ma = this.game.mainArt || {}
    const L = this.level
    if (groupsFor(L).size || (L.caves || []).length) applyV3Art(this, L)
    // Two cameras: main (world, zoomed by RES) and a fixed HUD camera. Objects made inside
    // hudMode() render only on the HUD camera, everything else only on the main camera.
    setupCamera(this)
    this.uiCam = setupCamera(this, this.cameras.add(0, 0, W * RES, H * RES))
    this.hudBuilding = false
    this.onAdded = obj => { if (this.hudBuilding) this.cameras.main.ignore(obj); else this.uiCam.ignore(obj) }
    this.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, this.onAdded)
    this.state = 'playing' // playing | complete | over
    this.gameTime = 0
    this.invulnUntil = 0
    this.airIncident = false
    this.incidentAt = 0
    this.knockUntil = 0
    this.coyote = 0
    this.jumpBuffer = 0
    this.score = this.startScore
    this.lives = START_LIVES
    this.collected = 0
    this.stomps = 0
    this.wasGround = true
    this.padA = false
    this.padStart = false
    this.lastVy = 0
    this.respawn = { x: L.startX, y: L.startY }
    this.hasJumped = false
    this.reduced = isReducedMotion()
    this.touch = { left: false, right: false, jump: false }

    this.buildBackground(L)
    this.buildWorld(L)
    this.buildPlayer(L)
    this.buildHazards(L)
    this.buildHud(L)
    this.buildInput()

    // camera + world
    this.physics.world.setBounds(0, 0, L.worldWidth, L.worldHeight + 400)
    this.physics.world.setBoundsCollision(true, true, true, false)
    this.cameras.main.setBounds(0, 0, L.worldWidth, L.worldHeight)
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12)
    this.cameras.main.setDeadzone(60, 70)
    if (!this.reduced) this.cameras.main.fadeIn(300)
    this.events.on(Phaser.Scenes.Events.POST_UPDATE, this.afterPhysics, this)
    this.buildHints()

    // effects (single pooled emitter, reused for every burst)
    this.sparks = this.add.particles(0, 0, TEX.spark, {
      lifespan: 520, speed: { min: 70, max: 220 }, scale: { start: 1 / RES, end: 0 }, gravityY: 380,
      tint: [0xffd54f, 0xff5252, 0x69f0ae, 0x40c4ff], emitting: false
    }).setDepth(50)

    // two capped snow layers (far: small + slow, near: big + fast), drawn on the HUD camera
    this.hudMode(() => {
      this.flakes = [
        snow(this, 4, { max: 70, speed: 0.8, size: 0.7, alpha: 0.7, frequency: 110 }),
        snow(this, 6, { max: 22, speed: 1.6, size: 1.8, alpha: 0.9, frequency: 380 })
      ]
    })

    // lifecycle: listen to the game for focus loss, and ALWAYS unhook in shutdown
    this.onBlur = () => this.pauseGame()
    this.game.events.on(Phaser.Core.Events.BLUR, this.onBlur)
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.teardown, this)
    this.events.on(Phaser.Scenes.Events.RESUME, this.onResume, this)

    this.applyMotion()
    this.motionQuery = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    this.onMotionChange = () => this.applyMotion()
    if (this.motionQuery && this.motionQuery.addEventListener) this.motionQuery.addEventListener('change', this.onMotionChange)

    this.audio.startMusic()
    this.showBanner(this.testId ? 'Test ' + this.testId : 'Level ' + this.levelNum)
    this.updateHud()
  }

  // ---- construction ---------------------------------------------------------------------
  buildBackground(L) {
    const themes = this.bgThemes()
    const ok = themes.map(t => bakeBg4(this, t))
    if (ok[0] && themes[0]) { this.parallax = buildBg4(this, themes[0], L.worldWidth, L.worldHeight, this.tall); return }
    const key = ensureBackground(this, L.bgTheme, this.game.failedAssets) // fallback: generated sky + treeline
    const start = L.platforms.find(p => Math.abs(p.x - L.startX) <= p.width / 2) || L.platforms[0]
    this.parallax = buildParallax(this, L.bgTheme, key, L.worldWidth, this.tall ? { surfaceY: start.y - start.height / 2 } : null)
  }

  buildWorld(L) {
    this.platforms = this.physics.add.staticGroup()
    this.colliders = []
    L.platforms.forEach(p => {
      if (p.isGround) {
        const gc = this.ma.tiles ? groundChunks(this, p) : null
        let g
        if (gc) {
          gc.forEach(c => this.add.image(c.x, c.y, c.key).setOrigin(0, 0).setScale(1 / RES).setDepth(1))
          g = this.add.rectangle(p.x, p.y, p.width, p.height).setVisible(false)
        } else g = this.add.tileSprite(p.x, p.y, p.width, p.height, TEX.ground).setTileScale(1 / RES).setDepth(1)
        this.physics.add.existing(g, true)
        this.ground = g
        this.colliders.push(g)
      } else if (p.kind === 'ice') {
        // designer cave tiles (32 gp autotile, baked into one texture per slab) or the generated placeholder tile
        let g
        if (hasGroup(this, 'cave')) {
          slabChunks(this, p, L.worldWidth, L.worldHeight).forEach(c => this.add.image(c.x, c.y, c.key).setOrigin(0, 0).setScale(1 / slabBake()).setDepth(1))
          g = this.add.rectangle(p.x, p.y, p.width, p.height).setVisible(false) // one static body per slab, the chunks are only pictures
        } else g = this.add.tileSprite(p.x, p.y, p.width, p.height, TEX.ice).setTileScale(1 / RES).setDepth(1)
        this.physics.add.existing(g, true)
        this.colliders.push(g)
      } else {
        const oneWay = p.kind === 'oneway_cave' || p.kind === 'oneway_snow'
        const grp = p.kind === 'oneway_snow' ? 'snow' : 'cave'
        const lt = (p.kind === 'ledge' || oneWay) && hasGroup(this, grp) ? ledgeTexture(this, p.width, p.kind) : null
        const pt = !oneWay && !p.kind && this.ma.tiles && p.height === 22 ? platformTexture(this, p.width) : null // designer platform: caps + 16 gp slices
        const s = this.platforms.create(p.x, p.y, pt ? pt.key : lt || TEX.platform).setDepth(1)
        if (pt) { // the body keeps the real generator width and sits exactly on the generator's box (setSize's centring floors odd widths: 0.5 px, enough to break worst-case edge takeoffs)
          s.setScale(1 / RES).refreshBody(); s.body.setSize(p.width, p.height, false); s.body.position.set(p.x - p.width / 2, p.y - p.height / 2); s.body.updateCenter()
        }
        else s.setDisplaySize(p.width, p.height).refreshBody()
        if (p.kind === 'ledge' && !lt) s.setTint(0xa8d8ff) // icy ledge (placeholder)
        if (oneWay) {
          // jump-through shelf: only the top collides (image top = collision line, 13 gp tall)
          s.body.checkCollision.down = false; s.body.checkCollision.left = false; s.body.checkCollision.right = false
          if (!lt) s.setTint(p.kind === 'oneway_cave' ? 0xcfeeff : 0xd8c08a)
        }
      }
    })

    // presents: static bodies (they never move, no gravity => they can't fall through or float)
    this.presents = this.physics.add.staticGroup()
    L.presents.forEach(p => {
      const s = this.presents.create(p.x, p.y + 17, TEX.present).setOrigin(0.5, 1).setScale(1 / RES).setDepth(2) // bottom of the cell on the platform top
      s.refreshBody()
      s.pf = Math.floor(p.x / 7) % 6
      if (!this.reduced && !this.ma.present) this.tweens.add({ targets: s, angle: { from: -6, to: 6 }, duration: 700 + (p.x % 5) * 60, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
    })
    this.totalPresents = L.presents.length

    // snowmen patrol their platform (min/max already keep the whole body on the platform)
    this.enemies = this.physics.add.group({ allowGravity: true, collideWorldBounds: true })
    L.enemies.forEach(e => {
      const s = this.enemies.create(e.x, e.y - 5, TEX.enemy).setScale(1 / RES).setDepth(3) // 56 gp cell: feet stay where the 46 gp cell had them
      s.body.setSize(ENEMY_BODY.w * RES, ENEMY_BODY.h * RES).setOffset(((ENEMY_CELL.w - ENEMY_BODY.w) / 2) * RES, (ENEMY_CELL.h - ENEMY_BODY.h) * RES)
      s.body.setMaxVelocity(200, 600)
      s.patrol = { min: e.minX, max: e.maxX, speed: e.speed, dir: e.direction }
    })
  }

  buildPlayer(L) {
    this.player = this.physics.add.sprite(L.startX, L.startY, TEX.idle).setScale(1 / RES).setDepth(5)
    this.player.setCollideWorldBounds(true)
    // fixed collision box (the visible skin, see fx.js, never changes it)
    this.player.body.setSize(PLAYER_BODY_W * RES, PLAYER_BODY_H * RES, false)
    this.player.body.setOffset(PLAYER_BODY_OFFSET.x * RES, PLAYER_BODY_OFFSET.y * RES)
    this.feel = new Feel(this, this.player)
    this.physics.add.collider(this.player, this.platforms)
    this.physics.add.collider(this.enemies, this.platforms)
    this.colliders.forEach(g => {
      this.physics.add.collider(this.player, g)
      this.physics.add.collider(this.enemies, g)
    })
    this.physics.add.overlap(this.player, this.presents, this.collectPresent, undefined, this)
    this.physics.add.overlap(this.player, this.enemies, this.hitEnemy, undefined, this)
  }

  // v6 hazards: rotators, pushers, throwers, checkpoint lanterns, cave decor (most levels have none: this is then a no-op)
  buildHazards(L) {
    this.hazards = new HazardSystem(this, L, this.player)
    this.hazards.solids.forEach(r => {
      this.physics.add.collider(this.player, r)
      this.physics.add.collider(this.enemies, r)
      this.colliders.push(r)
    })
  }

  setRespawn(x, y) { this.respawn = { x, y } }

  // throw the player (rotator arm, snowball, pusher): replaces the velocity and locks the controls for ms
  knockPlayer(vx, vy, ms) {
    this.player.setVelocity(vx, vy)
    this.knockUntil = this.gameTime + ms
  }

  setPose(tex) { this.feel.setPose(tex) }

  afterPhysics() { if (this.feel) this.feel.sync() }

  hudMode(fn) {
    this.hudBuilding = true
    try { fn() } finally { this.hudBuilding = false }
  }

  buildHud() {
    // popups live in the world, the rest of the HUD is built in hudMode (HUD camera only)
    this.popups = []
    for (let i = 0; i < 6; i++) {
      this.popups.push(this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#fff59d', stroke: '#0a1628', strokeThickness: 4, resolution: RES })
        .setOrigin(0.5).setDepth(60).setVisible(false))
    }
    this.hudMode(() => this.buildHudObjects())
  }

  buildHudObjects() {
    const d = 900
    const hud = rect => rect.setDepth(d)
    hud(this.add.rectangle(12, 12, 230, 84, 0x000814, 0.6).setOrigin(0).setStrokeStyle(2, 0x6c8ebf))
    const style = { fontFamily: FONT, fontSize: '17px', color: '#ffffff', stroke: '#0a1628', strokeThickness: 3, resolution: RES }
    this.hudLevel = hud(this.add.text(24, 20, '', style))
    this.hudPresents = hud(this.add.text(24, 42, '', style))
    this.hudScore = hud(this.add.text(24, 64, '', style))
    this.hudLives = hud(this.add.text(W - 150, 20, '', { ...style, fontSize: '24px', color: '#ff5a6e' })).setOrigin(1, 0)
    // pause button (also the touch pause)
    const pb = hud(this.add.rectangle(W - 30, 34, 44, 44, 0x000814, 0.6).setStrokeStyle(2, 0x6c8ebf)).setInteractive({ useHandCursor: true })
    const pt = hud(this.add.text(W - 30, 34, 'II', { fontFamily: FONT, fontSize: '20px', color: '#fff', fontStyle: 'bold', resolution: RES }).setOrigin(0.5))
    if (this.ma.ui) { // designer art: round pause button (pressed state while held), heart icons, present + star icons
      pb.setFillStyle(0, 0).setStrokeStyle(); pt.setVisible(false)
      const pi = hud(this.add.image(W - 30, 34, TEXM.pause).setScale(1 / RES))
      pb.on('pointerdown', () => pi.setTexture(TEXM.pauseDown)); pb.on('pointerup', () => pi.setTexture(TEXM.pause)); pb.on('pointerout', () => pi.setTexture(TEXM.pause))
      this.hudLives.setVisible(false)
      this.hudHearts = [0, 1, 2].map(i => hud(this.add.image(W - 190 + i * 34, 34, TEXM.heart).setScale(1 / RES)))
      hud(this.add.image(222, 52, TEXM.presentIcon).setScale(1 / RES)); hud(this.add.image(222, 74, TEXM.star).setScale(1 / RES))
    }
    pb.on('pointerdown', () => this.pauseGame())
    this.hitFlash = this.add.rectangle(W / 2, H / 2, W, H, 0xff2a2a, 1).setAlpha(0).setDepth(d - 1)
    this.banner = this.add.text(W / 2, 150, '', { fontFamily: FONT, fontSize: '54px', fontStyle: 'bold', color: '#ffd54f', stroke: '#0a1628', strokeThickness: 8, resolution: RES })
      .setOrigin(0.5).setDepth(d).setAlpha(0)
  }

  buildInput() {
    const kb = this.input.keyboard
    this.cursors = kb.createCursorKeys()
    this.keys = kb.addKeys({ w: 'W', a: 'A', d: 'D', space: 'SPACE' })
    kb.on('keydown-ESC', () => this.pauseGame())
    kb.on('keydown-P', () => this.pauseGame())
    kb.on('keydown-M', () => this.audio.toggleMute())
    // Jump is event driven (not Key.JustDown) so even a very short tap between two frames registers.
    this.jumpQueued = false
    kb.on('keydown', ev => { if (!ev.repeat && JUMP_CODES.has(ev.code)) this.jumpQueued = true })

    if (this.sys.game.device.input.touch) {
      this.input.addPointer(2)
      this.hudMode(() => this.buildTouchButtons())
    }
  }

  buildTouchButtons() {
    {
      const mk = (x, y, r, label, onDown, onUp) => {
        const c = this.add.circle(x, y, r, 0xffffff, 0.16).setStrokeStyle(3, 0xffffff, 0.5).setDepth(950).setInteractive()
        this.add.text(x, y, label, { fontFamily: FONT, fontSize: Math.round(r * 0.8) + 'px', color: '#fff', fontStyle: 'bold', resolution: RES })
          .setOrigin(0.5).setDepth(951).setAlpha(0.8)
        c.on('pointerdown', onDown)
        c.on('pointerover', p => p.isDown && onDown())
        c.on('pointerup', onUp)
        c.on('pointerout', onUp)
        return c
      }
      mk(80, H - 70, 50, '<', () => { this.touch.left = true }, () => { this.touch.left = false })
      mk(210, H - 70, 50, '>', () => { this.touch.right = true }, () => { this.touch.right = false })
      mk(W - 90, H - 76, 60, '^', () => { this.touch.jump = true; this.touchJumpEdge = true }, () => { this.touch.jump = false })
    }
  }

  // ---- level 1 tutorial hints --------------------------------------------------------------
  buildHints() {
    this.hints = []
    if (this.levelNum !== 1 || this.testId) return
    const touch = this.sys.game.device.input.touch
    const L = this.level
    const first = L.platforms[1]
    const firstPresent = L.presents[0]
    const mk = (x, y, str, done, when = () => true) => {
      const t = this.add.text(x, y, str, {
        fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#ffffff', stroke: '#0a1628', strokeThickness: 5,
        align: 'center', resolution: RES
      }).setOrigin(0.5).setDepth(40).setAlpha(when() ? 1 : 0)
      this.hints.push({ t, done, when, shown: when(), gone: false })
    }
    mk(L.startX + 130, L.startY - 70, touch ? 'Hold < > to run' : 'Arrow keys or A / D to run', () => Math.abs(this.player.x - L.startX) > 70)
    mk(first.x - first.width / 2 - 60, first.y - 120, touch ? 'Tap ^ to jump' : 'Press Up / W / Space to jump', () => this.hasJumped)
    mk(firstPresent.x + 40, firstPresent.y - 56, 'Collect every present!', () => this.collected > 0, () => this.hasJumped)
  }

  updateHints() {
    for (const h of this.hints) {
      if (!h.shown && !h.gone && h.when()) {
        h.shown = true
        this.tweens.add({ targets: h.t, alpha: 1, duration: this.reduced ? 1 : 300 })
      }
      if (!h.gone && h.done()) {
        h.gone = true
        this.tweens.add({ targets: h.t, alpha: 0, duration: this.reduced ? 1 : 400 })
      }
    }
  }

  // ---- HUD helpers ----------------------------------------------------------------------
  updateHud() {
    this.hudLevel.setText(this.testId ? 'Test ' + this.testId + ': ' + this.level.name : 'Level ' + this.levelNum + ' / ' + MAX_LEVEL)
    this.hudPresents.setText('Presents ' + this.collected + ' / ' + this.totalPresents)
    this.hudScore.setText('Score ' + this.score)
    this.hudLives.setText('\u2665'.repeat(Math.max(0, this.lives)))
    if (this.hudHearts) this.hudHearts.forEach((h, i) => h.setTexture(i < this.lives ? TEXM.heart : TEXM.heartEmpty))
  }

  showBanner(str) {
    this.banner.setText(str).setAlpha(1)
    this.tweens.add({ targets: this.banner, alpha: 0, delay: 900, duration: 600 })
  }

  popup(x, y, str) {
    const t = this.popups.find(p => !p.visible)
    if (!t) return
    t.setText(str).setPosition(x, y).setAlpha(1).setVisible(true)
    this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 700, onComplete: () => t.setVisible(false) })
  }

  // ---- gameplay events ------------------------------------------------------------------
  collectPresent(player, present) {
    if (!present.active || this.state !== 'playing') return
    present.disableBody(true, true)
    this.collected++
    const pts = 150 + this.levelNum * 15
    this.score += pts
    this.audio.sfx('collect')
    this.sparks.explode(18, present.x, present.y)
    if (this.ma.present && !this.reduced) this.presentBurst(present.x, present.y - 20)
    this.popup(present.x, present.y - 20, '+' + pts)
    this.updateHud()
    if (this.collected >= this.totalPresents) this.finishLevel()
  }

  // the designer's 6-frame collect burst (96 gp, 16 fps), centred on the present
  presentBurst(x, y) {
    const im = this.add.image(x, y, TEXM.burst[0]).setScale(1 / RES).setDepth(50)
    let i = 0
    this.time.addEvent({ delay: 62, repeat: 5, callback: () => { i++; if (i > 5) im.destroy(); else im.setTexture(TEXM.burst[i]) } })
  }

  // pose from the designer's animation set: hurt during the knockback, rise / apex / fall in the air, 8-frame run (speed follows |vx|), 4-frame idle
  animatePlayer(onGround, body, dt) {
    let tex
    if (this.gameTime < this.knockUntil) tex = TEXM.hurt
    else if (!onGround) { const vy = body.velocity.y; tex = vy < -60 ? TEXM.rise : vy > 60 ? TEXM.fall : TEXM.apex }
    else if (body.velocity.x !== 0) {
      this.runPhase = (this.runPhase || 0) + (dt / 1000) * 14 * Math.max(0.6, Math.abs(body.velocity.x) / 200)
      tex = TEXM.run[Math.floor(this.runPhase) % 8]
    } else tex = this.reduced ? TEXM.idle[0] : TEXM.idle[Math.floor(this.gameTime / 200) % 4]
    this.setPose(tex)
  }

  hitEnemy(player, enemy) {
    if (this.state !== 'playing' || !enemy.active) return
    const pb = player.body, eb = enemy.body
    if (pb.velocity.y > 0 && pb.bottom - eb.top < 24) {
      this.feel.stomp(enemy)
      enemy.disableBody(true, true)
      player.setVelocityY(-330)
      this.feel.shake(70, 0.0035)
      this.stomps++
      this.score += 50
      this.audio.sfx('stomp')
      this.sparks.explode(16, enemy.x, enemy.y)
      this.feel.puff(enemy.x, enemy.body.bottom, 5)
      this.popup(enemy.x, enemy.y - 24, '+50')
      this.updateHud()
    } else {
      // touching a snowman without stomping it (patrol or thrower): 1 heart + knockback away from it
      this.damage('enemy', { knock: true, vx: player.x < enemy.x ? -240 : 240, vy: -240, ms: KNOCKBACK_MS })
    }
  }

  // ---- DAMAGE: the one place a heart is lost (damage table: docs/DESIGN_PLAN_v6.md section 2.7) -----------------------------------
  // source: 'rotator' | 'ball' | 'enemy' (patrol or thrower snowman, not stomped) | 'icicle' (runtime not built yet) | 'fall' (pit / kill plane)
  // Every source costs exactly 1 heart, then the same 1.5 s of invulnerability (INVULN_MS), hit flash, shake, blink and 0 hearts = Game Over.
  // Pushers are NOT a source: they only shove (a shove into a pit is then paid by the 'fall' source).
  // opts: knock + vx, vy, ms = knockback (replaces the velocity, locks the controls for ms); physical = the knock also applies while invulnerable
  // (an arm is solid even when it cannot hurt you). Returns true when a heart was lost.
  damage(source, { knock = false, vx = 0, vy = 0, ms = KNOCKBACK_MS, physical = false } = {}) {
    if (this.state !== 'playing') return false
    const fall = source === 'fall'
    // i-frames block every source except a fall: a pit always costs a heart (no free falls)
    if (!fall && this.gameTime < this.invulnUntil) {
      if (knock && physical) this.knockPlayer(vx, vy, ms)
      return false
    }
    // a fall that is the end of a hit's knockback (no landing in between) is the same incident: it respawns you but is not charged twice
    const sameIncident = fall && this.airIncident
    if (!sameIncident) {
      this.lives--
      this.audio.sfx('hit')
      this.feel.shake(180, 0.007)
      if (!this.reduced) { this.hitFlash.setAlpha(0.28); this.tweens.add({ targets: this.hitFlash, alpha: 0, duration: 260 }) }
      this.updateHud()
      if (this.lives <= 0) { this.gameOver(); return true }
    }
    this.invulnUntil = this.gameTime + INVULN_MS // fresh window: after a hit, and after the respawn that follows a fall
    const skin = this.feel.skin
    if (this.reduced) { skin.setAlpha(0.5); this.time.delayedCall(INVULN_MS, () => skin.setAlpha(1)) } // steady dim instead of blinking
    else this.tweens.add({ targets: skin, alpha: 0.25, duration: 90, yoyo: true, repeat: Math.floor(INVULN_MS / 180) - 1, onComplete: () => skin.setAlpha(1) })
    if (fall) {
      // back to the last checkpoint lantern (or the start); the camera jumps there instead of panning through the level
      this.player.body.reset(this.respawn.x, this.respawn.y)
      this.knockUntil = 0
      this.airIncident = false
      this.cameras.main.centerOn(this.respawn.x, this.respawn.y)
    } else {
      this.airIncident = true; this.incidentAt = this.gameTime
      if (knock) this.knockPlayer(vx, vy, ms)
    }
    return !sameIncident
  }

  gameOver() {
    this.state = 'over'
    this.player.setVelocity(0, 0)
    this.audio.sfx('lose')
    this.time.delayedCall(700, () => {
      this.scene.launch('GameOver', { level: this.levelNum, score: this.score, startScore: this.startScore, test: this.testId })
      this.scene.pause()
    })
  }

  finishLevel() {
    this.state = 'complete'
    this.player.setVelocityX(0)
    this.audio.sfx('win')
    const next = Math.min(MAX_LEVEL, this.levelNum + 1)
    if (!this.testId) { // prototype levels never touch the save
      unlockLevel(next)
      if (this.score > loadSave().bestScore) updateSave({ bestScore: this.score })
    }
    const stats = {
      level: this.levelNum, score: this.score, startScore: this.startScore, presents: this.totalPresents,
      stomps: this.stomps, lives: this.lives, timeMs: Math.round(this.gameTime), test: this.testId
    }
    this.time.delayedCall(800, () => {
      this.scene.launch(this.levelNum >= MAX_LEVEL && !this.testId ? 'Win' : 'LevelComplete', stats)
      this.scene.pause()
    })
  }

  pauseGame() {
    if (this.state !== 'playing' || this.scene.isPaused() || this.scene.isActive('Pause')) return
    this.scene.launch('Pause', { level: this.levelNum, startScore: this.startScore, test: this.testId })
    this.scene.pause()
  }

  // reduced motion applies live (OS change, or the toggle in Pause): parallax stops scrolling, snow stops and hides, hazard/fx flags follow
  applyMotion() {
    this.reduced = isReducedMotion()
    setParallaxReduced(this.parallax, this.reduced)
    for (const f of this.flakes || []) { if (this.reduced) { f.stop(); f.killAll(); f.setVisible(false) } else { f.setVisible(true); f.start() } }
    if (this.hazards) this.hazards.reduced = this.reduced
    if (this.feel) this.feel.reduced = this.reduced
  }

  onResume() {
    this.applyMotion()
    // drop any key state that changed while we were paused so nothing "sticks"
    this.input.keyboard.resetKeys()
    this.touch.left = this.touch.right = this.touch.jump = false
    this.touchJumpEdge = false
    this.jumpQueued = false
    this.padA = true; this.padStart = true // ignore buttons still held from the pause menu
  }

  // ---- per-frame ------------------------------------------------------------------------
  update(time, delta) {
    if (this.state === 'over') return
    const dt = Math.min(delta, MAX_DT)
    this.gameTime += dt
    if (this.state === 'complete') return

    const body = this.player.body
    const pad = readPad(this)
    if (pad) {
      if (pad.a && !this.padA) this.jumpQueued = true
      if (pad.start && !this.padStart) this.pauseGame()
      this.padA = pad.a; this.padStart = pad.start
    }
    const left = this.cursors.left.isDown || this.keys.a.isDown || this.touch.left || (pad && pad.x < 0)
    const right = this.cursors.right.isDown || this.keys.d.isDown || this.touch.right || (pad && pad.x > 0)
    const jumpPressed = this.jumpQueued || this.touchJumpEdge
    this.jumpQueued = false
    this.touchJumpEdge = false

    const onGround = body.blocked.down || body.touching.down
    if (onGround && body.velocity.y >= 0) this.coyote = COYOTE_MS
    else this.coyote = Math.max(0, this.coyote - dt)
    this.jumpBuffer = jumpPressed ? JUMP_BUFFER_MS : Math.max(0, this.jumpBuffer - dt)

    if (this.gameTime >= this.knockUntil) {
      if (left && !right) { this.player.setVelocityX(-RUN_SPEED); this.feel.facing = -1 }
      else if (right && !left) { this.player.setVelocityX(RUN_SPEED); this.feel.facing = 1 }
      else this.player.setVelocityX(0)
    }

    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.player.setVelocityY(-JUMP_V)
      this.jumpBuffer = 0
      this.coyote = 0
      this.audio.sfx('jump')
      this.feel.jump(body.center.x, body.bottom)
      this.hasJumped = true
    }

    // landing: squash + dust, scaled by how fast we came down
    if (onGround && !this.wasGround && this.lastVy > 160) this.feel.land(this.lastVy, body.center.x, body.bottom)
    this.wasGround = onGround
    if (onGround && this.gameTime > (this.incidentAt || 0) + 150) this.airIncident = false // landed: the next pit is a new incident
    if (!onGround) this.lastVy = body.velocity.y
    this.feel.lookahead(dt, body.velocity.x, body.velocity.y, this.tall)
    if (this.hazards) this.hazards.update()
    if (this.hints.length) this.updateHints()

    // pose (a two-frame gait while running)
    if (this.ma.player) this.animatePlayer(onGround, body, dt)
    else if (!onGround) this.setPose(TEX.jump)
    else if (body.velocity.x !== 0) this.setPose(Math.floor(this.gameTime / 110) % 2 ? TEX.run : TEX.idle)
    else this.setPose(TEX.idle)
    if (this.ma.present && !this.reduced) this.presents.children.iterate(s => { if (s && s.active) { const f = (Math.floor(this.gameTime / 125) + s.pf) % 6; if (f !== s.af) { s.af = f; s.setTexture(TEXM.pIdle[f], undefined, false, false) } } })

    // enemy patrol: reverse at the ends of the platform (limits are precomputed per platform)
    this.enemies.children.iterate(e => {
      if (!e || !e.active) return
      if (e.y > this.level.killY) { e.disableBody(true, true); return }
      const p = e.patrol
      if (!p) return // throwers stand still (HazardSystem drives them)
      if (e.x <= p.min) p.dir = 1
      else if (e.x >= p.max) p.dir = -1
      e.body.setVelocityX(p.speed * p.dir)
      if (this.ma.enemy) { e.setFlipX(p.dir < 0); e.setTexture(TEXM.walk[Math.floor(this.gameTime / 143) % 4], undefined, false, false) } // art faces right, 4 frames @ 7 fps
      else e.setFlipX(p.dir > 0)
    })

    if (this.player.y > this.level.killY) this.damage('fall')
  }

  // ---- teardown -------------------------------------------------------------------------
  teardown() {
    this.game.events.off(Phaser.Core.Events.BLUR, this.onBlur)
    this.events.off(Phaser.Scenes.Events.RESUME, this.onResume, this)
    if (this.motionQuery && this.motionQuery.removeEventListener) this.motionQuery.removeEventListener('change', this.onMotionChange)
    this.events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, this.onAdded)
    this.events.off(Phaser.Scenes.Events.POST_UPDATE, this.afterPhysics, this)
    if (this.hazards) this.hazards.destroy()
    this.hazards = null
    if (this.feel) this.feel.destroy()
    this.feel = null
    this.tweens.killAll()
    this.time.removeAllEvents()
    this.input.keyboard.removeAllListeners()
    this.parallax = null
    this.hints = null
    this.popups = null
  }
}
