import Phaser from 'phaser'
import { W, H, text, heading, panel, createMenu, setupCamera } from '../ui.js'
import { isReducedMotion, toggleReducedMotion } from '../settings.js'
import { readPad } from '../input.js'

export default class PauseScene extends Phaser.Scene {
  constructor() { super('Pause') }

  init(data) { this.info = data || {} }

  create() {
    setupCamera(this)
    const audio = this.game.audio
    panel(this, 480, 420)
    heading(this, W / 2, 100, 'Paused', 48)
    const resume = () => { this.scene.stop(); this.scene.resume('Game') }
    createMenu(this, [
      { label: 'Resume', onSelect: resume },
      { label: 'Restart level', onSelect: () => this.go('Game', { level: this.info.level, score: this.info.startScore, test: this.info.test }) },
      { label: () => 'Sound: ' + (audio.muted ? 'OFF' : 'ON'), onSelect: () => audio.toggleMute() },
      { label: () => 'Reduced motion: ' + (isReducedMotion() ? 'ON' : 'OFF'), onSelect: () => toggleReducedMotion() },
      { label: 'Quit to title', onSelect: () => this.go('Title') }
    ], { y: 170, audio, onBack: resume })
    // gamepad Start resumes (ignoring the press that opened the menu until it has been released)
    this.startHeld = true
    this.events.on(Phaser.Scenes.Events.UPDATE, () => {
      const p = readPad(this)
      const down = !!(p && p.start)
      if (down && !this.startHeld) resume()
      this.startHeld = down
    })
    text(this, W / 2, H / 2 + 175, 'Esc / P / gamepad B to resume', 14, '#9db8dd', { strokeThickness: 2 })
    this.input.keyboard.on('keydown-P', resume)
    this.input.keyboard.on('keydown-M', () => audio.toggleMute())
  }

  go(key, data) {
    this.scene.stop('Game')
    this.scene.start(key, data)
  }
}
