import Phaser from 'phaser'
import { W, text, heading, panel, createMenu, setupCamera } from '../ui.js'
import { RES } from '../res.js'
import { queueUiFiles, bakeSrc } from '../art.js'

export default class GameOverScene extends Phaser.Scene {
  constructor() { super('GameOver') }

  init(data) { this.info = data }

  preload() { queueUiFiles(this, { m_banner_go: 'banner_game_over.png' }) }

  create() {
    setupCamera(this)
    const audio = this.game.audio
    panel(this, 480, 340, 0.7)
    const ban = bakeSrc(this, 'm_banner_go', 'spr_banner_go', 340, 117)
    if (ban) {
      this.add.image(W / 2, 135, ban).setScale(1 / RES)
      this.events.once('shutdown', () => { if (this.textures.exists('spr_banner_go')) this.textures.remove('spr_banner_go') })
    } else heading(this, W / 2, 140, 'Game Over', 54, '#ff7a8a')
    text(this, W / 2, 200, 'Level ' + this.info.level + '  -  Score ' + this.info.score, 22, '#e6f0ff')
    createMenu(this, [
      { label: 'Try again', onSelect: () => this.go('Game', { level: this.info.level, score: this.info.startScore, test: this.info.test }) },
      { label: 'Quit to title', onSelect: () => this.go('Title') }
    ], { y: 270, audio })
  }

  go(key, data) {
    this.scene.stop('Game')
    this.scene.start(key, data)
  }
}
