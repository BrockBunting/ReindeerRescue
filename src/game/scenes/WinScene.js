import Phaser from 'phaser'
import { W, H, text, heading, panel, createMenu, setupCamera } from '../ui.js'
import { RES } from '../res.js'
import { formatTime } from './LevelCompleteScene.js'
import { TEX } from '../assets.js'
import { MAX_LEVEL } from '../config.js'
import { isReducedMotion } from '../settings.js'

export default class WinScene extends Phaser.Scene {
  constructor() { super('Win') }

  init(data) { this.stats = data }

  create() {
    setupCamera(this)
    const s = this.stats
    const audio = this.game.audio
    panel(this, 600, 440, 0.7)
    // confetti from a single pooled emitter
    this.add.particles(0, 0, TEX.spark, {
      x: { min: 0, max: W }, y: -10, lifespan: 4500, speedY: { min: 60, max: 150 }, speedX: { min: -40, max: 40 }, emitting: !isReducedMotion(),
      scale: { min: 0.8 / RES, max: 1.8 / RES }, rotate: { min: 0, max: 360 }, frequency: 40,
      tint: [0xffd54f, 0xff5252, 0x69f0ae, 0x40c4ff, 0xffffff], maxAliveParticles: 140
    }).setDepth(0)
    heading(this, W / 2, 105, 'You saved Christmas!', 46)
    text(this, W / 2, 160, 'All ' + MAX_LEVEL + ' levels complete', 22, '#e6f0ff')
    this.add.image(W / 2, 232, TEX.idle).setScale(1.6 / RES)
    text(this, W / 2, 292, 'Final score: ' + s.score + '      Last level time: ' + formatTime(s.timeMs), 20, '#ffd54f')
    createMenu(this, [
      { label: 'Play again from level 1', onSelect: () => this.go('Game', { level: 1, score: 0 }) },
      { label: 'Quit to title', onSelect: () => this.go('Title') }
    ], { y: 350, audio })
    text(this, W / 2, H - 70, 'Thanks for playing!', 16, '#9db8dd', { strokeThickness: 2 })
  }

  go(key, data) {
    this.scene.stop('Game')
    this.scene.start(key, data)
  }
}
