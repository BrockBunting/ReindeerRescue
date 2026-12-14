import Phaser from 'phaser'
import { generateLevel } from '../LevelGenerator'

export default class GameScene extends Phaser.Scene {
  constructor() {
    super({ key: 'GameScene' })
  }

  preload() {
    this.load.image('reindeer_idle', '/assets/reindeer_idle.png')
    this.load.image('reindeer_run', '/assets/reindeer_run.png')
    this.load.image('reindeer_jump', '/assets/reindeer_jump.png')
    this.load.image('present', '/assets/present.png')
    this.load.image('platform', '/assets/platform.png')
    this.load.image('enemy', '/assets/enemy.png')
    this.load.image('bg_night', '/assets/bg_night.jpg')
    this.load.image('bg_village', '/assets/bg_village.jpg')
    this.load.image('bg_aurora', '/assets/bg_aurora.jpg')

    // Optional music - place a free Christmas mp3 named bgm.mp3 in public/assets/
    this.load.audio('bgm', '/assets/bgm.mp3')
  }

  create() {
    this.levelNum = this.registry.get('level') || 1
    this.onPresentsUpdate = this.registry.get('onPresentsUpdate')
    this.onScoreUpdate = this.registry.get('onScoreUpdate')
    this.onLevelComplete = this.registry.get('onLevelComplete')
    this.onGameOver = this.registry.get('onGameOver')

    this.score = 0
    this.presentsCollected = 0
    this.isLevelComplete = false
    this.isGameOver = false
    this.lives = 3
    this.coyoteTime = 0
    this.jumpBuffer = 0

    const levelData = generateLevel(this.levelNum)
    this.worldWidth = levelData.worldWidth
    this.worldHeight = levelData.worldHeight
    this.bgTheme = levelData.bgTheme

    // Background with parallax (single clean layer sized to camera)
    const camWidth = 960
    const camHeight = 540
    this.bg = this.add.image(camWidth / 2, camHeight / 2, this.bgTheme)
      .setScrollFactor(0.3)
      .setDepth(-10)
      .setDisplaySize(camWidth * 1.2, camHeight * 1.2)
      .setOrigin(0.5, 0.5)

    // Platforms
    this.platforms = this.physics.add.staticGroup()
    levelData.platforms.forEach(plat => {
      const platform = this.platforms.create(plat.x, plat.y, 'platform')
      platform.setDisplaySize(plat.width, plat.height)
      platform.refreshBody()
      platform.setOrigin(0.5, 0.5)
    })

    // Player
    this.player = this.physics.add.sprite(levelData.startX, levelData.startY, 'reindeer_idle')
    this.player.setDisplaySize(55, 55)
    this.player.setBounce(0.05)
    this.player.body.setSize(36, 42)
    this.player.body.setOffset(10, 8)
    this.physics.add.collider(this.player, this.platforms)

    // Presents
    this.presents = this.physics.add.group()
    levelData.presents.forEach(pres => {
      const present = this.presents.create(pres.x, pres.y, 'present')
      present.setDisplaySize(36, 36)
      present.body.setAllowGravity(false)
    })
    this.totalPresents = levelData.presents.length
    this.physics.add.overlap(this.player, this.presents, this.collectPresent, null, this)

    // Enemies that patrol platforms
    this.enemies = this.physics.add.group()
    levelData.enemies.forEach(en => {
      const enemy = this.enemies.create(en.x, en.y, 'enemy')
      enemy.setDisplaySize(48, 48)
      enemy.setBounce(0)
      enemy.body.setAllowGravity(true)
      enemy.patrolSpeed = en.speed
      enemy.platformWidth = en.platformWidth
      enemy.direction = Math.random() > 0.5 ? 1 : -1
      enemy.startX = en.x
      enemy.minX = en.x - en.platformWidth / 2 + 20
      enemy.maxX = en.x + en.platformWidth / 2 - 20
      this.physics.add.collider(enemy, this.platforms)
    })
    this.physics.add.overlap(this.player, this.enemies, this.hitEnemy, null, this)

    // World & Camera
    this.physics.world.setBounds(0, 0, this.worldWidth, this.worldHeight + 300)
    this.cameras.main.setBounds(0, 0, this.worldWidth, this.worldHeight)
    this.cameras.main.startFollow(this.player, true, 0.1, 0.1)
    this.cameras.main.setDeadzone(80, 60)

    // Controls
    this.cursors = this.input.keyboard.createCursorKeys()
    this.wasd = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      space: Phaser.Input.Keyboard.KeyCodes.SPACE
    })

    // Music (graceful if file missing)
    if (this.cache.audio.exists('bgm')) {
      this.bgm = this.sound.add('bgm', { loop: true, volume: 0.3 })
      this.bgm.play()
    }

    this.updatePresentsUI()
    this.updateScoreUI()
  }

  collectPresent(player, present) {
    present.destroy()
    this.presentsCollected++
    this.score += 150 + this.levelNum * 15
    this.updatePresentsUI()
    this.updateScoreUI()

    if (this.presentsCollected >= this.totalPresents && !this.isLevelComplete) {
      this.isLevelComplete = true
      if (this.onLevelComplete) this.onLevelComplete()
    }
  }

  hitEnemy(player, enemy) {
    if (this.isGameOver || this.isLevelComplete) return
    // Stomp if falling on enemy
    if (player.body.velocity.y > 0 && player.y < enemy.y - 10) {
      enemy.destroy()
      player.setVelocityY(-300)
      this.score += 50
      this.updateScoreUI()
    } else {
      this.lives--
      if (this.lives <= 0) {
        this.isGameOver = true
        if (this.onGameOver) this.onGameOver()
      } else {
        // Knockback
        player.setVelocityX(player.x < enemy.x ? -200 : 200)
        player.setVelocityY(-200)
      }
    }
  }

  updatePresentsUI() {
    if (this.onPresentsUpdate) {
      this.onPresentsUpdate(this.presentsCollected, this.totalPresents)
    }
  }

  updateScoreUI() {
    if (this.onScoreUpdate) {
      this.onScoreUpdate(this.score)
    }
  }

  update() {
    if (this.isGameOver || this.isLevelComplete) return

    const left = this.cursors.left.isDown || this.wasd.left.isDown
    const right = this.cursors.right.isDown || this.wasd.right.isDown
    const jump = this.cursors.up.isDown || this.wasd.up.isDown || this.wasd.space.isDown

    if (left) {
      this.player.setVelocityX(-200)
      this.player.setFlipX(true)
      if (this.player.body.touching.down) this.player.setTexture('reindeer_run')
    } else if (right) {
      this.player.setVelocityX(200)
      this.player.setFlipX(false)
      if (this.player.body.touching.down) this.player.setTexture('reindeer_run')
    } else {
      this.player.setVelocityX(0)
      if (this.player.body.touching.down) this.player.setTexture('reindeer_idle')
    }

    const onGround = this.player.body.touching.down || this.player.body.blocked.down
    if (onGround) {
      this.coyoteTime = 120
    } else {
      this.coyoteTime = Math.max(0, this.coyoteTime - this.game.loop.delta)
    }

    if (jump) {
      this.jumpBuffer = 120
    } else {
      this.jumpBuffer = Math.max(0, this.jumpBuffer - this.game.loop.delta)
    }

    if (this.jumpBuffer > 0 && this.coyoteTime > 0) {
      this.player.setVelocityY(-460)
      this.player.setTexture('reindeer_jump')
      this.jumpBuffer = 0
      this.coyoteTime = 0
    } else if (!onGround) {
      this.player.setTexture('reindeer_jump')
    }

    // Enemy patrol
    this.enemies.getChildren().forEach(enemy => {
      if (!enemy.active) return
      enemy.setVelocityX(enemy.patrolSpeed * enemy.direction)
      if (enemy.x <= enemy.minX) enemy.direction = 1
      if (enemy.x >= enemy.maxX) enemy.direction = -1
      enemy.setFlipX(enemy.direction < 0)
    })

    // Fall off
    if (this.player.y > this.worldHeight + 40) {
      this.isGameOver = true
      if (this.onGameOver) this.onGameOver()
    }
  }

  shutdown() {
    if (this.bgm) this.bgm.stop()
  }
}
