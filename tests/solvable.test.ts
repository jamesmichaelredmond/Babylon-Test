/**
 * Every level must be beatable. A simple autopilot drives the real physics (with the same tilt
 * smoothing the game uses) through each level, past every hole on the route, within the time limit.
 */
import { describe, expect, it } from "vitest";
import { Autopilot } from "../src/autopilot";
import { cellCenter, generateLevel, GOAL_RADIUS, levelConfig } from "../src/maze";
import { MarbleSim, MAX_TILT, TILT_RESPONSE } from "../src/physics";

function play(level: number) {
  const maze = generateLevel(level);
  const cfg = levelConfig(level);
  const start = cellCenter(maze.start, maze.cols, maze.rows, maze.cellSize);
  const goal = cellCenter(maze.goal, maze.cols, maze.rows, maze.cellSize);
  const sim = new MarbleSim(start.x, start.z, maze.walls, maze.holes);
  const pilot = new Autopilot(maze);
  const dt = 1 / 60;
  const tilt = { x: 0, z: 0 };
  let minHoleGap = Infinity;
  for (let t = 0; t < cfg.timeLimit; t += dt) {
    const want = pilot.tilt(sim.state);
    const k = 1 - Math.exp(-TILT_RESPONSE * dt);
    tilt.x += (want.x * MAX_TILT - tilt.x) * k;
    tilt.z += (want.z * MAX_TILT - tilt.z) * k;
    const ev = sim.update(dt, tilt.x, tilt.z);
    if (ev.fellInto >= 0) return { won: false, fell: true, time: t, minHoleGap, maze, cfg };
    for (const h of maze.holes) minHoleGap = Math.min(minHoleGap, Math.hypot(h.x - sim.state.x, h.z - sim.state.z) - h.radius);
    if (Math.hypot(sim.state.x - goal.x, sim.state.z - goal.z) < GOAL_RADIUS) {
      return { won: true, fell: false, time: t, minHoleGap, maze, cfg };
    }
  }
  return { won: false, fell: false, time: cfg.timeLimit, minHoleGap, maze, cfg };
}

describe("every level is beatable", () => {
  for (let level = 1; level <= 12; level++) {
    it(`level ${level}`, () => {
      const r = play(level);
      const pathHoles = r.maze.holes.filter((h) => h.onPath).length;
      expect(r.fell, `fell in after ${r.time.toFixed(1)}s`).toBe(false);
      expect(r.won, `ran out of time (${r.cfg.timeLimit}s)`).toBe(true);
      // Leave real slack for a human: the cautious autopilot uses well under the limit.
      expect(r.time).toBeLessThan(r.cfg.timeLimit * 0.8);
      console.log(
        `level ${level}: ${r.maze.cols}x${r.maze.rows}, ${pathHoles} holes on route, cleared in ${r.time.toFixed(1)}s of ${r.cfg.timeLimit}s, closest pass ${r.minHoleGap.toFixed(2)}`,
      );
    });
  }
});
