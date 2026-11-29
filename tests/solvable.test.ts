/**
 * Every level must be beatable. A simple autopilot drives the real physics (with the same tilt
 * smoothing the game uses) through each level, past every hole on the route, within the time limit.
 */
import { describe, expect, it } from "vitest";
import { Autopilot } from "../src/autopilot";
import { cellCenter, dailyConfig, dailyId, generateDaily, generateLevel, GOAL_RADIUS, levelConfig, PICKUP_RADIUS, type MazeLayout } from "../src/maze";
import { MarbleSim, MAX_TILT, TILT_RESPONSE } from "../src/physics";
import { worldFor, worldForDaily, WORLDS, type World } from "../src/worlds";

function play(level: number) {
  return playMaze(generateLevel(level), levelConfig(level), worldFor(level));
}

function playMaze(maze: MazeLayout, cfg: { timeLimit: number }, world: World) {
  const start = cellCenter(maze.start, maze.cols, maze.rows, maze.cellSize);
  const goal = cellCenter(maze.goal, maze.cols, maze.rows, maze.cellSize);
  const sim = new MarbleSim(start.x, start.z, maze.walls, maze.holes, world.physics);
  const pilot = new Autopilot(maze);
  const dt = 1 / 60;
  const tilt = { x: 0, z: 0 };
  let minHoleGap = Infinity;
  const collected = new Set<number>();
  for (let t = 0; t < cfg.timeLimit; t += dt) {
    const want = pilot.tilt(sim.state);
    const k = 1 - Math.exp(-TILT_RESPONSE * dt);
    tilt.x += (want.x * MAX_TILT - tilt.x) * k;
    tilt.z += (want.z * MAX_TILT - tilt.z) * k;
    const ev = sim.update(dt, tilt.x, tilt.z);
    if (ev.fellInto >= 0) return { won: false, fell: true, time: t, minHoleGap, maze, cfg, collected: collected.size };
    for (const h of maze.holes) minHoleGap = Math.min(minHoleGap, Math.hypot(h.x - sim.state.x, h.z - sim.state.z) - h.radius);
    maze.gems.forEach((g, i) => {
      if (Math.hypot(g.x - sim.state.x, g.z - sim.state.z) < PICKUP_RADIUS) collected.add(i);
    });
    // Same rule as the game: the goal only counts once every gem is collected.
    if (collected.size === maze.gems.length && Math.hypot(sim.state.x - goal.x, sim.state.z - goal.z) < GOAL_RADIUS) {
      return { won: true, fell: false, time: t, minHoleGap, maze, cfg, collected: collected.size };
    }
  }
  return { won: false, fell: false, time: cfg.timeLimit, minHoleGap, maze, cfg, collected: collected.size };
}

describe("every level is beatable", () => {
  // First lap of the worlds, plus the harder second lap and the start of the third.
  for (const level of [...Array.from({ length: 40 }, (_, i) => i + 1), 41, 45, 50, 60]) {
    it(`level ${level}`, () => {
      const r = play(level);
      const pathHoles = r.maze.holes.filter((h) => h.onPath).length;
      expect(r.fell, `fell in after ${r.time.toFixed(1)}s`).toBe(false);
      expect(r.won, `ran out of time (${r.cfg.timeLimit}s) with ${r.collected}/${r.maze.gems.length} gems`).toBe(true);
      // Leave real slack for a human: the cautious autopilot uses well under the limit.
      expect(r.time).toBeLessThan(r.cfg.timeLimit * 0.8);
      console.log(
        `level ${level}: ${r.maze.cols}x${r.maze.rows}, ${pathHoles} holes on route, ${r.maze.gems.length} gems (${r.maze.gems.filter((g) => g.detour).length} off-route), cleared in ${r.time.toFixed(1)}s of ${r.cfg.timeLimit}s, closest pass ${r.minHoleGap.toFixed(2)}`,
      );
    });
  }
});

describe("daily maze", () => {
  it("is the same for everyone on a date and different between dates", () => {
    expect(generateDaily(20261129).holes).toEqual(generateDaily(20261129).holes);
    expect(generateDaily(20261129).passages).not.toEqual(generateDaily(20261130).passages);
    expect(dailyId(new Date(2026, 10, 29, 23, 59))).toBe(20261129);
  });

  it("is beatable every day for four weeks (every world, several times)", () => {
    const worlds = new Set<string>();
    for (let d = 0; d < 28; d++) {
      const date = new Date(2026, 10, 29 + d);
      const id = dailyId(date);
      const world = worldForDaily(id);
      worlds.add(world.id);
      const w = WORLDS.indexOf(world);
      const r = playMaze(generateDaily(id, w), dailyConfig(id, w), world);
      expect(r.fell, `daily ${id} (${world.id}): fell after ${r.time.toFixed(1)}s`).toBe(false);
      expect(r.won, `daily ${id} (${world.id}): ran out of time`).toBe(true);
      expect(r.time).toBeLessThan(dailyConfig(id, w).timeLimit * 0.8);
    }
    expect(worlds.size).toBe(4);
  });
});
