import Phaser from 'phaser'
import { W, H, text, heading, setupCamera } from '../ui.js'
import { queueCoreAssets, normalizeTextures } from '../assets.js'
import { queueMain, applyMain } from '../art.js'
import AudioManager from '../audio.js'
import { getTestLevel } from '../TestLevels.js'

// Boot + Preload: loading bar, then builds the normalised runtime textures and the audio manager.
export default class BootScene extends Phaser.Scene {
  constructor() { super('Boot') }

  init() { this.failed = new Set() }

  preload() {
    this.cameras.main.setBackgroundColor('#0a1628')
    setupCamera(this)
    heading(this, W / 2, H / 2 - 80, 'Reindeer Rescue', 44)
    const label = text(this, W / 2, H / 2 + 40, 'Loading… 0%', 18, '#cfe3ff')
    this.add.rectangle(W / 2, H / 2, 400, 18, 0x1b2a41).setStrokeStyle(2, 0x6c8ebf)
    const bar = this.add.rectangle(W / 2 - 198, H / 2, 4, 12, 0xffd54f).setOrigin(0, 0.5)

    this.load.on('progress', v => {
      bar.width = Math.max(4, 396 * v)
      label.setText('Loading… ' + Math.round(v * 100) + '%')
    })
    // A missing/corrupt file must never stop the game: we note it and use a fallback texture.
    this.load.on('loaderror', file => this.failed.add(file.key))
    queueCoreAssets(this.load)
    queueMain(this.load)
  }

  create() {
    const missing = normalizeTextures(this, this.failed)
    const have = applyMain(this) // designer's main set over the generated fallbacks
    if (!have.player || !have.enemy || !have.present || !have.ui || !have.tiles) console.info('[assets] main art incomplete, fallbacks stay for:', Object.entries(have).filter(([, v]) => !v).map(([k]) => k).join(', '))
    if (missing.length && typeof console !== 'undefined') console.info('[assets] using fallback art for:', missing.join(', '))
    this.game.failedAssets = this.failed
    this.game.audio = new AudioManager(this.game)
    this.scene.launch('Debug') // hidden FPS overlay, toggled with F3 / backquote
    // dev-only prototype levels: /?debug&test=N jumps straight into test level N (see TestLevels.js, docs/DESIGN_PLAN_v6.md)
    const q = typeof window !== 'undefined' ? window.location.search : ''
    const test = /[?&]debug\b/.test(q) ? Number((/[?&]test=(\d+)/.exec(q) || [])[1]) : 0
    const lvl = /[?&]debug\b/.test(q) ? Number((/[?&]lvl=(\d+)/.exec(q) || [])[1]) : 0 // debug only: /?debug&lvl=N starts campaign level N
    if (test > 0 && getTestLevel(test)) this.scene.start('Game', { test, level: 1, score: 0 })
    else if (lvl > 0) this.scene.start('Game', { level: lvl, score: 0 })
    else this.scene.start('Title')
  }
}
