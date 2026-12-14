import Phaser from 'phaser'
import { GRAVITY } from './physics.js'
import { W, H } from './ui.js'
import { chooseRes, setRes, RES } from './res.js'
import BootScene from './scenes/BootScene.js'
import TitleScene from './scenes/TitleScene.js'
import GameScene from './scenes/GameScene.js'
import PauseScene from './scenes/PauseScene.js'
import LevelCompleteScene from './scenes/LevelCompleteScene.js'
import GameOverScene from './scenes/GameOverScene.js'
import WinScene from './scenes/WinScene.js'
import DebugScene from './scenes/DebugScene.js'

// Logical resolution 960x540 (16:9), rendered at RES x (see res.js). Scale.FIT letterboxes it into any window and
// keeps it centred; all UI is drawn in this coordinate space so nothing ever stretches.
export function createGame(parent) {
  setRes(chooseRes())
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: W * RES,
    height: H * RES,
    backgroundColor: '#0a1628',
    banner: false,
    disableContextMenu: true,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: W * RES,
      height: H * RES
    },
    fps: { target: 60, smoothStep: false },
    physics: {
      default: 'arcade',
      arcade: { gravity: { y: GRAVITY }, fps: 60, fixedStep: true, debug: false }
    },
    input: { activePointers: 3, gamepad: true },
    render: { antialias: true, powerPreference: 'high-performance' },
    scene: [BootScene, TitleScene, GameScene, PauseScene, LevelCompleteScene, GameOverScene, WinScene, DebugScene]
  })

  // Test hook for QA / automated screenshots: open the page with ?debug
  if (typeof window !== 'undefined' && /[?&]debug\b/.test(window.location.search)) window.__rr = game
  return game
}
