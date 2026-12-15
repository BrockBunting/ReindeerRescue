// Runtime for the v6 hazards: rotators, pushers, snowball throwers (with a pooled snowball group), checkpoint lanterns and the
// ice-cave decor. All rules (geometry, timing, aiming) live in hazards.js as pure functions of time; this file only draws them and
// applies knock-backs. The hazard clock is scene.gameTime / 1000, so pausing freezes every hazard and the verifier's timing holds.
import Phaser from 'phaser'
import { TEX } from './assets.js'
import { RES } from './res.js'
import { GRAVITY, PLAYER_BODY_W } from './physics.js'
import { ENEMY_CELL, ENEMY_BODY } from './assets.js'
import {
  ROTATOR, PUSHER, THROWER, rotatorAngle, rotatorHit, rotatorKnock, rotatorLength, pusherState, pusherHeadBox, pusherSolidBox,
  boxesOverlap, aimThrow, MPLAT, mplatX
} from './hazards.js'
import { isReducedMotion } from './settings.js'
import { TEX3, cavebgKey } from './v3art.js'
import { transKey } from './bg.js'

const HW = PLAYER_BODY_W / 2
const near = (a, b, d) => Math.abs(a - b) < d

export default class HazardSystem {
  constructor(scene, level, player) {
    this.scene = scene
    this.level = level
    this.player = player
    this.reduced = isReducedMotion()
    this.art = !!scene.game.v3Art // designer art v3 loaded (else generated placeholders)
    this.rotators = []
    this.pushers = []
    this.throwers = []
    this.checkpoints = []
    this.solids = [] // extra static solids (pusher blocks) for the scene's colliders
    this.movers = [] // moving platforms (physics images the scene collides with)
    this.balls = null
    this.buildFxPools()
    this.buildRotators()
    this.buildPushers()
    this.buildThrowers()
    this.buildCheckpoints()
    this.buildMplatforms()
    if (this.movers.length) this.initMplatforms()
    this.buildCaves()
  }

  get t() { return this.scene.gameTime / 1000 }
  pbox() { const b = this.player.body; return { l: b.left, r: b.right, t: b.top, b: b.bottom } }
  levelSolids() { return this.scene.level.platforms.filter(p => !p.kind || !p.kind.startsWith('oneway')).map(p => ({ l: p.x - p.width / 2, r: p.x + p.width / 2, t: p.y - p.height / 2, b: p.y + p.height / 2 })) }

  // pooled one-shot sprites for the push puff (4 frames @ 16 fps) and the snowball trail (3 frames @ 16 fps); art only
  buildFxPools() {
    const s = this.scene
    this.puffs = []; this.trails = []
    if (!this.art) return
    if ((this.level.pushers || []).length) for (let i = 0; i < 4; i++) this.puffs.push({ img: s.add.image(0, 0, TEX3.puff[0]).setScale(1 / RES).setDepth(8).setVisible(false), t0: 0 })
    if ((this.level.throwers || []).length) for (let i = 0; i < 16; i++) this.trails.push({ img: s.add.image(0, 0, TEX3.trail[0]).setScale(1 / RES).setDepth(4.4).setVisible(false), t0: 0 })
  }

  fxStep(list, frames, t) {
    for (const o of list) {
      if (!o.img.visible) continue
      const f = Math.floor((t - o.t0) * 16)
      if (f >= frames.length) o.img.setVisible(false)
      else o.img.setTexture(frames[f])
    }
  }

  spawnFx(list, frames, x, y, t) {
    const o = list.find(q => !q.img.visible) || list[0]
    if (!o) return
    o.t0 = t
    o.img.setTexture(frames[0]).setPosition(x, y).setVisible(true)
  }

  // ---- rotators --------------------------------------------------------------------------------------------------------------
  buildRotators() {
    const s = this.scene
    const solids = this.levelSolids()
    for (const r of this.level.rotators || []) {
      // posts from the hub down to whatever is below it (decor only)
      let floor = Infinity
      for (const b of solids) if (r.x >= b.l && r.x <= b.r && b.t > r.y + 10 && b.t < floor) floor = b.t
      if (floor < r.y + 260) {
        if (this.art) { // floor mount (48x16) + 16 gp posts up to the hub, like the spec
          s.add.image(r.x, floor, TEX3.mount).setOrigin(0.5, 1).setScale(1 / RES).setDepth(0)
          for (let y = floor - 16; y > r.y; y -= 16) s.add.image(r.x, y, TEX.post).setOrigin(0.5, 1).setScale(1 / RES).setDepth(0)
        } else for (let y = r.y + 20; y < floor + 8; y += 16) s.add.image(r.x, y + 8, TEX.post).setScale(1 / RES).setDepth(0)
      }
      const c = s.add.container(r.x, r.y).setDepth(6)
      for (let i = 0; i < r.segs; i++) c.add(s.add.image(i * 32, 0, TEX.arm).setOrigin(0, 0.5).setScale(1 / RES))
      c.add(s.add.image(r.segs * 32, 0, TEX.tip).setScale(1 / RES))
      const hub = s.add.image(r.x, r.y, TEX.hub).setScale(1 / RES).setDepth(7)
      this.rotators.push({ cfg: r, arm: c, hub, cool: 0 })
    }
  }

  updateRotators(t) {
    const box = this.pbox()
    for (const R of this.rotators) {
      const r = R.cfg
      R.arm.rotation = rotatorAngle(r, t)
      if (this.scene.gameTime < R.cool || this.scene.state !== 'playing') continue
      const hit = rotatorHit(r, t, box)
      if (!hit) continue
      const k = rotatorKnock(r, t, hit)
      R.cool = this.scene.gameTime + ROTATOR.COOLDOWN_MS // throttles the knock (and its sound); the heart is gated by the shared 1.5 s i-frames, so the two never fight
      const hurt = this.scene.damage('rotator', { knock: true, physical: true, vx: k.vx, vy: k.vy, ms: ROTATOR.KNOCK_MS }) // arm or tip: 1 heart
      this.scene.audio.sfx('bump')
      if (!hurt) this.scene.feel.shake(90, 0.004)
      this.scene.feel.puff(this.player.x, this.player.body.bottom, 4)
      R.hits = (R.hits || 0) + 1
    }
  }

  // ---- pushers ---------------------------------------------------------------------------------------------------------------
  buildPushers() {
    const s = this.scene
    for (const p of this.level.pushers || []) {
      const base = s.add.image(p.x, p.y, TEX.pbase).setScale((p.dir > 0 ? 1 : -1) / RES, 1 / RES).setDepth(2)
      const lamp = s.add.image(p.x - p.dir * 12, p.y - 14, TEX.lamp).setScale(1 / RES).setDepth(2.2).setTint(0x666666).setVisible(!this.art)
      const head = s.add.image(p.x, p.y, TEX.phead).setScale((p.dir > 0 ? 1 : -1) / RES, 1 / RES).setDepth(2.5)
      const shaft = []
      for (let i = 0; i < Math.ceil(PUSHER.MAX_STROKE / PUSHER.SEG); i++) shaft.push(s.add.image(0, p.y, TEX.pshaft).setScale(1 / RES).setDepth(1.5).setVisible(false))
      // the closed pusher (base + resting head) is a solid block
      const sb = pusherSolidBox(p)
      const rect = s.add.rectangle((sb.l + sb.r) / 2, (sb.t + sb.b) / 2, sb.r - sb.l, sb.b - sb.t).setVisible(false)
      s.physics.add.existing(rect, true)
      this.solids.push(rect)
      this.pushers.push({ cfg: p, base, lamp, head, shaft, phase: 'rest', shaking: false })
    }
  }

  updatePushers(t) {
    const px = this.player.x
    for (const P of this.pushers) {
      const p = P.cfg
      const st = pusherState(p, t)
      const hb = pusherHeadBox(p, st.ext)
      let jx = 0
      if (st.phase === 'windup' && !this.reduced) jx = Math.floor(t * 30) % 2 ? 1 : -1 // the shake is the telegraph
      P.head.setPosition((hb.l + hb.r) / 2 + jx, p.y)
      const tell = st.phase === 'windup' || (st.phase === 'extend' && st.ext < p.stroke * 0.5)
      P.head.setTexture(tell ? TEX.pheadTell : this.art && st.phase === 'hold' && st.el < 0.12 ? TEX3.pheadHit : TEX.phead)
      P.base.x = p.x + jx
      const lampOn = st.phase === 'windup' || st.phase === 'extend'
      P.lamp.setTint(lampOn ? 0xffd54f : 0x666666)
      if (this.art) P.base.setTexture(lampOn ? TEX3.pbaseOn : TEX.pbase)
      // shaft segments from the base face to the head
      const n = Math.ceil(st.ext / PUSHER.SEG)
      for (let i = 0; i < P.shaft.length; i++) {
        const seg = P.shaft[i]
        if (i < n) seg.setVisible(true).setPosition(p.x + p.dir * (PUSHER.BASE / 2 + PUSHER.SEG / 2 + i * PUSHER.SEG), p.y)
        else seg.setVisible(false)
      }
      if (st.phase !== P.phase) {
        const close = near(px, p.x, 520)
        if (st.phase === 'windup' && close) this.scene.audio.sfx('tell')
        if (st.phase === 'extend' && close) { this.scene.audio.sfx('push'); this.spawnFx(this.puffs, TEX3.puff, p.dir > 0 ? hb.r : hb.l, p.y, t) }
        if (st.phase === 'hold' && close && P.lastPush && this.scene.gameTime - P.lastPush < 400) this.spawnFx(this.puffs, TEX3.puff, p.dir > 0 ? hb.r : hb.l, p.y, t) // it shoved something
        P.phase = st.phase
      }
      // push: only while the head is moving out or holding; heads never push on the way back
      if (st.ext > 0 && st.moving >= 0 && this.scene.state === 'playing') {
        const pb = this.pbox()
        if (boxesOverlap(hb, pb)) {
          const hc = (hb.l + hb.r) / 2, pc = (pb.l + pb.r) / 2
          if (p.dir * (pc - hc) > 0) {
            let cx = p.dir > 0 ? hb.r + HW : hb.l - HW
            // never push into a wall: stop flush with the first solid in the way (the head then slides past)
            for (const b of this.levelSolids().concat(this.pushers.filter(o => o !== P).map(o => pusherSolidBox(o.cfg)))) {
              if (pb.b > b.t + 1 && pb.t < b.b - 1) {
                if (p.dir > 0 && cx + HW > b.l && pc < b.l) cx = Math.min(cx, b.l - HW)
                if (p.dir < 0 && cx - HW < b.r && pc > b.r) cx = Math.max(cx, b.r + HW)
              }
            }
            const body = this.player.body
            body.position.x = cx - HW
            body.updateCenter()
            this.scene.knockPlayer(p.dir * PUSHER.PUSH_SPEED, body.velocity.y, PUSHER.PUSH_MS, true)
            if (!P.lastPush || this.scene.gameTime - P.lastPush > 400) { this.scene.audio.sfx('bump'); this.scene.feel.shake(70, 0.0035) }
            P.lastPush = this.scene.gameTime
            P.pushes = (P.pushes || 0) + 1
          }
        }
      }
    }
  }

  // ---- snowball throwers -------------------------------------------------------------------------------------------------------
  buildThrowers() {
    const s = this.scene
    if (!(this.level.throwers || []).length) return
    this.balls = s.physics.add.group({ allowGravity: true })
    for (let i = 0; i < THROWER.POOL; i++) {
      const b = this.balls.create(-100, -100, TEX.ball).setScale(1 / RES).setDepth(4.5)
      const half = s.textures.get(TEX.ball).getSourceImage().width / RES / 2 // 8 gp placeholder, 10 gp designer cell
      b.body.setCircle(THROWER.BALL_HIT_R * RES, (half - THROWER.BALL_HIT_R) * RES, (half - THROWER.BALL_HIT_R) * RES)
      b.body.setGravityY(THROWER.BALL_G - GRAVITY)
      b.disableBody(true, true)
    }
    this.splat = s.add.particles(0, 0, TEX.spark, {
      lifespan: 380, speed: { min: 40, max: 150 }, scale: { start: 0.9 / RES, end: 0 }, gravityY: 300, tint: [0xffffff, 0xcfe6ff, 0xa9d3f0], emitting: false
    }).setDepth(8)
    if (this.art) { // pooled splat sprites that step through the designer's 4-frame splats
      this.splats = []
      for (let i = 0; i < 4; i++) this.splats.push({ img: s.add.image(0, 0, TEX3.splatG[0]).setScale(1 / RES).setDepth(8).setVisible(false), t0: 0, kind: 'g' })
    }
    for (const cfg of this.level.throwers) {
      // art cell is 56x56 gp (body 30x40 at 13,16, from the spec); the placeholder reuses the snowman cell
      const e = s.enemies.create(cfg.x, cfg.y - 5, this.art ? TEX3.thr[0] : TEX.thrower).setScale(1 / RES).setDepth(4)
      if (this.art) e.body.setSize(30 * RES, 40 * RES).setOffset(13 * RES, 16 * RES)
      else e.body.setSize(ENEMY_BODY.w * RES, ENEMY_BODY.h * RES).setOffset(((ENEMY_CELL.w - ENEMY_BODY.w) / 2) * RES, (ENEMY_CELL.h - ENEMY_BODY.h) * RES)
      e.body.setMaxVelocity(200, 600)
      const arm = s.add.image(0, 0, TEX.throwArm).setOrigin(0, 0.5).setScale(1 / RES).setDepth(4.2).setVisible(!this.art)
      const alert = s.add.image(0, 0, TEX.alert).setOrigin(0.5, 1).setScale(1 / RES).setDepth(11).setVisible(false)
      e.thrower = { cfg, state: 'idle', readyAt: 0.8 + (cfg.phase || 0), windupEnd: 0, recoverEnd: 0, arm, alert, dir: -1, throws: 0 }
    }
    s.physics.add.overlap(this.player, this.balls, this.onBall, undefined, this)
    // Arcade passes (sprite, group member) for a single-object collider, so the ball is whichever argument belongs to the pool
    const ballOf = (a, c) => (this.balls.contains(a) ? a : c)
    s.physics.add.collider(this.balls, s.platforms, (a, c) => this.splatBall(ballOf(a, c), true))
    s.colliders.forEach(c => s.physics.add.collider(this.balls, c, (a, d) => this.splatBall(ballOf(a, d))))
    this.solids.forEach(c => s.physics.add.collider(this.balls, c, (a, d) => this.splatBall(ballOf(a, d))))
  }

  armRot(e, a) { return e.thrower.dir > 0 ? a : Math.PI - a } // a = angle for a right-facing snowman; mirrored for left

  updateThrowers(t) {
    if (!this.balls) return
    const p = this.player, s = this.scene
    for (const e of s.enemies.getChildren()) {
      const T = e.thrower
      if (!T) continue
      if (!e.active) { T.arm.setVisible(false); T.alert.setVisible(false); continue }
      const dx = p.x - e.x, dy = p.y - e.y
      T.dir = dx >= 0 ? 1 : -1
      e.setFlipX(this.art ? T.dir < 0 : T.dir > 0) // designer art faces right, the placeholder snowman faces left
      const sh = { x: e.x + T.dir * 8, y: e.body.bottom - 24 }
      if (!this.art) T.arm.setVisible(true).setPosition(sh.x, sh.y)
      const cfg = T.cfg
      if (T.state === 'idle') {
        T.arm.rotation = this.armRot(e, 0.6)
        e.clearTint()
        if (this.art) e.setTexture(TEX3.thr[0])
        if (t >= T.readyAt && s.state === 'playing' && Math.abs(dx) < THROWER.SENSE_X && Math.abs(dy) < THROWER.SENSE_Y) {
          const hand = { x: e.x + T.dir * THROWER.HAND_DX, y: e.body.bottom + THROWER.HAND_DY }
          if (aimThrow(hand.x, hand.y, p.body.center.x, p.body.center.y, p.body.velocity.x, p.body.velocity.y, cfg.speed)) {
            T.state = 'windup'; T.windupEnd = t + cfg.windup; T.startT = t
            T.alert.setVisible(true)
            s.audio.sfx('tell')
          } else T.readyAt = t + 0.6 // out of range: look again soon
        }
      } else if (T.state === 'windup') {
        const u = Math.min(1, (t - T.startT) / cfg.windup)
        T.arm.rotation = this.armRot(e, 0.6 - 3.1 * Phaser.Math.Easing.Cubic.Out(u))
        T.alert.setPosition(e.x, (this.art ? e.body.bottom - 58 : e.body.top - 4) + (this.reduced ? 0 : Math.sin(t * 30) * 1.5))
        if (this.art) e.setTexture(TEX3.thr[u < 0.34 ? 0 : u < 0.67 ? 1 : 2]) // wind-up frames, the last one is the tell pose
        if (!this.reduced && Math.floor(t * 12) % 2) e.setTint(0xffb3b3); else e.clearTint()
        if (t >= T.windupEnd) {
          const hand = { x: e.x + T.dir * THROWER.HAND_DX, y: e.body.bottom + THROWER.HAND_DY }
          const v = aimThrow(hand.x, hand.y, p.body.center.x, p.body.center.y, p.body.velocity.x, p.body.velocity.y, cfg.speed)
          T.alert.setVisible(false); e.clearTint()
          if (v) { this.spawnBall(hand.x, hand.y, v.vx, v.vy); T.throws++; s.audio.sfx('throw') }
          T.state = 'recover'; T.recoverEnd = t + 0.28; T.readyAt = t + cfg.cooldown
        }
      } else if (T.state === 'recover') {
        const u = Math.min(1, 1 - (T.recoverEnd - t) / 0.28)
        T.arm.rotation = this.armRot(e, -2.5 + 3.1 * u)
        if (this.art) e.setTexture(TEX3.thr[u < 0.5 ? 3 : 4]) // release frames
        if (t >= T.recoverEnd) T.state = 'idle'
      }
    }
    for (const b of this.balls.getChildren()) {
      if (!b.active) continue
      if (t - b.born > THROWER.LIFE_MS / 1000 || b.y > this.level.killY) b.disableBody(true, true)
      else {
        b.rotation += 0.2
        if (this.trails.length && t - (b.trailAt || 0) >= 0.045) { b.trailAt = t; this.spawnFx(this.trails, TEX3.trail, b.x, b.y, t) } // one puff every 45 ms under the ball
      }
    }
    this.fxStep(this.trails, TEX3.trail, t)
    this.fxStep(this.puffs, TEX3.puff, t)
    if (this.splats) for (const sp of this.splats) {
      if (!sp.img.visible) continue
      const f = Math.floor((t - sp.t0) * (sp.kind === 'g' ? 14 : 16))
      if (f > 3) sp.img.setVisible(false)
      else sp.img.setTexture((sp.kind === 'g' ? TEX3.splatG : TEX3.splatH)[f]).setAlpha(f === 3 ? 0.65 : 1)
    }
  }

  spawnBall(x, y, vx, vy) {
    const b = this.balls.getChildren().find(o => !o.active)
    if (!b) return
    b.enableBody(true, x, y, true, true)
    b.setVelocity(vx, vy)
    b.born = this.t
  }

  splatBall(b, ground = true) {
    if (!b.active) return
    this.splat.explode(8, b.x, b.y)
    if (this.splats) {
      const sp = this.splats.find(o => !o.img.visible) || this.splats[0]
      sp.kind = ground ? 'g' : 'h'; sp.t0 = this.t
      sp.img.setOrigin(0.5, ground ? 1 : 0.5).setPosition(b.x, b.y + (ground ? 8 : 0)).setVisible(true)
    }
    this.scene.audio.sfx('splat')
    b.disableBody(true, true)
  }

  onBall(player, b) {
    if (!b.active || this.scene.state !== 'playing') return
    const s = this.scene
    s.damage('ball', { knock: true, vx: Math.sign(player.x - b.x || b.body.velocity.x || 1) * THROWER.KNOCK_VX, vy: THROWER.KNOCK_VY, ms: THROWER.KNOCK_MS }) // 1 heart
    this.splatBall(b, false)
  }

  // ---- checkpoints -------------------------------------------------------------------------------------------------------------
  buildCheckpoints() {
    const s = this.scene
    for (const c of this.level.checkpoints || []) {
      const img = s.add.image(c.x, c.y, TEX.lantern).setOrigin(0.5, 1).setScale(1 / RES).setDepth(1.8)
      const glow = s.add.image(c.x + (this.art ? 5 : 0), c.y - (this.art ? 22 : 28), TEX.glow).setScale(1 / RES).setDepth(12).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0)
      this.checkpoints.push({ cfg: c, img, glow, lit: false })
    }
  }

  updateCheckpoints(t) {
    const pb = this.pbox()
    for (const C of this.checkpoints) {
      const c = C.cfg
      if (!C.lit && pb.r > c.x - 18 && pb.l < c.x + 18 && pb.b > c.y - 52 && pb.t < c.y + 4) {
        C.lit = true
        C.img.setTexture(TEX.lanternLit)
        C.glow.setAlpha(0.55)
        this.scene.setRespawn(c.x, c.y - 40)
        this.scene.audio.sfx('checkpoint')
        this.scene.popup(c.x, c.y - 70, 'Checkpoint')
      }
      if (C.lit) {
        C.glow.setScale((1 + (this.reduced ? 0 : 0.05 * Math.sin(t * 7.5))) / RES)
        if (this.art) C.img.setTexture(TEX3.lit[this.reduced ? 0 : Math.floor(t * 8) % 4]) // flame sways at 8 fps
      }
    }
  }

  // ---- moving platforms (96 gp, one-way, on a rail) ----------------------------------------------------------------------------
  buildMplatforms() {
    const s = this.scene
    for (const m of this.level.mplatforms || []) {
      const art = this.art && s.textures.exists(TEX3.mplat)
      const cy = m.y + 11
      if (art) { // rail decor behind the platform: mid tiles every 16 gp, plum end stops with the bumper facing the platform
        for (let x = m.x0 - 7; x < m.x1 + MPLAT.W + 7; x += 16) s.add.image(x, cy - 7, TEX3.railMid).setOrigin(0, 0).setScale(1 / RES).setDepth(-1)
        s.add.image(m.x0 - 14, cy - 13, TEX3.railL).setOrigin(0, 0).setScale(1 / RES).setDepth(-1)
        s.add.image(m.x1 + MPLAT.W, cy - 13, TEX3.railR).setOrigin(0, 0).setScale(1 / RES).setDepth(-1)
      } else {
        s.add.rectangle(m.x0 - 7, cy, m.x1 - m.x0 + MPLAT.W + 14, 6, 0x4a4468).setOrigin(0, 0.5).setDepth(-1)
        s.add.rectangle(m.x0 - 8, cy, 8, 26, 0x6a3d7a).setOrigin(1, 0.5).setDepth(-1)
        s.add.rectangle(m.x1 + MPLAT.W + 8, cy, 8, 26, 0x6a3d7a).setOrigin(0, 0.5).setDepth(-1)
      }
      const img = s.physics.add.image(m.x0, m.y, art ? TEX3.mplat : TEX.platform).setOrigin(0, 0).setDepth(1)
      if (art) img.setScale(1 / RES); else img.setDisplaySize(MPLAT.W, 22).setTint(0xa68bd8)
      img.body.setAllowGravity(false).setImmovable(true)
      img.body.setSize(MPLAT.W * (art ? RES : 1 / img.scaleX * 1), MPLAT.H * (art ? RES : 1 / img.scaleY), false)
      img.body.checkCollision.down = false; img.body.checkCollision.left = false; img.body.checkCollision.right = false
      s.physics.add.collider(this.player, img)
      s.physics.add.collider(s.enemies, img)
      if (this.balls) s.physics.add.collider(this.balls, img, (a, d) => this.splatBall(this.balls.contains(a) ? a : d))
      this.movers.push({ cfg: m, img })
    }
  }

  // The mover is driven once per Arcade *physics step* (fixed 1/60 s), never once per render frame: with n steps in a frame
  // (n = 2..12 below 30 fps) a per-frame "velocity toward x(t + 1/60)" overshoots n-fold and diverges (review N7). After every step the
  // body gets the velocity that lands it exactly on x(clock + 1/60) in the next step, so Arcade still carries the rider and the position
  // stays on the pure function mplatX that the verifier samples. The step clock follows the hazard clock (scene.gameTime): it is re-synced
  // once per frame (updateMplatforms) and slews at most 10 % per step, so a hitch (gameTime is clamped, physics is not) bleeds off
  // invisibly instead of teleporting the platform and its rider.
  initMplatforms() {
    const dt = 1 / 60
    for (const M of this.movers) {
      M.clock = 0; M.sync = 0
      M.img.body.reset(mplatX(M.cfg, 0), M.cfg.y)
      M.img.body.setVelocityX((mplatX(M.cfg, dt) - mplatX(M.cfg, 0)) / dt) // first step lands on x(dt)
    }
    this.onWorldStep = d => this.stepMplatforms(d)
    this.scene.physics.world.on(Phaser.Physics.Arcade.Events.WORLD_STEP, this.onWorldStep)
  }

  stepMplatforms(dt) {
    const vmax = 2 * MPLAT.SPEED * (Math.PI / 2) // the sine ease peaks at SPEED * pi / 2; 2x that is a hard guard against any runaway
    for (const M of this.movers) {
      const lag = M.sync || 0 // seconds the step clock is behind (+) or ahead (-) of the hazard clock
      const slew = Math.max(-0.1 * dt, Math.min(0.1 * dt, lag))
      M.sync = lag - slew
      M.clock += dt + slew
      const b = M.img.body
      let vx = (mplatX(M.cfg, M.clock + dt) - b.position.x) / dt
      if (!Number.isFinite(vx)) vx = 0
      b.setVelocityX(Math.max(-vmax, Math.min(vmax, vx)))
    }
  }

  updateMplatforms(t) {
    // once per render frame: tell every mover how far its step clock is from the hazard clock (gameTime / 1000)
    for (const M of this.movers) M.sync = t - M.clock
  }

  // ---- ice cave decor ----------------------------------------------------------------------------------------------------------
  buildCaves() {
    const s = this.scene, solids = this.levelSolids()
    this.caveRects = this.level.caves || []
    // snow cornices on the shaft rims (art only): left wall of an opening at x0, right wall at x1
    if (this.art && s.textures.exists(TEX3.rimL)) {
      for (const sh of this.level.shafts || []) {
        s.add.image(sh.x0 - 18, sh.lidTop - 4, TEX3.rimL).setOrigin(0, 0).setScale(1 / RES).setDepth(1.2)
        s.add.image(sh.x1 - 10, sh.lidTop - 4, TEX3.rimR).setOrigin(0, 0).setScale(1 / RES).setDepth(1.2)
      }
    }
    for (const c of this.caveRects) {
      // backdrop: a grid of plain images of the (baked) backdrop texture. A TileSprite would allocate its own w x h canvas (13 MB for the T6 cave)
      const bgKey0 = this.art && s.textures.exists(cavebgKey(this.level.caveTheme)) ? cavebgKey(this.level.caveTheme) : TEX.cavebg
      const bgKey = bgKey0
      const k = bgKey !== TEX.cavebg && s.game.cavebgScale ? s.game.cavebgScale : RES
      const src = s.textures.get(bgKey).getSourceImage(), tw = src.width / k, th = src.height / k // tile size in gp
      for (let ty = c.y; ty < c.y + c.h; ty += th) {
        for (let tx = c.x; tx < c.x + c.w; tx += tw) {
          const cw = Math.min(tw, c.x + c.w - tx), ch = Math.min(th, c.y + c.h - ty)
          const trans = ty === c.y && s.textures.exists(transKey()) // first 540 gp under the surface: the night -> cave transition backdrop
          const kk = trans ? s.textures.get(transKey()).getSourceImage().width / 960 : k
          const im = s.add.image(tx, ty, trans ? transKey() : bgKey).setOrigin(0, 0).setScale(1 / kk).setDepth(-5)
          if (cw < tw || ch < th) im.setCrop(0, 0, cw * kk, ch * kk)
        }
      }
      // icicles hang from every ceiling piece that closes the cave (decoration, they never fall in this prototype)
      let x = c.x + 40, seed = 7
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      while (x < c.x + c.w - 40) {
        if (solids.some(b => b.l <= x - 14 && b.r >= x + 14 && Math.abs(b.b - (c.ceil ?? c.y)) < 2)) {
          const k = 0.7 + rnd() * 0.5
          s.add.image(x, (c.ceil ?? c.y) - (this.art ? 0 : 1), TEX.icicle).setOrigin(0.5, this.art ? 8 / 56 : 0).setScale(k / RES).setDepth(0.5)
        }
        x += 70 + rnd() * 110
      }
    }
  }

  // ---- per frame ---------------------------------------------------------------------------------------------------------------
  update() {
    const t = this.t
    this.updateRotators(t)
    this.updateMplatforms(t)
    this.updatePushers(t)
    this.updateThrowers(t)
    this.updateCheckpoints(t)
  }

  destroy() {
    if (this.onWorldStep && this.scene && this.scene.physics && this.scene.physics.world) this.scene.physics.world.off(Phaser.Physics.Arcade.Events.WORLD_STEP, this.onWorldStep)
    this.onWorldStep = null
    this.scene = null; this.player = null
  }
}
void rotatorLength
