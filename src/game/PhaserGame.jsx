import React, { useEffect, useRef } from 'react'
import Phaser from 'phaser'
import GameScene from './scenes/GameScene'

const PhaserGame = ({ level, onPresentsUpdate, onScoreUpdate, onLevelComplete, onGameOver, onRestart }) => {
  const gameRef = useRef(null)
  const phaserGame = useRef(null)

  useEffect(() => {
    if (phaserGame.current) {
      phaserGame.current.destroy(true)
    }

    const config = {
      type: Phaser.AUTO,
      width: 960,
      height: 540,
      parent: gameRef.current,
      backgroundColor: '#1a3a5c',
      physics: {
        default: 'arcade',
        arcade: {
          gravity: { y: 800 },
          debug: false
        }
      },
      scene: [GameScene],
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
      }
    }

    phaserGame.current = new Phaser.Game(config)

    // Pass props to scene via registry or data
    phaserGame.current.registry.set('level', level)
    phaserGame.current.registry.set('onPresentsUpdate', onPresentsUpdate)
    phaserGame.current.registry.set('onScoreUpdate', onScoreUpdate)
    phaserGame.current.registry.set('onLevelComplete', onLevelComplete)
    phaserGame.current.registry.set('onGameOver', onGameOver)

    return () => {
      if (phaserGame.current) {
        phaserGame.current.destroy(true)
        phaserGame.current = null
      }
    }
  }, [level])

  return <div ref={gameRef} style={{ width: '100%', height: '100%' }} />
}

export default PhaserGame
