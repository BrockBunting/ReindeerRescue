# Reindeer Rescue

A Christmas platformer for the browser. Guide the reindeer through **100 procedurally generated levels**, collect every present
that fell from Santa's sleigh, stomp (or dodge) the patrolling snowmen, and save Christmas.

Built with **Phaser 3** (game) + **React 18** (thin host) + **Vite 5**.

## Run, build, deploy

Requires Node 18+.

```bash
npm install
npm start            # dev server on http://localhost:3000 (hot reload)
npm run build        # production build into dist/
npm run preview      # serve dist/ on http://localhost:4173 to smoke-test the real build
```

**Deploy:** `dist/` is a fully static site and is built with a relative base (`./`), so it works from any URL or sub-path.
* *itch.io*: zip the **contents** of `dist/` (index.html at the zip root) and upload as an HTML5 game.
* *GitHub Pages / Netlify / Cloudflare Pages / S3*: publish `dist/`. No server rules are needed (there is no client-side routing).
* Cache `dist/assets/*` aggressively (file names are content hashed); keep `index.html` short-lived.
* Typical payload: ~2 MB of art/audio plus ~0.4 MB gzip of JavaScript (Phaser is its own lazily loaded chunk, so the page paints before it arrives).

## Controls

| Action | Keys | Touch |
|---|---|---|
| Move | Arrow keys or A / D | on-screen < > buttons |
| Jump | Up / W / Space | on-screen ^ button |
| Pause | Esc or P | II button (top right) |
| Mute | M (also on the title and pause menus) | menu toggle |

Collect all presents to finish a level. Jump on a snowman to stomp it (+50); touching one from the side costs a heart
(3 hearts per level, 1.5 s of invulnerability afterwards). Falling off the world also costs a heart and respawns you at the start.

## Game flow

Boot/Preload (loading bar) -> Title (Play / Continue, level select up to your highest unlocked level, sound) -> Game
<-> Pause (resume, restart, sound, quit) -> Level Complete (stats, next level) or Game Over (try again, title) -> Win screen after level 100.

Progress (highest unlocked level, best score, mute) is stored in `localStorage` under `reindeer-rescue:save:v1` and is wrapped in
try/catch, so private mode or blocked storage just means nothing is saved.

## Project layout

```
src/main.jsx, App.jsx        React shell: mounts exactly one Phaser game (lazy import, StrictMode safe)
src/game/createGame.js       Phaser config: fixed 960x540, Scale.FIT + CENTER_BOTH, Arcade physics, scene list
src/game/physics.js          gravity / jump / run constants + reach maths (shared by game, generator, verification)
src/game/LevelGenerator.js   deterministic seeded level generator (level N is always the same level)
src/game/assets.js           THE asset manifest: keys, paths, fallbacks, texture normalisation (see ASSETS.md)
src/game/audio.js            AudioManager: persistent mute, single music loop, synthesised SFX
src/game/storage.js          safe localStorage save data
src/game/ui.js               shared UI helpers (text, menu, snow, cover-fit images)
src/game/scenes/             Boot, Title, Game, Pause, LevelComplete, GameOver, Win
scripts/                     level verification, QA bots, bgm generator
public/assets/               art and audio
```

## Physics and level design (numbers)

Gravity 800 px/s^2, jump speed 460 px/s, run speed 200 px/s, coyote time 120 ms, jump buffer 120 ms.

* max jump height: 132.3 px analytic, **128.4 px** frame-stepped (what you get in game)
* airtime on level ground 1.15 s => horizontal reach 230 px
* generator limits: climb <= 85 px (64% of max height), edge gap <= 60-80% of the reach for that climb (never more than 175 px),
  platform widths 80-180 px are taken into account when placing the next platform
* `npm run verify:levels` regenerates all 100 levels and simulates every jump frame by frame (needs >= 20 px of spare gap and >= 15 px of spare height)

## Testing

```bash
npm run verify:levels     # pure node: all 100 levels reachable, presents/enemies placed correctly
npm run dev &             # (or build + preview) then, with Chrome installed (CHROME=/path if not /usr/bin/google-chrome):
npm run qa                # headless Chromium: flow, input, pause, save, soak test, resize, touch, console must be clean + screenshots
npm run qa:reach          # replays all ~1,250 platform jumps + every present inside the real Phaser engine
npm run qa:missing-assets # every asset 404s: game must still run
```
Screenshots go to `/workspace/screenshots-v5` (override with `OUT=...`; target with `BASE_URL=...`). The QA scripts use the
`?debug` URL flag, which exposes the game as `window.__rr`.

## QA checklist (manual, before a release)

- [ ] `npm run build` succeeds, `npm run preview` loads with an empty console (no errors or warnings), first paint is quick
- [ ] Loading bar shows, then the title screen; music starts after the first click/key, never twice
- [ ] Play -> level 1: reindeer stands on the ground, run/jump feel right, presents sit on platforms and are collected on touch
- [ ] Snowmen patrol back and forth without leaving their platform; stomping works; side hits cost a heart and flash
- [ ] Pause with Esc and P: resume, restart level, sound toggle and quit to title all work; the game does not move while paused
- [ ] Finish a level: stats screen, Next level works, level 2 is then selectable on the title screen (reload the page to check saving)
- [ ] Lose all hearts: Game Over, Try again and Quit to title work
- [ ] Jump to level 100 (title level select) and finish it: win screen
- [ ] Mute on the title screen, reload: still muted
- [ ] Resize the window / rotate a phone: canvas stays 16:9 and centred, background never stretches, controls readable
- [ ] On a touch device: on-screen buttons work with two fingers (run + jump)
- [ ] Switch tabs and come back: game auto-paused, no huge time jump
- [ ] Play 10 levels in a row (and restart ~20 times): no slowdown, no growing memory
- [ ] Delete `public/assets/bgm.mp3` (or any png): the game still starts, with placeholder art / silence

## Known limits

* The canvas is a fixed 960x540 scaled with CSS (smooth, painted art, so no pixel-art mode); on very large or high-DPI screens it is slightly soft.
* Level backgrounds are single mirrored parallax layers; a multi-layer parallax needs extra art.
* Audio is silent until the first click/tap/key (browser autoplay rule); the title screen click satisfies it.
