import { describe, expect, it } from "vitest";
import { Autopilot } from "../src/autopilot";
import { cellCenter, generateLevel, GOAL_RADIUS, levelConfig, PICKUP_RADIUS } from "../src/maze";
import { MarbleSim, MAX_TILT, TILT_RESPONSE } from "../src/physics";
import { worldFor } from "../src/worlds";
import { parTime, starsFor } from "../src/scoring";

function clearTime(level: number, cruise: number): number {
  const maze = generateLevel(level);
  const st = cellCenter(maze.start, maze.cols, maze.rows, maze.cellSize);
  const goal = cellCenter(maze.goal, maze.cols, maze.rows, maze.cellSize);
  const sim = new MarbleSim(st.x, st.z, maze.walls, maze.holes, worldFor(level).physics);
  const pilot = new Autopilot(maze, cruise);
  const tilt = { x: 0, z: 0 };
  const got = new Set<number>();
  const dt = 1 / 60;
  for (let t = 0; t < 400; t += dt) {
    const w = pilot.tilt(sim.state);
    const k = 1 - Math.exp(-TILT_RESPONSE * dt);
    tilt.x += (w.x * MAX_TILT - tilt.x) * k;
    tilt.z += (w.z * MAX_TILT - tilt.z) * k;
    if (sim.update(dt, tilt.x, tilt.z).fellInto >= 0) return Infinity;
    maze.gems.forEach((g, i) => {
      if (Math.hypot(g.x - sim.state.x, g.z - sim.state.z) < PICKUP_RADIUS) got.add(i);
    });
    if (got.size === maze.gems.length && Math.hypot(sim.state.x - goal.x, sim.state.z - goal.z) < GOAL_RADIUS) return t;
  }
  return Infinity;
}

describe("stars", () => {
  it("maps times to stars", () => {
    expect(starsFor(30, 30)).toBe(3);
    expect(starsFor(31, 30)).toBe(2);
    expect(starsFor(45, 30)).toBe(2);
    expect(starsFor(46, 30)).toBe(1);
  });

  it("makes 3 stars achievable on every level, with par well inside the time limit", () => {
    for (let level = 1; level <= 20; level++) {
      const maze = generateLevel(level);
      const par = parTime(maze);
      const fast = clearTime(level, 4);
      expect(fast, `level ${level}: quick autopilot ${fast.toFixed(1)}s vs par ${par}s`).toBeLessThanOrEqual(par);
      expect(par * 1.5).toBeLessThan(levelConfig(level).timeLimit);
    }
  });
});
