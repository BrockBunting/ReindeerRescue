import React, { useState } from 'react'
import PhaserGame from './game/PhaserGame.jsx'

function App() {
  const [gameStarted, setGameStarted] = useState(false)
  const [currentLevel, setCurrentLevel] = useState(1)
  const [score, setScore] = useState(0)
  const [presentsCollected, setPresentsCollected] = useState(0)
  const [totalPresents, setTotalPresents] = useState(0)
  const [gameOver, setGameOver] = useState(false)
  const [levelComplete, setLevelComplete] = useState(false)
  const [showLegend, setShowLegend] = useState(true)
  const [maxLevel] = useState(100)

  const startGame = (level = 1) => {
    setCurrentLevel(level)
    setScore(0)
    setPresentsCollected(0)
    setGameOver(false)
    setLevelComplete(false)
    setShowLegend(true)
    setGameStarted(true)
  }

  const nextLevel = () => {
    if (currentLevel < maxLevel) {
      setCurrentLevel(prev => prev + 1)
      setLevelComplete(false)
      setPresentsCollected(0)
      setShowLegend(false)
    } else {
      setGameStarted(false)
    }
  }

  const restartLevel = () => {
    setGameOver(false)
    setLevelComplete(false)
    setPresentsCollected(0)
  }

  if (!gameStarted) {
    return (
      <div style={{
        textAlign: 'center',
        background: 'linear-gradient(180deg, #0a1628 0%, #1a3a5c 100%)',
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '20px',
        color: 'white'
      }}>
        <h1 style={{ fontSize: '3.5rem', color: '#ffd700', textShadow: '0 0 20px #ffd700', marginBottom: '10px' }}>
          🦌 Reindeer Rescue
        </h1>
        <h2 style={{ fontSize: '1.5rem', marginBottom: '20px' }}>
          Collect the presents that fell from Santa's sleigh!
        </h2>
        <p style={{ fontSize: '1.1rem', maxWidth: '650px', marginBottom: '30px', lineHeight: '1.6' }}>
          Guide the reindeer through 100 procedurally generated Christmas levels. Jump, collect presents, avoid or stomp snowman enemies, and save Christmas!
        </p>
        <button
          onClick={() => startGame(1)}
          style={{
            padding: '15px 40px',
            fontSize: '1.5rem',
            background: '#c41e3a',
            color: 'white',
            border: 'none',
            borderRadius: '10px',
            cursor: 'pointer',
            boxShadow: '0 4px 15px rgba(196, 30, 58, 0.5)',
            marginBottom: '20px'
          }}
        >
          Start Adventure
        </button>
        <div>
          <p>Or jump to a level:</p>
          <select
            onChange={(e) => startGame(parseInt(e.target.value))}
            style={{ padding: '8px', fontSize: '1rem', marginTop: '10px' }}
          >
            {Array.from({ length: maxLevel }, (_, i) => (
              <option key={i + 1} value={i + 1}>Level {i + 1}</option>
            ))}
          </select>
        </div>
      </div>
    )
  }

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative', background: '#000' }}>
      <PhaserGame
        key={currentLevel + '-' + (gameOver ? 'over' : 'playing')}
        level={currentLevel}
        onPresentsUpdate={(collected, total) => {
          setPresentsCollected(collected)
          setTotalPresents(total)
        }}
        onScoreUpdate={setScore}
        onLevelComplete={() => setLevelComplete(true)}
        onGameOver={() => setGameOver(true)}
        onRestart={restartLevel}
      />

      {/* HUD */}
      <div style={{
        position: 'absolute',
        top: 10,
        left: 10,
        background: 'rgba(0,0,0,0.7)',
        padding: '10px 15px',
        borderRadius: '8px',
        fontSize: '1.1rem',
        pointerEvents: 'none',
        color: 'white',
        zIndex: 5
      }}>
        <div>Level: {currentLevel} / 100</div>
        <div>Presents: {presentsCollected} / {totalPresents}</div>
        <div>Score: {score}</div>
      </div>

      {/* Controls Legend */}
      {showLegend && (
        <div style={{
          position: 'absolute',
          bottom: 15,
          left: 15,
          background: 'rgba(0,0,0,0.75)',
          padding: '12px 16px',
          borderRadius: '10px',
          fontSize: '0.95rem',
          color: 'white',
          zIndex: 5,
          maxWidth: '280px',
          lineHeight: '1.5'
        }}>
          <strong>Controls</strong><br />
          ← → or A D : Move<br />
          ↑ / W / Space : Jump<br />
          Collect all presents to finish<br />
          Stomp enemies from above<br />
          <button
            onClick={() => setShowLegend(false)}
            style={{ marginTop: '8px', padding: '4px 10px', background: '#555', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
          >
            Hide
          </button>
        </div>
      )}
      {!showLegend && (
        <button
          onClick={() => setShowLegend(true)}
          style={{
            position: 'absolute',
            bottom: 15,
            left: 15,
            padding: '6px 12px',
            background: 'rgba(0,0,0,0.6)',
            color: 'white',
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer',
            zIndex: 5
          }}
        >
          Show Controls
        </button>
      )}

      {levelComplete && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'rgba(0,100,0,0.92)',
          padding: '30px',
          borderRadius: '15px',
          textAlign: 'center',
          zIndex: 10,
          color: 'white'
        }}>
          <h2>Level {currentLevel} Complete!</h2>
          <p>All presents collected! Score: {score}</p>
          {currentLevel < maxLevel ? (
            <button
              onClick={nextLevel}
              style={{ padding: '10px 30px', fontSize: '1.2rem', background: '#28a745', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', margin: '10px' }}
            >
              Next Level
            </button>
          ) : (
            <p>You saved Christmas! All 100 levels complete!</p>
          )}
          <button
            onClick={() => setGameStarted(false)}
            style={{ padding: '10px 20px', fontSize: '1rem', background: '#6c757d', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', margin: '10px' }}
          >
            Main Menu
          </button>
        </div>
      )}

      {gameOver && !levelComplete && (
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'rgba(150,0,0,0.92)',
          padding: '30px',
          borderRadius: '15px',
          textAlign: 'center',
          zIndex: 10,
          color: 'white'
        }}>
          <h2>Oh no! You fell or were hit!</h2>
          <button
            onClick={restartLevel}
            style={{ padding: '10px 30px', fontSize: '1.2rem', background: '#ffc107', color: 'black', border: 'none', borderRadius: '8px', cursor: 'pointer', margin: '10px' }}
          >
            Retry Level
          </button>
          <button
            onClick={() => setGameStarted(false)}
            style={{ padding: '10px 20px', fontSize: '1rem', background: '#6c757d', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', margin: '10px' }}
          >
            Main Menu
          </button>
        </div>
      )}
    </div>
  )
}

export default App
