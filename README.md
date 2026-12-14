# Reindeer Rescue - Browser Platformer

A Christmas-themed 2D platformer. Control a reindeer collecting presents that fell from Santa's sleigh across 100 procedurally generated levels.

## Features
- Reindeer player with idle/run/jump sprites (transparent PNGs)
- Collectible presents
- Snowman enemies that patrol platforms (stomp them from above!)
- 100 unique procedural levels with increasing difficulty
- Different Christmas backgrounds per level (night, village, aurora) with parallax
- Controls legend overlay
- Score, lives, and progression
- Optional background music (see below)

## How to Run
1. Node.js 18+ required
2. In the project folder:
   ```bash
   npm install
   npm start
   ```
3. Opens at http://localhost:3000

## Controls
- Arrow keys or A/D to move
- Up / W / Space to jump
- Collect all presents to complete the level
- Jump on enemies to stomp them
- Don't fall off the bottom

## Music
The game looks for `/assets/bgm.mp3`. To add free Christmas music:
- Download a royalty-free track (e.g. from Pixabay, Freesound, or archive.org public domain carols)
- Rename it to `bgm.mp3` and place it in `public/assets/`
- Restart the game

## Project Structure
- `src/App.jsx` — React UI, menus, legend, overlays
- `src/game/PhaserGame.jsx` — Phaser wrapper
- `src/game/scenes/GameScene.js` — Gameplay, physics, enemies, parallax
- `src/game/LevelGenerator.js` — Procedural levels + background themes
- `public/assets/` — Sprites and backgrounds

Assets cleaned up with transparent PNGs for characters and objects. Backgrounds cycle procedurally.

Enjoy!
