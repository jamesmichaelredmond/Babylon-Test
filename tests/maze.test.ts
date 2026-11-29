import { describe, expect, it } from "vitest";
import {
  carveMaze,
  cellCenter,
  E,
  findPath,
  generateLevel,
  generateMaze,
  tourCells,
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

describe("maze styles", () => {
  const styles = ["winding", "branchy", "straight", "loops"] as const;
  it("every style connects every cell; only 'loops' has loops", () => {
    for (const style of styles) {
      for (let seed = 1; seed <= 12; seed++) {
        const cols = 5 + (seed % 4);
        const rows = 6 + (seed % 7);
        const p = carveMaze(cols, rows, mulberry32(seed), style);
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++) expect(findPath(p, { col: 0, row: rows - 1 }, { col: c, row: r }).length).toBeGreaterThan(0);
        if (style === "loops") expect(countPassages(p)).toBeGreaterThanOrEqual(cols * rows - 1);
        else expect(countPassages(p)).toBe(cols * rows - 1);
      }
    }
  });

  it("styles really differ: branchy has more dead ends, straight has longer runs", () => {
    const stats = (style: (typeof styles)[number]) => {
      let deadEnds = 0;
      let straightCells = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const p = carveMaze(8, 13, mulberry32(seed), style);
        for (const row of p)
          for (const v of row) {
            const n = [N, E, S, W].filter((b) => v & b).length;
            if (n === 1) deadEnds++;
            if (v === (N | S) || v === (E | W)) straightCells++;
          }
      }
      return { deadEnds, straightCells };
    };
    const winding = stats("winding");
    expect(stats("branchy").deadEnds).toBeGreaterThan(winding.deadEnds * 1.5);
    expect(stats("straight").straightCells).toBeGreaterThan(winding.straightCells * 1.3);
    expect(stats("loops").deadEnds).toBeLessThan(winding.deadEnds * 0.85);
  });
});

describe("generateMaze", () => {
  it("always has a solution from start to goal", () => {
    for (let level = 1; level <= 15; level++) {
      const maze = generateLevel(level);
      expect(maze.solution.length).toBeGreaterThan(1);
      expect(maze.solution[0]).toEqual(maze.start);
      expect(maze.solution[maze.solution.length - 1]).toEqual(maze.goal);
    }
  });

  it("puts path holes in the way on straight stretches, off-center, spaced apart", () => {
    let total = 0;
    for (let level = 1; level <= 40; level++) {
      const cfg = levelConfig(level);
      const maze = generateLevel(level);
      const pathHoles = maze.holes.filter((h) => h.onPath);
      total += pathHoles.length;
      expect(pathHoles.length).toBeLessThanOrEqual(cfg.pathHoles);
      const indices: number[] = [];
      for (const h of pathHoles) {
        const k = maze.solution.findIndex((cell) => {
          const c = cellCenter(cell, maze.cols, maze.rows, maze.cellSize);
          return Math.abs(h.x - c.x) < maze.cellSize / 2 && Math.abs(h.z - c.z) < maze.cellSize / 2;
        });
        expect(k).toBeGreaterThanOrEqual(2); // on the route, not next to the start
        expect(k).toBeLessThanOrEqual(maze.solution.length - 3); // nor next to the goal
        const a = maze.solution[k - 1];
        const b = maze.solution[k + 1];
        expect(a.col === b.col || a.row === b.row).toBe(true); // straight stretch, not a corner
        const cellBits = maze.passages[maze.solution[k].row][maze.solution[k].col];
        expect([N, E, S, W].filter((b) => cellBits & b).length).toBe(2); // plain corridor, no side branch
        const c = cellCenter(maze.solution[k], maze.cols, maze.rows, maze.cellSize);
        const off = Math.hypot(h.x - c.x, h.z - c.z);
        expect(off).toBeCloseTo(Math.min(cfg.pathOffset, maze.cellSize / 2 - maze.wallThickness / 2 - h.radius - 0.02), 9);
        // Offset is across the corridor, leaving the other side open.
        if (a.col === b.col) expect(h.z).toBeCloseTo(c.z, 9);
        else expect(h.x).toBeCloseTo(c.x, 9);
        indices.push(k);
      }
      indices.sort((x, y) => x - y);
      for (let i = 1; i < indices.length; i++) expect(indices[i] - indices[i - 1]).toBeGreaterThanOrEqual(3);
    }
    expect(total).toBeGreaterThan(30); // the route really does have holes on it
  });

  it("keeps trap holes off the route", () => {
    for (let level = 1; level <= 15; level++) {
      const maze = generateLevel(level);
      for (const h of maze.holes.filter((x) => !x.onPath)) {
        for (const cell of maze.solution) {
          const c = cellCenter(cell, maze.cols, maze.rows, maze.cellSize);
          expect(Math.hypot(h.x - c.x, h.z - c.z)).toBeGreaterThanOrEqual(maze.cellSize * 0.75);
        }
      }
    }
  });

  it("places the requested number of trap holes when there is room", () => {
    const maze = generateMaze(7, 8, 4, 99);
    expect(maze.holes.filter((h) => !h.onPath).length).toBe(4);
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

describe("gems", () => {
  it("places the configured gems, spread out, about half of them off the route", () => {
    for (let level = 1; level <= 15; level++) {
      const cfg = levelConfig(level);
      const maze = generateLevel(level);
      expect(maze.gems.length).toBe(cfg.gems);
      expect(maze.gems.filter((g) => g.detour).length).toBeGreaterThanOrEqual(Math.min(1, cfg.gems));
      const route = new Set(maze.solution.map((c) => `${c.col},${c.row}`));
      for (const [i, g] of maze.gems.entries()) {
        expect(route.has(`${g.cell.col},${g.cell.row}`)).toBe(!g.detour);
        for (const other of maze.gems.slice(i + 1)) {
          expect(Math.abs(g.cell.col - other.cell.col) + Math.abs(g.cell.row - other.cell.row)).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it("never shares a cell with a hole, and no hole sits on the way to a gem", () => {
    for (let level = 1; level <= 15; level++) {
      const maze = generateLevel(level);
      const half = maze.cellSize / 2;
      const holeIn = (cell: { col: number; row: number }) => {
        const c = cellCenter(cell, maze.cols, maze.rows, maze.cellSize);
        return maze.holes.some((h) => Math.abs(h.x - c.x) < half && Math.abs(h.z - c.z) < half);
      };
      const route = new Set(maze.solution.map((c) => `${c.col},${c.row}`));
      for (const g of maze.gems) {
        expect(holeIn(g.cell)).toBe(false);
        if (!g.detour) continue;
        // Walk from the gem back to the route: no hole may be in that branch.
        for (const step of findPath(maze.passages, g.cell, maze.start)) {
          if (route.has(`${step.col},${step.row}`)) break;
          expect(holeIn(step)).toBe(false);
        }
      }
    }
  });
});

describe("gem tour", () => {
  it("has no trap hole anywhere on it, in every world style (levels 1-40)", () => {
    for (let level = 1; level <= 40; level++) {
      const maze = generateLevel(level);
      const half = maze.cellSize / 2;
      const tour = tourCells(maze.passages, maze.solution, maze.start, maze.goal, maze.gems.map((g) => g.cell));
      for (const cell of tour) {
        const c = cellCenter(cell, maze.cols, maze.rows, maze.cellSize);
        const traps = maze.holes.filter((h) => !h.onPath && Math.abs(h.x - c.x) < half && Math.abs(h.z - c.z) < half);
        expect(traps, `level ${level} cell ${cell.col},${cell.row}`).toEqual([]);
      }
    }
  });
});

describe("hole placement", () => {
  it("never overlaps a wall and pushes dead-end holes away from the opening", () => {
    for (let level = 1; level <= 12; level++) {
      const maze = generateLevel(level);
      for (const h of maze.holes) {
        for (const w of maze.walls) {
          const qx = Math.max(w.x - w.w / 2, Math.min(h.x, w.x + w.w / 2));
          const qz = Math.max(w.z - w.d / 2, Math.min(h.z, w.z + w.d / 2));
          expect(Math.hypot(h.x - qx, h.z - qz)).toBeGreaterThanOrEqual(h.radius);
        }
        if (h.onPath) continue; // checked above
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
      expect(cur.pathHoles).toBeGreaterThanOrEqual(prev.pathHoles);
      expect(cur.trapHoles).toBeGreaterThanOrEqual(prev.trapHoles);
      expect(cur.pathOffset).toBeLessThanOrEqual(prev.pathOffset);
      prev = cur;
    }
    expect(levelConfig(50).cols).toBeLessThanOrEqual(11);
    expect(levelConfig(50).rows).toBeLessThanOrEqual(13);
  });
});
