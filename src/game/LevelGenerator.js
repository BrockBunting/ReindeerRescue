// Safer reachable procedural level generator
export function generateLevel(levelNum) {
  const worldWidth = 1300 + levelNum * 30
  const worldHeight = 600
  const platforms = []
  const presents = []
  const enemies = []

  const bgThemes = ['bg_night', 'bg_village', 'bg_aurora']
  const bgTheme = bgThemes[(levelNum - 1) % bgThemes.length]

  // Ground
  platforms.push({
    x: worldWidth / 2,
    y: worldHeight - 40,
    width: worldWidth,
    height: 80,
    isGround: true
  })

  // Conservative jump limits (run speed ~200, jump vy 460, g 800)
  const maxClimb = 90
  const baseMaxGap = 150

  let lastX = 100
  let lastY = worldHeight - 120
  let lastWidth = 200
  const numPlatforms = Math.min(4 + Math.floor(levelNum / 6), 15)

  for (let i = 0; i < numPlatforms; i++) {
    // Height change first
    const climb = (Math.random() - 0.35) * maxClimb
    let y = lastY + climb
    y = Math.max(160, Math.min(worldHeight - 170, y))

    // Reduce max gap when climbing
    const climbFactor = Math.max(0.5, 1 - Math.abs(climb) / maxClimb * 0.4)
    const gap = 70 + Math.random() * (baseMaxGap * climbFactor - 70)

    // Edge-to-edge gap
    const x = lastX + lastWidth / 2 + gap + 50 // next platform will be ~100 wide avg
    if (x > worldWidth - 100) break

    const width = 80 + Math.random() * 100
    const height = 22

    platforms.push({ x, y, width, height })

    if (Math.random() > 0.2) {
      presents.push({
        x: x,
        y: y - 46
      })
    }

    if (Math.random() > 0.7 && width > 90 && i > 1) {
      enemies.push({
        x: x,
        y: y - 30,
        platformWidth: width,
        speed: 30 + Math.random() * 25
      })
    }

    lastX = x
    lastY = y
    lastWidth = width
  }

  while (presents.length < 3) {
    const plat = platforms[platforms.length - 1]
    presents.push({ x: plat.x, y: plat.y - 46 })
  }

  return {
    platforms,
    presents,
    enemies,
    startX: 80,
    startY: worldHeight - 110,
    worldWidth,
    worldHeight,
    bgTheme
  }
}
