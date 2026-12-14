# Reindeer Rescue — Design Plan v6 (hazards, vertical levels, ice caves)

Status: **rolled out into all 25 campaign levels (bands A–H) and QA'd; damage rules unified (§2.7).** Branch `dash/v5-fixes`. The six prototype levels are reachable only in a debug session (campaign level N: /?debug&lvl=N):
`/?debug&test=1` … `/?debug&test=6` (add `&res=2` etc. as usual). They never touch the save file.

| # | Prototype level | Size (gp) | What it shows |
|---|---|---|---|
| T1 | Rotator Row | 2400×600 | 4 rotators over pits/ledges, floating present |
| T2 | Pusher Alley | 2400×600 | 3 pushers (one on a ledge, one beside a pit), patrol snowman, lantern |
| T3 | Snowball Yard | 2200×600 | 3 throwers at different heights + patrol |
| T4 | Hazard Mix | 2600×600 | 2 rotators, 2 pushers, 2 throwers, high/off-path/floating/hazard-timed presents |
| T5 | Vertical Climb | 1920×1080 | 14-ledge zig-zag, 1 of each hazard, 2 checkpoints, pit |
| T6 | Ice Cave Descent | 2880×1620 | surface → shaft → cave floor with pit → climb out, 68 % of the area underground |

Code map: `src/game/hazards.js` (all rules as pure functions of time) · `hazardSystem.js` (sprites, pools, hit tests, sfx) · `reachSim.js` (verifier physics) ·
`TestLevels.js` (levels) · `v3art.js` (designer art v3 → runtime textures, fallbacks) · `scripts/verify-test-levels.mjs`, `scripts/qa-v6-proto.mjs`.

Units: gp = game pixel in the 960×540 logical space (the camera zoom renders it at RES× texture density). Times in seconds. Player body 28×44, gravity 800, jump 460, run 200, ≈128 gp max jump height, fixed 60 fps step.

## 1. Principles

1. **Hazards are pure functions of time** (`rotatorAngle(r,t)`, `pusherState(p,t)`, `aimThrow`…). The game and the verifier import the same file, so what is proven reachable is what is played. The hazard clock is `scene.gameTime/1000` (stops when paused).
2. **Everything is telegraphed** (shake, lamp, wind-up pose, "!" bubble, sound) and **nothing kills outright**. Every damage source costs exactly **1 heart** through one function (+1.5 s shared invulnerability, §2.7): rotators, snowballs, snowmen, pits and (planned) icicles. Pushers only shove you; the pit they push you into is what costs the heart.
3. **Every route has slack**: a hazard-timed jump must be makeable from ≥ 20 % of all start times (verifier).
4. **Taught before tested** (§4). The first time a hazard appears it is on a wide, pit-free floor with a free present next to it.
5. **Art is optional**: every runtime texture has a generated placeholder; designer art v3 replaces it when the files load (§8).

## 2. Mechanics (exact numbers)

### 2.1 Rotator
- Hub (40×40 art) on a floor mount + 16 gp posts, arm of **3–5 segments × 32 gp = 96–160 gp**, tip piece 40×40 at the end.
- Speed **60–140 °/s**, direction ±1 (alternate between neighbouring rotators), `angle0` phase offset per rotator.
- Hit test (manual, no physics bodies): distance from the arm centre line (hub → tip) to the player's body box **< 8 gp** (art half-thickness 10) or distance from the tip point to the box **< 14 gp**. The hub itself is safe.
- Knock: velocity = tangent of the swing at the contact point × clamp(|ω|·r, **240…420** px/s) + **140** px/s outward + **120** px/s up; controls locked **260 ms**; **600 ms** cooldown per rotator (it only throttles the knock + sound, it never gates the heart). **Arm or tip: 1 heart** through the shared damage function (§2.7): hit flash, shake, **1.5 s** shared invulnerability, so one sweep cannot take several hearts. While invulnerable the arm still knocks you but costs nothing. The hub is safe.
- Hit: 'hit' sfx, shake 180 ms / 0.007, flash; a contact during invulnerability only gets the 90 ms / 0.004 shake, dust puff and "bump" sfx.

### 2.2 Pusher
- 48×48 base on a platform, shaft of 16 gp segments (stroke **64–128 gp**, multiples of 16), head plate **24×48**.
- Phases: rest → **wind-up 0.4 s** (head/base shake ±1 gp at 30 Hz, lamp on, "tell" sfx within 520 gp) → **extend 0.25 s** → **hold 0.8 s** → **retract 0.6 s**; active 2.05 s + rest 0.35–0.95 s ⇒ **cycle 2.4–3.0 s** (per-pusher `cycle` and `phase`).
- A closed pusher (base + resting head) is a static solid. The head pushes **only while extending or holding, never while retracting**: the player is moved flush to the plate face (clamped against walls) and keeps **360 px/s** for **220 ms** (controls locked). Push-only, no damage; a shove off a ledge into a pit costs the usual heart + respawn.
- Left-facing pusher = flipX of the right one.

### 2.3 Snowball thrower (stompable snowman)
- Senses the player within **420 × 220 gp** and only throws when a ballistic solution exists. Wind-up **0.5–0.7 s** (default 0.6): arm back, art tell frame, red "!" bubble, "tell" sfx; then throw ("throw" sfx), 0.28 s recovery.
- Ball: 16 gp art, **hit circle r = 6 gp**, speed **220–300 gp/s** (by difficulty), gravity **240 gp/s²** (§7 Q4), aimed with **0.6 lead** on the player's horizontal velocity (second pass uses the flight time), flatter of the two solutions. Spawns at (+22.5, −23.3) from the snowman's feet (art throw frame 3).
- Cooldown **3.6 s → 2.0 s** with difficulty (`throwCooldown(d)`), pool of **6** balls, lifetime 4 s, splat on platforms/ground (ground splat) or the player (hit splat).
- Hit: **1 heart**, knockback (240, −220) for 260 ms away from the ball, 1.5 s invulnerability (existing). Snowman can be stomped like any enemy.

### 2.7 Damage table (one function: GameScene.damage)

All heart loss goes through **GameScene.damage(source, opts)** (src/game/scenes/GameScene.js; hazards call it, nothing else touches lives): 1 heart, hit sfx, flash + shake, knockback (when the source has one), one **shared 1.5 s invulnerability** (blink), 0 hearts → Game Over. Non-pit sources are ignored while invulnerable (a physical knock still applies). **Stomping an enemy from above never reaches it.**

| Source | Heart? | Knockback | Notes / how it is verified |
|---|---|---|---|
| Rotator arm / tip | **1** | 240–420 px/s tangent + 140 out + 120 up, 260 ms | per-rotator 600 ms cooldown only throttles knock/sound. Verifier: rotator contact = unsafe timing, ≥ 20 % safe per move, blind run ≤ 2 expected hits. QA: qa:damage, qa:v6, qa:v6-levels |
| Snowball | **1** | (±240, −220), 260 ms | verifier: throw-safe ≥ 20 % per move, blind run ≤ 2 hits; QA: qa:damage, qa:v6 |
| Snowman touch (patrol or thrower), not stomped | **1** | (±240, −240), 260 ms | stomping is safe and removes the snowman; QA: qa:damage (touch, second touch blocked, stomp = 0) |
| Pusher head | **no damage (push only; pit = 1 heart)** | the shove itself | the head costs 0 hearts and grants no invulnerability. Verifier is conservative: head contact counts as unsafe timing (a shove may end in a pit). QA: qa:damage, qa:v6 |
| Pit / kill plane | **1, always** | respawn at last checkpoint/start with fresh 1.5 s invulnerability | no free falls: charged even while invulnerable. A hit whose knockback ends in a pit before landing is **one incident** (no double charge). Verifier: jumps simulated against killY, no required move needs a pit. QA: qa:damage |
| Icicle | **1** (planned) | (±120, −220) | **runtime not built** (art only in the atlas); damage('icicle') exists and is tested, the trigger/fall logic (Q5) is not implemented |

Edge cases covered by qa:damage: a second hit inside the i-frames costs 0; respawn is invulnerable; a fall after landing costs a further heart; 1 heart + hit → Game Over.

### 2.4 Checkpoints and kill planes
- Lantern checkpoints (24×48): touching one lights it (flame anim 4 frames @ 8 fps, additive glow, "Checkpoint" popup) and sets the respawn at (x, y−40).
- `killY` = worldHeight + 40 (levels with pits). Falling past it costs exactly 1 heart (even while invulnerable) and respawns at the last checkpoint (or the start) with the camera re-centred; enemies that fall are removed; world bounds extend 400 gp below.

### 2.5 Harder presents (all verified reachable)
Tiers: **P0** on the path · **P1** off-path (one extra jump) · **P2** high ledge (rise ≤ 80 per step, reached by an extra ledge chain) · **P3** behind a hazard (needs a hazard-timed jump or window) · **P4** floating mid-air (reached by a traced jump path, never in a pit).

### 2.6 Vertical / underground layout rules
- World **1,080–2,160 tall**, **1,920–3,840 wide**; surface line at y = 420 for cave levels, rock lid 100 thick, `killY` below the cave floor.
- Build on a **32 gp grid** (cave tiles are 32 gp = 64 tex px); rock masses ≥ **2 tiles thick**; slabs are autotiled from the cave tile set (`pickTile` recipe from the spec). Outside the level counts as solid.
- Shafts **240 gp wide**; ledges **96–140 wide**, step height **48–80** (rise and drop both ≤ 80 so a shaft can be climbed *and* descended), horizontal gap ≤ 70 % of the flat reach.
- Every cave must **loop back to the surface** (down shaft → floor → up shaft); one-way traps are rejected by the soft-lock check.
- Cave backdrop (sky+far+mid baked) covers the whole underground to the bottom of the world, including shaft openings and pits. Surface keeps the existing parallax.
- Hazards in caves obey the same teach/test rules; icicles are decor in the prototype.

## 3. Camera

- Follow lerp 0.12, **dead zone 60×70 gp**, world bounds = level size (the camera never shows outside the level).
- Lookahead x ±70 (260 ms time constant) — unchanged. **Vertical lookahead on tall levels only:** while falling faster than 260 gp/s look down by `min(110, (vy−260)·0.35+40)`; while rising faster than 300 look up 50; 320 ms smoothing. Off under reduced motion.
- Parallax: tall levels fix the far layer, mid/near stand on the surface line. Respawn `centerOn`s the new position (no swoop across the map).
- HUD camera unchanged (RES-independent).

## 4. Difficulty ramp across the 25 levels (**implemented**; the table is the plan, the deviations list below says what shipped)

`t = (level−1)/24` stays the generator's difficulty axis. Hazard parameters are drawn from t so the ramp is continuous inside a band: rotator speed `60 + 80t` °/s, pusher stroke `64 + 64t` (rounded to 16), cycle `3.0 − 0.6t`, throw speed `220 + 80t`, throw cooldown `3.6 − 1.6t`, wind-up `0.7 − 0.2t`.

| Band | Levels | New this band | Rotators (n × segs @ °/s) | Pushers (n, stroke, cycle) | Throwers (n, wind-up, speed, cooldown) | World W×H (gp) | Cave share | Checkpoints | Presents (tier mix) |
|---|---|---|---|---|---|---|---|---|---|
| A Classic | 1–4 | nothing (today's generator, patrol snowmen) | – | – | – | 1300–1550 × 540 | 0 % | – | 100 % P0 |
| B Rotators | 5–7 | rotators | L5 1×3 @ 70 (teach), L6 2×3–4 @ 75–85, L7 3×3–4 @ 85–95 | – | – | 1650–1950 × 540 | 0 % | – | P0 + 1 P1 (L6+) |
| C Pushers | 8–10 | pushers | L10 adds 1–2 | L8 1×64 @3.0 (teach), L9 2×64–80 @2.9, L10 2×80–96 @2.8 | – | 2000–2300 × 540 | 0 % | 1 (L10) | + P2 from L9 |
| D Throwers | 11–13 | snowball throwers | 1–2 @ 90–100 | 1–2 | L11 1×0.7, 225, 3.5 (teach), L12 2×0.65, 235, 3.3, L13 2×0.65, 245, 3.1 | 2200–2500 × 540–600 | 0 % | 1 | P0 + P1 + P2 |
| E Vertical | 14–16 | tall levels, lanterns, kill-plane respawn | 1–2 | 1–2 | 1–2 | 1920–2400 × 1080 | 0 % | 2 | + P3 (hazard-timed, ≥ 20 % safe) |
| F Caves | 17–19 | ice caves, cave tiles/backdrop | 1–2 @ 100–110 (3–4 segs) | 1–2 @ 96 | 1–2 @ 255–265 | 2400–2880 × 1620 | 40–50 % (L17 teach: caves with no hazards) | 2 | + P4 floating |
| G Everything | 20–22 | all together, longer routes | 2–3 @ 110–125 | 2 @ 96–112 | 2–3 @ 270–285, cd 2.7–2.4 | 2880–3360 × 1080–1620 | 50–60 % | 2–3 | 2 P3 + 1 P4 |
| H Finale | 23–25 | tallest map, tightest timing | 3–4 @ 125–140 (4–5 segs) | 2–3 @ 112–128, cycle 2.4–2.5 | 3 @ 290–300, cd 2.2–2.0, wind-up 0.5–0.55 | 3360–3840 × 1620–2160 | 60 % | 3 | 3 P3 + 2 P4 |

**Teach before test** (each hazard has a teaching level first, then a test, then a mix):
1. *Rotators* L5: one rotator over a flat pit-free floor; a hit costs 1 heart (+1.5 s invulnerability) so a mistake is cheap and one sweep cannot take several hearts, a free present sits beside it. L6 puts it near a ledge; only L7 puts one over a pit.
2. *Pushers* L8: one pusher on a wide floor with its lamp/shake visible and a present behind it that you can reach after being pushed. L9 puts one near a ledge; L10 beside a pit.
3. *Throwers* L11: one snowman on an open floor with room to dodge and a stompable approach, slow ball, long cooldown. L12 adds height differences; L13 mixes with patrols.
4. *Vertical + checkpoints* L14: two screens tall with no hazards on the first climb and a lantern halfway.
5. *Caves* L17: the first cave has no hazards (just the descent/climb and the new look), hazards return in L18.
Each band's last level is a **mix** of the band's hazards plus one of the earlier bands'; no band introduces two hazards.

Generation: levels stay seeded. Bands A–D reuse the existing generator and **add** hazards in post-processing (slots chosen on platforms wide enough for the footprint, never on the start/exit platform); bands E–H use the `ledgeRoute` builder (seeded zig-zag, rise/drop ≤ 80, gap ≤ 70 % reach) and the shaft/cave templates from T5/T6. Every generated level must pass the verifier or is re-seeded.

**What shipped vs. the table (honest deviations):** world widths follow the generator chain (bands B–D are 2000–3500 wide, not 1650–2500); cave levels are ~65–75 % underground (not 40–60 %); thrower cooldowns are 2.8–3.5 s (the verifier needs the room), not down to 2.0; L24 has 2 throwers and 2 rotators; some tall levels placed fewer hazards than planned (L14 has no pusher, L16 has 2 throwers, L24 has 2 rotators); levels 9, 10, 12, 13, 16, 20, 24 use a non-default seed (`levelSeeds.js`). Rotator ramp note: because rotators cost a heart, the verifier needs ≥ 20 % safe timing past every rotator and a blind run (ignoring every telegraph) must expect ≤ 2 hits (3 hearts); all 25 levels pass this. Not implemented: icicle runtime, mouth-fade backdrops, vertical rails.

## 5. Reachability and verification

`scripts/verify-test-levels.mjs` (npm `verify:test-levels`, `--verbose` for per-move safe %):
- **General jump simulator** (`reachSim.js`), frame-accurate with the engine's step: jump or walk-off, both directions, hold-frame sweep, walls, ceilings, head bumps, `killY`; policy "hold direction until over the target then release" (the same as the engine replay).
- **Graph + BFS** over solids (platforms, ledges, slabs, closed pusher blocks) from the start; a move is a viable edge if it succeeds.
- **Hazard timing**: each move is simulated for start times 0…24 s at 1/20 s against the exact rotator/pusher/thrower geometry; a move needs **≥ 20 % safe start times**, otherwise it is not an edge. Moves that depend on hazards are reported (T4 15, T5 19, T6 5).
- **Soft-lock check**: start, checkpoints and every present platform must be mutually reachable (so a one-way drop cannot strand the player); floating presents are checked through traced jump paths.
- **Structure rules**: nothing in pits, solids ≥ 2 tiles thick, ledge rise ≤ 80.
- Results now: all 6 test levels PASS in ~9 s; the 25 campaign levels are unchanged (`verify:levels`, `qa:reach`: 238 jumps, 0 failures).
- Campaign (`verify:levels`, all 25): the same simulator also models one-way ledges and moving platforms (time-sampled phase), makes thrower timing a real constraint (≥ 20 % safe start times past each thrower), and runs a blind-run check (expected hits on the route to every present ≤ 2 so 3 hearts survive; rotator contacts and snowballs are the heart sources). Pusher head contact is still treated as unsafe timing because a shove can end in a pit (the pit is the heart); `--fix` re-seeds failing levels.
- Gaps (honest): timing is checked per walk zone, not as a full continuous-time survival search; icicles have no runtime so none are verified.

## 6. Performance

- All sprites are pooled or static: 6 snowballs, 4 splat sprites, ≤ 8 shaft segments per pusher; no allocation per frame in hazard updates.
- Hit tests are manual (segment-vs-box, box-vs-box) — no physics bodies for arms/heads; only the player and balls use Arcade. Rotator/pusher update is O(hazards) per frame, with sfx gated by distance.
- Terrain slabs are baked **once per slab** into one canvas texture (autotile), cave ledges once per width; the cave backdrop is baked from three 1920×1080 layers into **one 960×540 (×min(RES,2)) texture** and the sources are freed, then placed as plain images (a TileSprite would allocate a private 13 MB canvas).
- v3 art loads only for levels that use it (cave levels / test levels), once per page.
- Measured (QA, dev build, headless): all 6 test levels run clean; texture memory below.

**Texture memory (decoded RGBA, whole game scene incl. night parallax, HUD, hazard atlas):**

| Level | RES 1 | RES 2 | RES 3 |
|---|---|---|---|
| T5 Vertical Climb (surface only) | 13.1 MB | 25.5 MB | 36.3 MB |
| **T6 Ice Cave (typical cave level)** | **14.7 MB** | **30.9 MB** | **48.1 MB** |

Biggest items in T6 @ RES 3: night mid parallax 8.2, baked cave backdrop 7.9, night far 6.9, one rock slab 6.3, near parallax 5.6. The hazard atlas is 1.1 MB. By contrast the spec's full stack (12 layers of 1920×1080) is ≈ 100 MB decoded; loading one theme's three cave layers unbaked would be ≈ 25 MB at full size. Recommendation: night + transition + cave in one level only if the three layer groups are baked/downscaled to 960×540×min(RES,2) as done here (≈ 2 MB at RES 1, 7.9 MB at RES ≥ 2 each).

## 7. Answers for the designer

1. **Whole arm or tip?** The **whole arm and the tip knock the player back and cost 1 heart** (1.5 s shared invulnerability, so a sweep takes at most one); the **hub is safe**. Hit width: centre line < 8 gp, tip < 14 gp.
2. **Rotator speed, direction, segments.** Speed **60–140 °/s by difficulty (`60 + 80t`)**; direction **alternates** between neighbouring rotators with a phase offset (`angle0`); segments **3** for floor-mounted in early bands, **4** mid, **5** only for hubs at least 96 gp above any walkable surface (hanging/high). Pivot sits **64 gp above the platform** on the mount + posts (your default).
3. **Pushers push-only or damaging?** **Push-only.** They never deal damage (0 hearts for the hit itself; a pit fall after a shove costs 1 heart like any pit); the danger is the ledge or pit. Head pushes while extending/holding only, never while retracting.
4. **Snowball.** Speed **220–300 gp/s** (rises with difficulty), **gravity 240 gp/s²** (not 500: at 500 the range v²/g would be only 97–180 gp, shorter than the sense range and the platforms; at 240 the flat range is 200–375 gp and the arc is readable), **damage 1 heart** (+1.5 s invulnerability, knockback 240/−220), **cooldown 3.6 → 2.0 s**, **range**: starts a wind-up when the player is within 420×220 gp *and* a ballistic solution exists (effective reach 200–375 gp); stompable always. Art does not depend on the gravity value.
5. **Icicles.** Not in the prototype (decor only). Production decision: trigger when the player is within **24 gp horizontally** below the tip and within 320 gp vertically; **tremble 0.5 s** (±1 gp), then fall with **gravity 900 gp/s²** (terminal 600), **shatter** on contact with a platform; hit = 1 heart + the snowball knockback; **respawns after 3 s**. Never placed over the only landing spot of a mandatory jump (verifier rule).
6. **One-way cave ledges and moving platforms.** **Yes for production**: cave ledges and moving platforms are one-way (collide only from above); cave floor, slabs and pusher blocks are solid. The prototype ledges are **solid** (22 gp tall) because the verifier/engine do not support one-way yet; the ledge chains are laid out so the head bump never blocks (rise ≤ 80). One-way is rollout step 3 (Arcade `checkCollision` down/left/right off + a `reachSim` flag).
7. **Ladders.** Not used in this scope. If added later: **110 gp/s** climb, jump allowed off a ladder (your default).
8. **Camera dead zone on vertical levels.** **60×70 gp** with lerp 0.12 and the vertical lookahead of §3 (rising −50, falling up to +110). Your 160×120 would leave the player in the top or bottom fifth of a 540 gp screen with nothing to look at, so I keep the smaller zone.
9. **Transition levels ppu2 only?** **Yes.** Cave/transition levels may ship ppu2 only (RES ≥ 2 devices downscale from ppu2; there is no ppu4 for caves). The loader draws every frame at RES× from whatever it has.
10. **Cave darkness overlay?** **No.** It costs a full-screen blend pass for little gain and hurts readability of hazards; use the backdrop colour and the additive lantern glow instead.

## 8. Art: what the loader needs and how v3 differs from the existing set

- **Existing set**: single images and spritesheets at 2–4× texture density (RES-dependent: `normalizeTextures` rebuilds canvases at gp×RES), platforms built from tiles (left cap, mid, right cap), generated fallbacks for everything.
- **v3 set**: 2 tex px = 1 gp (ppu2) in a **multiatlas** (`hazards_atlas.json`, 92 frames, untrimmed) plus loose PNG/JPG (cave tiles, ledge pieces, three 1920×1080 backdrop layers). Copied to `public/assets/v3/` (969 KB, filtered atlas).
- **Loader (v3art.js)**: `load.multiatlas('rr3', 'hazards_atlas.json')` (works with `setPath`), then `applyV3Art` redraws each frame to a canvas of gp×RES and registers it under the **existing TEX keys** so hazardSystem has one code path; per-item fallback to the generated placeholders if a file or frame is missing (tested: all v3 requests blocked → game runs with placeholders). Thrower art faces **right** (flipX when walking left; placeholder faces left). Terrain: `slabTexture` (autotile bake per slab), `ledgeTexture` (cap + mid + cap).
- **Old TEX keys still resolve**; `ASSET_MANIFEST` v2 names are unchanged.
- **Memory rule**: load only the backdrops a level uses and bake multi-layer backdrops (§6).

**Art request list (what is still needed for production; what v3 already gave is marked ✔):**
1. ✔ rotator hub/arm segment/tip/mount/post; ✔ pusher housing ×2, head idle/tell/hit, shaft segment; ✔ snowman throw 5 frames, snowball, ground/hit splat ×4, alert; ✔ cave tile set (edges, outer/inner corners, fills), cave ledge left/mid/right/small; ✔ lantern off + 4 lit frames + glow; ✔ icicle (hanging); ✔ cave backdrop sky/far/mid.
2. **Surface→cave transition**: shaft rim caps with snow overhang (left/right/mid) so the 100 gp rock lid and the shaft openings look intentional; a "cave mouth" backdrop blend (top 128 gp fade) between the night backdrop and the cave backdrop.
3. **Vertical-tiling cave backdrop**: far and mid layers that tile seamlessly in y (the 2160-tall finale), plus one more cave theme (aurora cave) so bands F–H don't repeat.
4. **Icicle**: tremble pose and 4-frame shatter, plus 2 size variants.
5. **Rotator**: ceiling-mounted hub variant (hanging, 5 segments) and a hub shimmer loop (4 frames) for the telegraph when it starts.
6. **Pusher**: ceiling/wall mount housings (for later), and a snow-puff for the push.
7. **One-way ledge** visual variant (thin lip) and **moving platform** (96 gp) with its track.
8. **Snowball trail** (3 small frames) and a throw-arm sprite if the snowman body art changes.
9. Cave-specific pickups/props are optional (crystal clusters exist as backdrop art only).
Reconciled numbers: pusher cycle 2.4–3.0 s (you: 2.4–2.7), pusher timings 0.4/0.25/0.8/0.6 (you: 0.35 wind-up variant ok at art level, the engine uses 0.4 so the tell reads), thrower wind-up 0.5–0.7 s vs your 0.43 s animation (the tell frame holds for the rest), snowball hand offset (+22.5, −23.3), icicle cell 24×56 origin (0.5, 0.143), checkpoint 24×48 origin (0.5, 1).

## 9. Rollout steps once approved

*(Status: steps 1–7 are done on this branch except the icicle runtime; nothing was merged to main.)*

1. Merge the prototype branch (no gameplay change to levels 1–25; test route stays debug-only).
2. Hazard placement module: post-process generator output for bands B–D (slots, footprints, teach levels) + verifier gate in `verify-levels.mjs` (reuse `reachSim`, hazard timing). Re-seed on failure.
3. One-way ledges / moving platforms: engine flags + `reachSim` model + tests; icicles.
4. Tall-level and cave templates for bands E–H (ledgeRoute, shaft/cave templates) with the §4 table as the spec; load cave art only for cave levels.
5. Art drop for §8 list items 2–5; swap placeholders; update `ASSETS.md`.
6. Tune with playtests: rotator speed, throw cooldown, pusher cycle are single constants in `hazards.js`; the ramp is a table.
7. QA gates in CI: build, `verify:levels`, `verify:test-levels` (rename to all-levels), `qa:reach`, `qa:v6`, smoke/hidpi/a11y/missing-assets, memory budget (≤ 50 MB textures at RES 3 per level).
8. Save/Win flow already handles 25 levels; hazard levels need no save change (checkpoints are per-run).

## 10. QA status (this branch)

All on branch dash/v5-fixes, dev server for the engine suites, plus a production build served by vite preview (port 4180, stopped afterwards):

- build OK · verify:levels (25 levels) OK · verify:test-levels (6) OK · qa:reach OK (25 levels, 88 chain jumps + 343 route edges replayed in the engine, 0 failures)
- qa:damage OK (every source, i-frames, pusher = 0, pit rules, Game Over) · qa:v6 OK (rotator now expects exactly 1 heart) · qa:v6-levels OK at RES 1 (mechanics + band screenshots) and RES 3 (texture memory)
- qa smoke OK (30 checks incl. soak, zero console errors) · qa:hidpi OK · qa:a11y OK · qa:missing-assets OK · qa:save OK
- production build: smoke clean (0 console lines) and levels 5, 8, 12, 17, 22, 25 load with zero console errors/warnings/failed requests
- texture memory (MB, decoded): RES 1 max 18.6, RES 2 max 29.4, RES 3 max 42.0 (budget 50)

Known items (open): (1) the verifier models Arcade's corner behaviour only approximately. Moves that graze a platform corner (head bump on an underside, apex touching a one-way top within the 4 px overlap bias) are flagged 'amb' and avoided when a clean move to the same platform exists; the route tree prefers clean moves. If a level's only route to a platform is a grazing move the engine replay (qa:reach) is the safety net. (2) world ceiling (y = 0) is now part of the jump model. (3) L24 has 2 rotators (plan: 3) and L16 has 2 throwers: both are the blind-run budget (3 hearts) after rotators became a heart source. (4) icicle runtime, mouth-fade backdrops and vertical rails are not built. (5) cave-floor presents on L18/L19/L25 sit about 30 px apart so one pickup can collect two. (6) qa:v6-levels mechanics are only meaningful at RES 1 on software GL; RES 2 runs can flake on timing.
