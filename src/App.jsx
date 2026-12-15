import React, { useEffect, useRef, useState } from 'react'

// React only hosts ONE Phaser game. All menus, HUD and overlays live inside Phaser scenes.
// Phaser itself is dynamically imported so the first paint (and the React shell) stay tiny.
function App() {
  const hostRef = useRef(null)
  const gameRef = useRef(null)
  const [error, setError] = useState(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    let game = null
    // StrictMode mounts, unmounts and re-mounts effects in dev: the `cancelled` flag guarantees that
    // the throw-away first mount never creates a game, so there is never more than one instance.
    import('./game/createGame.js')
      .then(({ createGame }) => {
        if (cancelled || !hostRef.current) return
        game = createGame(hostRef.current)
        gameRef.current = game // used only by the portrait prompt to pause the level
        if (game.isBooted) setReady(true)
        else game.events.once('ready', () => { if (!cancelled) setReady(true) })
      })
      .catch(err => {
        console.error(err)
        if (!cancelled) setError('Sorry, the game failed to load. Please refresh the page.')
      })
    return () => {
      cancelled = true
      if (game) {
        game.destroy(true)
        game = null
        gameRef.current = null
      }
    }
  }, [])

  // portrait phones: the 16:9 canvas would be 390x219, so a full-screen rotate prompt covers it and the running level pauses
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait) and (max-width: 700px)')
    const onChange = () => {
      if (!mq.matches) return
      const g = gameRef.current
      const gs = g && g.scene.getScene('Game')
      if (gs && g.scene.isActive('Game') && gs.pauseGame) gs.pauseGame()
    }
    mq.addEventListener('change', onChange)
    const lock = () => { try { window.screen.orientation.lock('landscape').catch(() => {}) } catch (e) { /* not supported */ } }
    window.addEventListener('pointerdown', lock, { once: true })
    return () => { mq.removeEventListener('change', onChange); window.removeEventListener('pointerdown', lock) }
  }, [])

  return (
    <>
      <div id="game" ref={hostRef} aria-label="Reindeer Rescue game" role="application">
        {error ? <p className="boot-msg">{error}</p> : !ready && <p className="boot-msg">Loading Reindeer Rescue…</p>}
      </div>
      <div id="rotate-hint" role="alert">
        <div className="rotate-icon" aria-hidden="true">↻</div>
        <p>Please rotate your device to landscape to play</p>
      </div>
    </>
  )
}

export default App
