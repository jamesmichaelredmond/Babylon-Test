# Tilt Marble Maze

A Babylon.js + TypeScript take on the classic wooden labyrinth game. Tilt the board to collect every gold gem, which opens the green ring, then roll into it before time runs out, without dropping the marble down a hole.

- **Desktop:** arrow keys / WASD, or click and drag
- **Phone:** drag anywhere, or tap **Use motion control** and tilt the phone (the 📱 button re-levels to however you're holding it)
- **Esc / P** pauses; **Enter / Space** hits the highlighted button
- Phones play in portrait. Android locks rotation (and goes fullscreen) when you tap Play; iOS can't be locked from a web page, so the game pauses if the phone turns sideways. Rotation Lock in Control Center avoids that.

Every level is a procedurally generated "perfect" maze (exactly one route between any two cells), seeded so level N is the same for everyone. Holes sit right on the route, pushed to one side of the corridor so there's a gap to squeeze past, plus trap holes in side branches. Gems sit both on the route and at the ends of side branches, so some cost a detour; no hole is ever placed on the way to a gem. Each level adds more holes on the route and narrows the gaps. `tests/solvable.test.ts` drives an autopilot through levels 1–12 on the real physics, collecting every gem, to prove each one is beatable in time. Best times and the furthest level reached are saved in the browser.

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # unit tests (maze generation, physics, rendering sign conventions)
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

To test on a phone on the same Wi-Fi: `npm run dev -- --host`, then open the printed network URL. Motion control needs HTTPS on iOS, so use the deployed site (or a tunnel) for that.

## Deploy

**GitHub Pages (set up):** every push to `main` runs `.github/workflows/deploy-pages.yml`, which tests, builds, and publishes to https://jamesmichaelredmond.github.io/Babylon-Test/. One-time setting: repo **Settings → Pages → Source: GitHub Actions**.

**Elsewhere:** it's a static Vite site with no server. On Vercel, import the repo with the **Vite** preset (build `npm run build`, output `dist`). Any static host works the same way.

## How it's put together

| File | What it does |
| --- | --- |
| `src/maze.ts` | Seeded maze carving (recursive backtracker), BFS solution path, wall boxes, hole placement, difficulty curve |
| `src/physics.ts` | Custom fixed-step marble physics: rolling-sphere acceleration from tilt, circle-vs-box wall collisions, hole lips |
| `src/camera-fit.ts` | Picks the closest camera distance that keeps every board corner on screen at every reachable tilt |
| `src/autopilot.ts` | Steers the marble along the route and around holes (tests and `?debug` only) |
| `src/game.ts` | Babylon scene, procedural textures, level meshes, camera framing, game states (drop, play, fall, win, timeout, pause) |
| `src/input.ts` | Keyboard, drag, and device-orientation tilt input |
| `src/audio.ts` | Synthesized sound effects (no audio files) |
| `src/ui.ts`, `src/style.css` | HUD and menus |

The physics runs on a flat board with tilted gravity, while the renderer rotates the board to match. This avoids the tunneling and jitter you get from tilting a real physics body under a fast marble. `tests/visual-tilt.test.ts` pins down Babylon's rotation signs so the picture always matches the physics.

There are no external assets: wood grain, the marble's stripes, holes and confetti are all drawn to canvas textures at runtime.

## Testing notes

`?debug` in the URL exposes `window.__maze` (`snapshot()`, `setTilt(x, z)`, `clearTilt()`, `start(level)`, `autopilot(on)`). This lets automated browser tests drive the marble along the solution path and confirm levels can be cleared.
