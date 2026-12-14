import Phaser from 'phaser'
import { W, H, text, heading, panel, createMenu, setupCamera } from '../ui.js'

export default class PauseScene extends Phaser.Scene {
  constructor() { super('Pause') }

  init(data) { this.info = data || {} }

  create() {
    setupCamera(this)
    const audio = this.game.audio
    panel(this, 480, 360)
    heading(this, W / 2, 130, 'Paused', 48)
    const resume = () => { this.scene.stop(); this.scene.resume('Game') }
    createMenu(this, [
      { label: 'Resume', onSelect: resume },
      { label: 'Restart level', onSelect: () => this.go('Game', { level: this.info.level, score: this.info.startScore }) },
      { label: () => 'Sound: ' + (audio.muted ? 'OFF' : 'ON'), onSelect: () => audio.toggleMute() },
      { label: 'Quit to title', onSelect: () => this.go('Title') }
    ], { y: 200, audio })
    text(this, W / 2, H / 2 + 150, 'Esc / P to resume', 14, '#9db8dd', { strokeThickness: 2 })
    this.input.keyboard.on('keydown-ESC', resume)
    this.input.keyboard.on('keydown-P', resume)
    this.input.keyboard.on('keydown-M', () => audio.toggleMute())
  }

  go(key, data) {
    this.scene.stop('Game')
    this.scene.start(key, data)
  }
}
