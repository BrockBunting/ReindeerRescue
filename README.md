# Reindeer Rescue

A Christmas platformer for the browser. Guide the reindeer through **25 procedurally generated levels**, collect every present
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
| Gamepad | left stick / D-pad move, A jump, Start pause; menus: D-pad/stick, A select, B back | - |
| Debug overlay | F3 or ` (backquote): FPS, frame time, resolution scale, objects, bodies, heap | - |

Menus work with keyboard (arrows/WASD, Enter/Space, Esc), gamepad and pointer; the focused row has a white focus ring and markers.
**Reduced motion** (Title and Pause menus) turns off screen shake, the hit flash, fades, squash tweens, bobbing presents, the title drift and confetti;
it defaults to the OS `prefers-reduced-motion` setting and the menu choice is saved.

Collect all presents to finish a level. Jump on a snowman to stomp it (+50); touching one from the side costs a heart
(3 hearts per level, 1.5 s of invulnerability afterwards). Falling off the world also costs a heart and respawns you at the start.

## Game flow

Boot/Preload (loading bar) -> Title (Play / Continue, level select up to your highest unlocked level, sound) -> Game
<-> Pause (resume, restart, sound, quit) -> Level Complete (stats, next level) or Game Over (try again, title) -> Win screen after level 25.

Progress (highest unlocked level, best score, mute) is stored in `localStorage` under `reindeer-rescue:save:v1` and is wrapped in
try/catch, so private mode or blocked storage just means nothing is saved.

## Project layout

```
src/main.jsx, App.jsx        React shell: mounts exactly one Phaser game (lazy import, StrictMode safe)
src/game/res.js              render-resolution scale RES (1-3) chosen from devicePixelRatio / screen size; ?res=N overrides
src/game/fx.js, parallax.js, settings.js, input.js   game feel (squash/dust/shake), 3-layer parallax, reduced motion, gamepad reader
src/game/createGame.js       Phaser config: logical 960x540 rendered at RES x (sharp on hi-DPI), Scale.FIT + CENTER_BOTH, Arcade physics, scene list
src/game/physics.js          gravity / jump / run constants + reach maths (shared by game, generator, verification)
src/game/LevelGenerator.js   deterministic seeded level generator for the classic chain (generateClassic)
src/game/levels.js           generateLevel(n): the 25-level campaign entry point (seeds from levelSeeds.js, re-seeds on verifier failure)
src/game/CampaignLevels.js, levelPlan.js, levelKit.js   bands A-H: per-level hazard plan, builders (classic / vertical / cave), shared layout helpers
src/game/hazards.js, hazardSystem.js   hazard rules as pure functions of time (rotators, pushers, throwers, moving platforms) + the Phaser side
src/game/reachSim.js, verifyLevel.js   frame-accurate jump simulator + the level verifier (shared by the scripts and the game)
src/game/v3art.js            designer art v3 (hazard atlas, cave tiles, one-way ledges...) loaded per level group, with generated fallbacks
src/game/scenes/GameScene.js damage(source, opts) is THE ONLY place a heart is lost (see docs/DESIGN_PLAN_v6.md section 2.7)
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
* `npm run verify:levels` builds all 25 campaign levels (bands A-H) and simulates every jump frame by frame (needs >= 20 px of spare gap and >= 15 px of spare height),
  with one-way ledges, moving platforms, hazard timing (>= 20 % safe start times past each rotator / pusher / thrower), a soft-lock check and a blind-run check
  (survivable with 3 hearts). `--fix` re-seeds failing levels (writes levelSeeds.js).
* Damage: rotators, snowballs, snowmen (not stomped) and pits each cost exactly 1 heart with a shared 1.5 s invulnerability; pushers only push (pit = 1 heart). Table: DESIGN_PLAN_v6.md section 2.7.
* Debug: `/?debug&lvl=N` starts campaign level N (never saved); `/?debug&test=N` opens a prototype level.

## Testing

```bash
npm run verify:levels     # pure node: all 25 levels reachable, presents/enemies placed correctly
npm run dev &             # (or build + preview) then, with Chrome installed (CHROME=/path if not /usr/bin/google-chrome):
npm run qa                # headless Chromium: flow, input, pause, save, soak test, resize, touch, console must be clean + screenshots
npm run qa:reach          # replays every platform jump + every present's route of all 25 levels inside the real Phaser engine
npm run qa:v6-levels      # all 25 levels in the engine: hazards present, art loaded, one screenshot per band (QA_RES=3 also checks the 50 MB texture budget)
npm run qa:damage         # every damage source triggers exactly 1 heart in the engine, i-frames block a second hit, pusher = 0, pit always 1, Game Over
npm run qa:missing-assets # every asset 404s: game must still run
npm run qa:hidpi          # backing-store size / 16:9 at 1x, 2x, 3x device pixel ratios and a phone viewport
npm run qa:a11y           # keyboard + (injected fake) gamepad menu navigation, reduced-motion toggle, F3 overlay
```
Screenshots go to `/workspace/screenshots-v5` (pass 2 set: `/workspace/screenshots-v5/pass2`) (override with `OUT=...`; target with `BASE_URL=...`). The QA scripts use the
`?debug` URL flag, which exposes the game as `window.__rr`.

## QA checklist (manual, before a release)

- [ ] `npm run build` succeeds, `npm run preview` loads with an empty console (no errors or warnings), first paint is quick
- [ ] Loading bar shows, then the title screen; music starts after the first click/key, never twice
- [ ] Play -> level 1: reindeer stands on the ground, run/jump feel right, presents sit on platforms and are collected on touch
- [ ] Snowmen patrol back and forth without leaving their platform; stomping works; side hits cost a heart and flash
- [ ] Pause with Esc and P: resume, restart level, sound toggle and quit to title all work; the game does not move while paused
- [ ] Finish a level: stats screen, Next level works, level 2 is then selectable on the title screen (reload the page to check saving)
- [ ] Lose all hearts: Game Over, Try again and Quit to title work
- [ ] Jump to level 25 (title level select) and finish it: win screen. Old saves with a higher level load clamped to 25
- [ ] Mute on the title screen, reload: still muted
- [ ] Resize the window / rotate a phone: canvas stays 16:9 and centred, background never stretches, controls readable
- [ ] On a touch device: on-screen buttons work with two fingers (run + jump)
- [ ] Switch tabs and come back: game auto-paused, no huge time jump
- [ ] Play 10 levels in a row (and restart ~20 times): no slowdown, no growing memory
- [ ] Gamepad (real hardware): menus navigate with D-pad/stick, A selects, B backs out; in game stick moves, A jumps, Start pauses
- [ ] Open on a retina / 4K display: text and sprites are crisp (not blurry); F3 shows the canvas size and res x2/x3
- [ ] Toggle Reduced motion: no shake/flash/fades; setting survives a reload
- [ ] Delete `public/assets/bgm.ogg` and `bgm.mp3` (or any png): the game still starts, with placeholder art / silence

## Known limits

* The logical canvas is 960x540 but is rendered at up to 3x resolution on hi-DPI screens (RES). Painted art is still limited by the source image resolution.
* Parallax is 3 layers built from the one background picture (far picture, mid strip, procedural pines); separate layered art would look better.
* Gamepad support is verified with an injected fake pad only; please try real hardware (see the checklist).
* Audio is silent until the first click/tap/key (browser autoplay rule); the title screen click satisfies it.

### v6 prototype levels (dev only)

`/?debug&test=1` … `/?debug&test=6` open the hazard / vertical / ice-cave prototypes (never saved, not part of the 25 levels). Design: `docs/DESIGN_PLAN_v6.md`.

```
npm run verify:test-levels   # reachability + hazard timing + soft-lock check for the six test levels
npm run qa:v6                # drives every mechanic in headless Chrome (dev server), writes screenshots to V6_OUT (default /workspace/screenshots-v5/v6-proto)
```
