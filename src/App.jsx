import React, { useEffect, useRef, useState } from 'react'

// React only hosts ONE Phaser game. All menus, HUD and overlays live inside Phaser scenes.
// Phaser itself is dynamically imported so the first paint (and the React shell) stay tiny.
function App() {
  const hostRef = useRef(null)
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
      }
    }
  }, [])

  return (
    <>
      <div id="game" ref={hostRef} aria-label="Reindeer Rescue game" role="application">
        {error ? <p className="boot-msg">{error}</p> : !ready && <p className="boot-msg">Loading Reindeer Rescue…</p>}
      </div>
      <div id="rotate-hint" aria-hidden="true">Tip: rotate your device to landscape for the best view</div>
    </>
  )
}

export default App
