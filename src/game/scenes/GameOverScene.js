import Phaser from 'phaser'
import { W, text, heading, panel, createMenu, setupCamera } from '../ui.js'

export default class GameOverScene extends Phaser.Scene {
  constructor() { super('GameOver') }

  init(data) { this.info = data }

  create() {
    setupCamera(this)
    const audio = this.game.audio
    panel(this, 480, 340, 0.7)
    heading(this, W / 2, 140, 'Game Over', 54, '#ff7a8a')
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
