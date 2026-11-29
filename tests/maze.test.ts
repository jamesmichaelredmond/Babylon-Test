import { describe, expect, it } from "vitest";
import {
  carveMaze,
  cellCenter,
  E,
  findPath,
  generateMaze,
  levelConfig,
  mulberry32,
  N,
  S,
  W,
} from "../src/maze";

function countPassages(passages: number[][]): number {
  let edges = 0;
  for (const row of passages) for (const p of row) edges += (p & E ? 1 : 0) + (p & S ? 1 : 0);
  return edges;
}

describe("carveMaze", () => {
  it("produces a perfect maze (connected, no loops) for many seeds and sizes", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const cols = 2 + (seed % 10);
      const rows = 2 + ((seed * 7) % 12);
      const passages = carveMaze(cols, rows, mulberry32(seed));
      // A spanning tree over cols*rows cells has exactly cells-1 edges.
      expect(countPassages(passages)).toBe(cols * rows - 1);
      // Every cell reachable from the start corner.
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          expect(findPath(passages, { col: 0, row: rows - 1 }, { col: c, row: r }).length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("keeps passages symmetric and never opens the outer border", () => {
    const passages = carveMaze(9, 11, mulberry32(42));
    const rows = passages.length;
    const cols = passages[0].length;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = passages[r][c];
        if (r === 0) expect(p & N).toBe(0);
        if (r === rows - 1) expect(p & S).toBe(0);
        if (c === 0) expect(p & W).toBe(0);
        if (c === cols - 1) expect(p & E).toBe(0);
        if (p & E) expect(passages[r][c + 1] & W).toBeTruthy();
        if (p & S) expect(passages[r + 1][c] & N).toBeTruthy();
      }
    }
  });

  it("is deterministic for a given seed", () => {
    expect(carveMaze(7, 8, mulberry32(99))).toEqual(carveMaze(7, 8, mulberry32(99)));
    expect(carveMaze(7, 8, mulberry32(99))).not.toEqual(carveMaze(7, 8, mulberry32(100)));
  });
});

describe("generateMaze", () => {
  it("always has a solution and never puts a hole on it", () => {
    for (let level = 1; level <= 15; level++) {
      const cfg = levelConfig(level);
      const maze = generateMaze(cfg.cols, cfg.rows, cfg.holeCount, cfg.seed);
      expect(maze.solution.length).toBeGreaterThan(1);
      expect(maze.solution[0]).toEqual(maze.start);
      expect(maze.solution[maze.solution.length - 1]).toEqual(maze.goal);
      for (const cell of maze.solution) {
        const c = cellCenter(cell, maze.cols, maze.rows, maze.cellSize);
        for (const h of maze.holes) {
          // Hole is in a different cell from every solution cell (at most shifted within its own cell).
          expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeGreaterThanOrEqual(maze.cellSize * 0.75);
        }
      }
    }
  });

  it("places the requested number of holes when there is room", () => {
    const cfg = levelConfig(4);
    const maze = generateMaze(cfg.cols, cfg.rows, cfg.holeCount, cfg.seed);
    expect(maze.holes.length).toBe(cfg.holeCount);
    const keys = new Set(maze.holes.map((h) => `${h.x},${h.z}`));
    expect(keys.size).toBe(maze.holes.length);
  });

  it("produces wall boxes inside the board bounds", () => {
    const maze = generateMaze(6, 7, 3, 5);
    for (const w of maze.walls) {
      expect(Math.abs(w.x) + w.w / 2).toBeLessThanOrEqual(maze.width / 2 + 1e-9);
      expect(Math.abs(w.z) + w.d / 2).toBeLessThanOrEqual(maze.depth / 2 + 1e-9);
    }
  });
});

describe("hole placement", () => {
  it("never overlaps a wall and pushes dead-end holes away from the opening", () => {
    for (let level = 1; level <= 12; level++) {
      const cfg = levelConfig(level);
      const maze = generateMaze(cfg.cols, cfg.rows, cfg.holeCount, cfg.seed);
      for (const h of maze.holes) {
        for (const w of maze.walls) {
          const qx = Math.max(w.x - w.w / 2, Math.min(h.x, w.x + w.w / 2));
          const qz = Math.max(w.z - w.d / 2, Math.min(h.z, w.z + w.d / 2));
          expect(Math.hypot(h.x - qx, h.z - qz)).toBeGreaterThanOrEqual(h.radius);
        }
        // Which cell is it in, and is that a dead end?
        const col = Math.round(h.x / maze.cellSize + (maze.cols - 1) / 2);
        const row = Math.round((maze.rows - 1) / 2 - h.z / maze.cellSize);
        const c = cellCenter({ col, row }, maze.cols, maze.rows, maze.cellSize);
        const p = maze.passages[row][col];
        const openings = [N, E, S, W].filter((b) => p & b).length;
        const offset = Math.hypot(h.x - c.x, h.z - c.z);
        if (openings === 1) {
          expect(offset).toBeGreaterThan(0.2);
          // Moving the hole toward the opening would bring it closer to the opening's edge.
          const toward = p & N ? { x: 0, z: 1 } : p & S ? { x: 0, z: -1 } : p & E ? { x: 1, z: 0 } : { x: -1, z: 0 };
          expect((h.x - c.x) * toward.x + (h.z - c.z) * toward.z).toBeLessThan(0);
        } else {
          expect(offset).toBeLessThan(1e-9);
        }
      }
    }
  });
});

describe("levelConfig", () => {
  it("gets harder (or stays capped) as levels increase", () => {
    let prev = levelConfig(1);
    for (let l = 2; l <= 20; l++) {
      const cur = levelConfig(l);
      expect(cur.cols * cur.rows).toBeGreaterThanOrEqual(prev.cols * prev.rows);
      expect(cur.holeCount).toBeGreaterThanOrEqual(prev.holeCount);
      prev = cur;
    }
    expect(levelConfig(50).cols).toBeLessThanOrEqual(11);
    expect(levelConfig(50).rows).toBeLessThanOrEqual(13);
  });
});
