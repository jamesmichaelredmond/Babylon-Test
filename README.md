# Tilt Marble Maze

A Babylon.js + TypeScript take on the classic wooden labyrinth game. Tilt the board to collect every gold gem, which opens the green ring, then roll into it before time runs out, without dropping the marble down a hole.

**Play:** https://jamesmichaelredmond.github.io/Babylon-Test/ (works offline after the first visit, and can be added to your home screen)

## How to play

- **Phone:** drag anywhere to tilt, or tap **Use motion control** and tilt the phone. The 📱 button re-levels to however you're holding it.
- **Desktop:** arrow keys / WASD, or click and drag.
- **Esc / P** pauses; **Enter / Space** presses the highlighted button.

Holes sit right on the route, pushed to one side of the corridor so there's a gap to squeeze past. Trap holes wait in side branches for overshoots. Gems sit both on the route and down side branches, so some cost a detour. Falling in sends you back to the start, but you keep your gems.

## What's in it

- **Four worlds, 5 levels each, then they repeat with harder laps.** Each world has its own look, physics and maze style:

  | World | Levels | Twist | Maze style |
  | --- | --- | --- | --- |
  | Oak Workshop | 1–5 | the classic wooden board | winding corridors |
  | Marble Hall | 6–10 | rubber walls: everything bounces | branchy, lots of junctions |
  | Frozen Lake | 11–15 | ice: the marble slides | long straightaways |
  | Midnight | 16–20 | dark, a spotlight rides on the marble, neon trail | loops, more than one way |

  Every later lap of 20 levels narrows the gaps past holes, adds holes and gems, and tightens the clock.
- **Stars:** clearing earns 1 star, beating 1.5× par earns 2, and beating par earns 3. Par comes from the route length, and a test proves it's reachable on every level.
- **Level select** with stars and best times, grouped by world.
- **Ghost racing:** your best run on each level replays as a translucent blue marble.
- **Daily Maze:** one shared maze per day, seeded by the date. The world rotates daily.
- **Marble skins** unlocked by total stars: Classic, Tiger's Eye, Cat's Eye, Earth, Solid Gold, Lava, Galaxy.
- **Generative music** per world (Web Audio, no files), synthesized sound effects, and a rolling rumble that follows your speed.
- **Game feel:** sawdust on wall hits, camera shake when you fall, gem sparkles, "Close call!" when you escape a hole's lip, level intro banners, haptics.
- **Settings:** music, sound effects, ghost, tilt sensitivity, graphics, and **Dev mode**.
- **Dev mode** (Settings, or `?dev` in the URL): every level up to 60 and every marble unlocked, plus Next/Previous level in the pause menu. It doesn't award stars, and turning it off restores your real unlocks. Graphics quality lowers itself automatically if the frame rate drops.
- **Phone-friendly:** portrait lock on Android (on iOS the game pauses if you rotate), keeps the screen awake while playing, pauses when backgrounded, share button.

There are no image or audio assets at all. Textures, the marble skins, the music and the sounds are all generated at runtime.

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # unit + simulation tests
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

To test on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the network URL. Motion control needs HTTPS on iOS, so use the deployed site for that.

## Deploy

Every push to `main` runs `.github/workflows/deploy-pages.yml`, which tests, builds and publishes to GitHub Pages. That needs the one-time setting **Settings → Pages → Source: GitHub Actions**. It's a static site, so any static host works too.

## How it's put together

| File | What it does |
| --- | --- |
| `src/maze.ts` | Seeded maze carving in four styles, BFS routes, wall boxes, hole/gem placement, the gem tour, difficulty curve, daily mazes |
| `src/physics.ts` | Fixed-step marble physics: rolling-sphere acceleration from tilt, circle-vs-box wall collisions, hole lips |
| `src/worlds.ts` / `src/themes.ts` | World physics and twists / procedural textures and lighting per world |
| `src/game.ts` | Babylon scene, level meshes, game states, effects, ghosts, stars, adaptive quality |
| `src/camera-fit.ts` | The closest camera distance that keeps every board corner on screen at every tilt |
| `src/autopilot.ts` | Steers the marble along the gem tour and around holes (tests and `?debug` only) |
| `src/scoring.ts` | Par times and stars |
| `src/ghost.ts` | Recording and replaying best runs (30 Hz, centimetre Int16, ~10 KB per minute) |
| `src/skins.ts` | Marble skin painters and unlock thresholds |
| `src/music.ts` / `src/audio.ts` | Generative music / sound effects and rolling sound |
| `src/input.ts` | Keyboard, drag and device-orientation input |
| `src/ui.ts`, `src/main.ts`, `src/style.css` | HUD, menus, settings, level select, marbles, wake lock, service worker registration |
| `public/sw.js` | Offline cache, versioned per build |

The physics runs on a flat board with tilted gravity, and the renderer rotates the board to match. This avoids the tunnelling and jitter you get from tilting a real physics body under a fast marble.

## Tests

`npm test` runs 80+ tests, including simulations that play the game with an autopilot using the real physics and the same tilt smoothing as the game:

- **Every level is beatable:** levels 1–40 plus 41, 45, 50 and 60, with each world's physics. The autopilot collects every gem, never falls, and finishes inside 80% of the time limit. A month of daily mazes is checked the same way.
- **3 stars is achievable** on every level of the first lap.
- **Generation rules:** route holes only in plain corridor cells, no trap hole anywhere on the gem tour, gems never in a hole's cell, each maze style has its intended shape.
- **Camera framing** is checked against Babylon's real camera at every tilt on phone, tablet and desktop shapes. Nothing comes inside the near clipping plane.
- **Rendering signs:** the board tilt and marble roll directions match the physics.

`?debug` in the URL exposes `window.__maze` with `snapshot()`, `setTilt(x, z)`, `clearTilt()`, `start(level)`, `daily()`, `autopilot(on)` and `teleport(x, z)`, for driving the game from browser automation.
