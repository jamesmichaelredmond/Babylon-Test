import { describe, expect, it } from "vitest";
import { cellCenter, generateMaze, type Rect } from "../src/maze";
import { collideRect, DEFAULT_PARAMS, MarbleSim } from "../src/physics";

const MAX_TILT = (14 * Math.PI) / 180;

describe("collideRect", () => {
  it("pushes the marble out and reflects velocity", () => {
    const wall: Rect = { x: 1, z: 0, w: 0.3, d: 4 };
    const s = { x: 0.7, z: 0, vx: 5, vz: 1 };
    const impact = collideRect(s, wall, 0.42, 0.5);
    expect(impact).toBeCloseTo(5);
    expect(s.x).toBeCloseTo(1 - 0.15 - 0.42);
    expect(s.vx).toBeCloseTo(-2.5);
    expect(s.vz).toBeCloseTo(1);
  });

  it("ignores walls that are not touching", () => {
    const s = { x: 0, z: 0, vx: 1, vz: 0 };
    expect(collideRect(s, { x: 3, z: 0, w: 0.3, d: 2 }, 0.42, 0.5)).toBe(0);
    expect(s).toEqual({ x: 0, z: 0, vx: 1, vz: 0 });
  });
});

describe("MarbleSim", () => {
  it("rolls downhill in the direction of tilt", () => {
    const sim = new MarbleSim(0, 0, [], []);
    for (let i = 0; i < 30; i++) sim.update(1 / 60, MAX_TILT, 0);
    expect(sim.state.x).toBeGreaterThan(0.5);
    expect(Math.abs(sim.state.z)).toBeLessThan(1e-9);

    sim.reset(0, 0);
    for (let i = 0; i < 30; i++) sim.update(1 / 60, 0, -MAX_TILT);
    expect(sim.state.z).toBeLessThan(-0.5);
  });

  it("stays still on a level board", () => {
    const sim = new MarbleSim(0, 0, [], []);
    for (let i = 0; i < 120; i++) sim.update(1 / 60, 0, 0);
    expect(sim.state.x).toBe(0);
    expect(sim.state.z).toBe(0);
  });

  it("never escapes the board or passes through walls under random hard tilting", () => {
    const maze = generateMaze(9, 10, 0, 777);
    const start = cellCenter(maze.start, maze.cols, maze.rows, maze.cellSize);
    const sim = new MarbleSim(start.x, start.z, maze.walls, []);
    const r = DEFAULT_PARAMS.radius;
    let tiltX = MAX_TILT;
    let tiltZ = MAX_TILT;
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

    for (let frame = 0; frame < 60 * 120; frame++) {
      if (frame % 20 === 0) {
        tiltX = (rand() * 2 - 1) * MAX_TILT;
        tiltZ = (rand() * 2 - 1) * MAX_TILT;
      }
      sim.update(1 / 30, tiltX, tiltZ); // low frame rate on purpose
      const { x, z } = sim.state;
      expect(Math.abs(x)).toBeLessThan(maze.width / 2);
      expect(Math.abs(z)).toBeLessThan(maze.depth / 2);
      for (const w of maze.walls) {
        const qx = Math.max(w.x - w.w / 2, Math.min(x, w.x + w.w / 2));
        const qz = Math.max(w.z - w.d / 2, Math.min(z, w.z + w.d / 2));
        expect(Math.hypot(x - qx, z - qz)).toBeGreaterThan(r - 0.02);
      }
    }
  });

  it("drops the marble into a hole it rolls over", () => {
    const sim = new MarbleSim(0, 0, [], [{ x: 2, z: 0, radius: 0.6, onPath: true }]);
    let fell = -1;
    for (let i = 0; i < 240 && fell < 0; i++) fell = sim.update(1 / 60, MAX_TILT * 0.5, 0).fellInto;
    expect(fell).toBe(0);
  });

  it("caps speed", () => {
    const sim = new MarbleSim(0, 0, [], []);
    for (let i = 0; i < 600; i++) sim.update(1 / 60, Math.PI / 2, 0);
    expect(Math.hypot(sim.state.vx, sim.state.vz)).toBeLessThanOrEqual(DEFAULT_PARAMS.maxSpeed + 1e-9);
  });
});
