import Phaser from 'phaser'
import { W, H, text, heading, createMenu, snow, coverImage, setupCamera } from '../ui.js'
import { RES } from '../res.js'
import { ensureBackground } from '../assets.js'
import { loadSave } from '../storage.js'
import { MAX_LEVEL } from '../config.js'
import { isReducedMotion, toggleReducedMotion } from '../settings.js'
import { queueUiFiles, bakeSrc } from '../art.js'

export default class TitleScene extends Phaser.Scene {
  constructor() { super('Title') }

  preload() { queueUiFiles(this, { m_title_bg: 'title_bg.jpg', m_logo: 'logo_small.png' }) }

  create() {
    setupCamera(this)
    const audio = this.game.audio
    const save = loadSave()
    this.highest = save.highestLevel
    this.selectedLevel = this.highest

    const key = this.textures.exists('m_title_bg') && this.textures.get('m_title_bg').getSourceImage().width > 1 ? 'm_title_bg' : ensureBackground(this, 'bg_night', this.game.failedAssets)
    const bg = coverImage(this, key)
    bg.setScale(bg.scale * 1.08)
    const drift = this.tweens.add({ targets: bg, x: W / 2 + 22, duration: 14000, yoyo: true, repeat: -1, ease: 'Sine.inOut' })
    this.add.rectangle(W / 2, H / 2, W, H, 0x000814, 0.35)
    const flakes = snow(this)
    const applyMotion = () => { // live: also applied the moment the toggle below is pressed
      const r = isReducedMotion()
      if (r) { drift.pause(); bg.x = W / 2; flakes.stop(); flakes.killAll(); flakes.setVisible(false) } else { drift.resume(); flakes.setVisible(true); flakes.start() }
    }
    applyMotion()

    if (key !== 'm_title_bg') { // the designer's title backdrop already has the reindeer, presents and snowman
      this.add.image(W / 2 - 330, 120, 'spr_idle').setScale(1.9 / RES)
      this.add.image(W / 2 + 330, 120, 'spr_present').setScale(1.8 / RES)
    }
    const logo = bakeSrc(this, 'm_logo', 'spr_logo', 252, 152)
    if (logo) {
      this.add.image(W / 2, 92, logo).setScale(1 / RES)
      this.events.once('shutdown', () => { if (this.textures.exists('spr_logo')) this.textures.remove('spr_logo') })
    } else {
      heading(this, W / 2, 72, 'Reindeer Rescue', 62)
      text(this, W / 2, 138, "Collect the presents that fell from Santa's sleigh!", 20, '#e6f0ff')
    }

    const hasProgress = this.highest > 1
    createMenu(this, [
      { label: () => (hasProgress ? 'Continue  -  Level ' + this.selectedLevel : 'Play'), onSelect: () => this.play() },
      {
        label: () => 'Level   <  ' + this.selectedLevel + '  >',
        onLeft: () => this.pick(-1), onRight: () => this.pick(1),
        onSelect: () => this.pick(1)
      },
      {
        label: () => 'Sound: ' + (audio.muted ? 'OFF' : 'ON'),
        onSelect: () => { audio.toggleMute(); audio.sfx('click') }
      },
      {
        label: () => 'Reduced motion: ' + (isReducedMotion() ? 'ON' : 'OFF'),
        onSelect: () => { toggleReducedMotion(); applyMotion(); audio.sfx('click') }
      }
    ], { y: 200, h: 40, gap: 8, audio })

    // controls legend
    const lx = W / 2, ly = 404
    this.add.rectangle(lx, ly + 32, 760, 112, 0x000814, 0.55).setStrokeStyle(2, 0x6c8ebf)
    text(this, lx, ly - 6, 'CONTROLS', 16, '#ffd54f', { fontStyle: 'bold' })
    const legend = [
      'Move: arrows or A / D        Jump: Up / W / Space',
      'Pause: Esc or P    Sound: M      Gamepad: stick / D-pad, A jump, Start pause',
      'Collect every present to finish the level - stomp snowmen from above!'
    ]
    legend.forEach((l, i) => text(this, lx, ly + 20 + i * 24, l, 15, '#e6f0ff', { strokeThickness: 2 }))

    text(this, W / 2, H - 14, 'Progress: level ' + this.highest + ' of ' + MAX_LEVEL + ' unlocked', 14, '#9db8dd', { strokeThickness: 2 })

    this.input.keyboard.on('keydown-M', () => audio.toggleMute())
    audio.startMusic()
    if (!isReducedMotion()) this.cameras.main.fadeIn(350)
  }

  pick(d) {
    const n = this.highest
    this.selectedLevel = ((this.selectedLevel - 1 + d + n) % n) + 1
  }

  play() {
    this.game.audio.sfx('click')
    if (isReducedMotion()) { this.scene.start('Game', { level: this.selectedLevel, score: 0 }); return }
    this.cameras.main.fadeOut(250)
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start('Game', { level: this.selectedLevel, score: 0 }))
  }
}
