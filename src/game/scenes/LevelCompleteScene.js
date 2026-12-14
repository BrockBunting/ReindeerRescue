import Phaser from 'phaser'
import { W, H, text, heading, panel, createMenu, setupCamera } from '../ui.js'
import { DEBUG } from '../debug.js'

export function formatTime(ms) {
  const s = Math.round(ms / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

export default class LevelCompleteScene extends Phaser.Scene {
  constructor() { super('LevelComplete') }

  init(data) { this.stats = data }

  create() {
    setupCamera(this)
    const s = this.stats
    const audio = this.game.audio
    panel(this, 520, 420)
    heading(this, W / 2, 112, s.test ? 'Test ' + s.test + ' Complete!' : 'Level ' + s.level + ' Complete!', 40)
    const rows = [
      'Presents collected: ' + s.presents + ' / ' + s.presents,
      'Snowmen stomped: ' + s.stomps,
      'Lives left: ' + '\u2665'.repeat(Math.max(0, s.lives)),
      'Time: ' + formatTime(s.timeMs),
      'Score: ' + s.score
    ]
    rows.forEach((r, i) => text(this, W / 2, 168 + i * 28, r, i === rows.length - 1 ? 24 : 19, i === rows.length - 1 ? '#ffd54f' : '#e6f0ff'))
    createMenu(this, [
      { label: DEBUG && s.test ? 'Next test level' : 'Next level', onSelect: () => this.go('Game', DEBUG && s.test ? { test: s.test % this.game.testLevels.TEST_LEVEL_COUNT + 1, score: 0 } : { level: s.level + 1, score: s.score }) },
      { label: 'Replay level', onSelect: () => this.go('Game', { level: s.level, score: s.startScore, test: s.test }) },
      { label: 'Quit to title', onSelect: () => this.go('Title') }
    ], { y: 350, h: 42, gap: 10, audio })
  }

  go(key, data) {
    this.scene.stop('Game')
    this.scene.start(key, data)
  }
}
