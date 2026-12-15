import Phaser from 'phaser'
import { TEX } from './assets.js'
import { TEXM } from './art.js'
import { RES } from './res.js'
import { isReducedMotion } from './settings.js'

// "Game feel" helpers for the player: a visual skin that can squash and stretch without touching the
// physics body, landing/jump dust, camera shake + hit flash, stomp ghosts and camera lookahead.
// Everything motion-heavy is skipped when the player prefers reduced motion.
export default class Feel {
  constructor(scene, player) {
    this.scene = scene
    this.player = player
    this.reduced = isReducedMotion()
    this.sq = { x: 1, y: 1 }
    this.look = 0
    this.facing = 1

    // The skin is what you see; the (invisible) physics sprite keeps a fixed collision box.
    this.skin = scene.add.image(player.x, player.y, TEX.idle).setOrigin(0.5, 1).setDepth(5).setScale(1 / RES)
    player.setVisible(false)

    // one pooled dust emitter for every puff
    this.dust = scene.add.particles(0, 0, TEX.flake, {
      lifespan: { min: 260, max: 460 }, speedX: { min: -70, max: 70 }, speedY: { min: -45, max: -8 },
      scale: { start: 2.2 / RES, end: 0.4 / RES }, alpha: { start: 0.75, end: 0 }, tint: 0xe6eef8, emitting: false
    }).setDepth(4)
    this.ghosts = []
  }

  setPose(tex) { if (this.skin.texture.key !== tex) this.skin.setTexture(tex) }

  // call after physics each frame
  sync() {
    const p = this.player, b = p.body
    this.skin.setPosition(b.center.x, b.bottom)
    this.skin.setScale((this.sq.x * (this.facing >= 0 ? 1 : -1)) / RES, this.sq.y / RES)
  }

  squash(x, y, ms) {
    if (this.reduced) return
    const t = this.scene.tweens
    t.killTweensOf(this.sq)
    this.sq.x = x; this.sq.y = y
    t.add({ targets: this.sq, x: 1, y: 1, duration: ms, ease: 'Back.easeOut' })
  }

  jump(x, y) {
    this.squash(0.78, 1.28, 220)
    this.puff(x, y, 4)
  }

  land(speed, x, y) {
    const k = Phaser.Math.Clamp((speed - 180) / 420, 0, 1)
    this.squash(1 + 0.32 * k, 1 - 0.28 * k, 190)
    this.puff(x, y, 3 + Math.round(5 * k))
  }

  puff(x, y, n) { this.dust.explode(n, x, y - 2) }

  shake(ms = 160, intensity = 0.007) {
    if (!this.reduced) this.scene.cameras.main.shake(ms, intensity)
  }

  // squashed snowman that fades out where the enemy was
  stomp(enemy) {
    const g = this.ghosts.find(i => !i.visible) || this.scene.add.image(0, 0, TEX.enemy).setOrigin(0.5, 1).setDepth(3)
    if (!this.ghosts.includes(g)) this.ghosts.push(g)
    g.setVisible(true).setAlpha(1).setPosition(enemy.body.center.x, enemy.body.bottom).setFlipX(enemy.flipX)
    g.setScale(1 / RES)
    if (this.reduced) { g.setVisible(false); return }
    if (this.scene.game.mainArt && this.scene.game.mainArt.enemy) { // designer art: squash frame, then the flat pile, then fade
      g.setTexture(TEXM.squash).setFlipX(enemy.flipX)
      this.scene.time.delayedCall(100, () => { if (g.visible) g.setTexture(TEXM.defeated) })
      this.scene.tweens.add({ targets: g, alpha: 0, delay: 220, duration: 260, onComplete: () => g.setVisible(false) })
      return
    }
    this.scene.tweens.add({
      targets: g, scaleX: 1.5 / RES, scaleY: 0.12 / RES, alpha: 0, duration: 240, ease: 'Quad.easeOut',
      onComplete: () => g.setVisible(false)
    })
  }

  // camera looks a little way ahead of the direction of travel
  // vy/tall: in tall (vertical) levels the camera also looks down while falling and up while rising fast
  lookahead(dt, vx, vy = 0, tall = false) {
    const cam = this.scene.cameras.main
    if (this.reduced) { cam.setFollowOffset(0, 0); return }
    const target = vx > 10 ? 70 : vx < -10 ? -70 : 0
    this.look += (target - this.look) * (1 - Math.exp(-dt / 260))
    let ly = 0
    if (tall) {
      const tv = vy > 260 ? Math.min(110, (vy - 260) * 0.35 + 40) : vy < -300 ? -50 : 0
      this.lookY = (this.lookY || 0) + (tv - (this.lookY || 0)) * (1 - Math.exp(-dt / 320))
      ly = this.lookY
    }
    cam.setFollowOffset(-this.look, -ly)
  }

  destroy() {
    this.scene.tweens.killTweensOf(this.sq)
    this.ghosts = []
  }
}
