import Phaser from 'phaser'
import { FONT } from '../ui.js'
import { RES } from '../res.js'

// Hidden FPS / debug overlay. Toggle with F3 or the backquote key (` or ~). It sits on top of every
// scene, updates 4 times a second and costs nothing while hidden.
export default class DebugScene extends Phaser.Scene {
  constructor() { super('Debug') }

  create() {
    this.cameras.main.setZoom(RES).setScroll(-((RES - 1) * 960) / 2, -((RES - 1) * 540) / 2)
    this.label = this.add.text(8, 540 - 8, '', {
      fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: '13px', color: '#9cff9c', backgroundColor: 'rgba(0,0,0,0.65)',
      padding: { x: 6, y: 4 }, resolution: RES
    }).setOrigin(0, 1).setDepth(1000).setVisible(false)
    this.acc = 0
    const toggle = ev => {
      ev.preventDefault && ev.preventDefault()
      this.label.setVisible(!this.label.visible)
      if (this.label.visible) this.refresh()
    }
    const kb = this.input.keyboard
    kb.addCapture('F3')
    kb.on('keydown', ev => { if (ev.code === 'F3' || ev.code === 'Backquote') toggle(ev) })
    this.scene.bringToTop()
  }

  refresh() {
    const g = this.game
    const loop = g.loop
    const active = g.scene.getScenes(true).filter(s => s.scene.key !== 'Debug')
    const main = active.find(s => s.physics && s.physics.world) || active[0]
    const bodies = main && main.physics && main.physics.world ? main.physics.world.bodies.size : 0
    const objs = main ? main.children.length : 0
    const heap = performance && performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB' : 'n/a'
    this.label.setText([
      'FPS ' + loop.actualFps.toFixed(0) + '   frame ' + loop.delta.toFixed(1) + ' ms',
      'scenes ' + active.map(s => s.scene.key).join('+') + '   res x' + RES + '   canvas ' + g.canvas.width + 'x' + g.canvas.height,
      'objects ' + objs + '   bodies ' + bodies + '   heap ' + heap
    ])
  }

  update(time, delta) {
    if (!this.label.visible) return
    this.acc += delta
    if (this.acc > 250) { this.acc = 0; this.refresh() }
  }
}
