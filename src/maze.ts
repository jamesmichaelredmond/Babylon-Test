/**
 * Procedural maze generation. Pure logic, no Babylon dependency, so it can be unit tested.
 *
 * The maze is a "perfect" maze (exactly one path between any two cells) carved with an
 * iterative recursive-backtracker. World layout: cell (col, row) has its center at
 *   x = (col - (cols - 1) / 2) * cellSize
 *   z = ((rows - 1) / 2 - row) * cellSize
 * so row 0 is the far (+z) edge of the board and the board is centered on the origin.
 */

export interface Cell {
  col: number;
  row: number;
}

export interface Rect {
  /** Center x */
  x: number;
  /** Center z */
  z: number;
  /** Full width along x */
  w: number;
  /** Full depth along z */
  d: number;
}

export interface Hole {
  x: number;
  z: number;
  radius: number;
}

export interface MazeLayout {
  cols: number;
  rows: number;
  cellSize: number;
  wallThickness: number;
  /** Board extent (outer edge of the border walls). */
  width: number;
  depth: number;
  walls: Rect[];
  holes: Hole[];
  start: Cell;
  goal: Cell;
  /** Cells from start to goal, inclusive. */
  solution: Cell[];
  /** passages[row][col] bit flags: N=1, E=2, S=4, W=8 means "open in that direction". */
  passages: number[][];
}

export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;

const DIRS = [
  { bit: N, dc: 0, dr: -1, opposite: S },
  { bit: E, dc: 1, dr: 0, opposite: W },
  { bit: S, dc: 0, dr: 1, opposite: N },
  { bit: W, dc: -1, dr: 0, opposite: E },
] as const;

/** Small fast seeded PRNG so levels are reproducible. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Carves a perfect maze. Returns passage bit flags per cell. */
export function carveMaze(cols: number, rows: number, rand: () => number): number[][] {
  if (cols < 2 || rows < 2) throw new Error("Maze must be at least 2x2");
  const passages: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  const visited: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));

  const stack: Cell[] = [{ col: 0, row: rows - 1 }];
  visited[rows - 1][0] = true;

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const options = DIRS.filter((d) => {
      const c = cur.col + d.dc;
      const r = cur.row + d.dr;
      return c >= 0 && c < cols && r >= 0 && r < rows && !visited[r][c];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const d = options[Math.floor(rand() * options.length)];
    const next = { col: cur.col + d.dc, row: cur.row + d.dr };
    passages[cur.row][cur.col] |= d.bit;
    passages[next.row][next.col] |= d.opposite;
    visited[next.row][next.col] = true;
    stack.push(next);
  }
  return passages;
}

/** Breadth-first search through open passages. Returns the path (inclusive) or [] if unreachable. */
export function findPath(passages: number[][], from: Cell, to: Cell): Cell[] {
  const rows = passages.length;
  const cols = passages[0].length;
  const prev: (Cell | null)[][] = Array.from({ length: rows }, () => new Array<Cell | null>(cols).fill(null));
  const seen: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const queue: Cell[] = [from];
  seen[from.row][from.col] = true;

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.col === to.col && cur.row === to.row) {
      const path: Cell[] = [];
      let p: Cell | null = cur;
      while (p) {
        path.push(p);
        p = prev[p.row][p.col];
      }
      return path.reverse();
    }
    for (const d of DIRS) {
      if (!(passages[cur.row][cur.col] & d.bit)) continue;
      const next = { col: cur.col + d.dc, row: cur.row + d.dr };
      if (seen[next.row][next.col]) continue;
      seen[next.row][next.col] = true;
      prev[next.row][next.col] = cur;
      queue.push(next);
    }
  }
  return [];
}

export function cellCenter(cell: Cell, cols: number, rows: number, cellSize: number): { x: number; z: number } {
  return {
    x: (cell.col - (cols - 1) / 2) * cellSize,
    z: ((rows - 1) / 2 - cell.row) * cellSize,
  };
}

/** Converts passage flags into axis-aligned wall boxes (on the xz plane). */
export function buildWalls(passages: number[][], cellSize: number, thickness: number): Rect[] {
  const rows = passages.length;
  const cols = passages[0].length;
  const walls: Rect[] = [];
  const halfW = (cols * cellSize) / 2;
  const halfD = (rows * cellSize) / 2;
  // Walls overlap the corners by half a thickness so there are no gaps the marble can catch on.
  const len = cellSize + thickness;

  // Outer border.
  walls.push({ x: 0, z: halfD, w: cols * cellSize + thickness, d: thickness });
  walls.push({ x: 0, z: -halfD, w: cols * cellSize + thickness, d: thickness });
  walls.push({ x: halfW, z: 0, w: thickness, d: rows * cellSize + thickness });
  walls.push({ x: -halfW, z: 0, w: thickness, d: rows * cellSize + thickness });

  // Interior: for each cell, a wall on its south side (if closed, and not the bottom row)
  // and on its east side (if closed, and not the last column). Covers every interior edge once.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const center = cellCenter({ col: c, row: r }, cols, rows, cellSize);
      if (r < rows - 1 && !(passages[r][c] & S)) {
        walls.push({ x: center.x, z: center.z - cellSize / 2, w: len, d: thickness });
      }
      if (c < cols - 1 && !(passages[r][c] & E)) {
        walls.push({ x: center.x + cellSize / 2, z: center.z, w: thickness, d: len });
      }
    }
  }
  return walls;
}

export interface LevelConfig {
  cols: number;
  rows: number;
  holeCount: number;
  /** Seconds allowed to finish. */
  timeLimit: number;
  seed: number;
}

/** Difficulty curve: the maze grows and gains holes each level. */
export function levelConfig(level: number, seedBase = 1337): LevelConfig {
  const l = Math.max(1, Math.floor(level));
  // Capped narrower than tall so big levels still read well on a portrait phone.
  const cols = Math.min(4 + l, 8);
  const rows = Math.min(5 + l, 13);
  const holeCount = Math.min(l === 1 ? 2 : 2 + Math.floor(l * 1.5), Math.floor((cols * rows) / 4));
  const cells = cols * rows;
  const timeLimit = Math.round(20 + cells * 0.9 + holeCount * 2);
  return { cols, rows, holeCount, timeLimit, seed: seedBase + l * 7919 };
}

/** Cell pitch. Corridors are CELL_SIZE - WALL_THICKNESS wide, roughly 2.6 marble widths. */
export const CELL_SIZE = 2.5;
export const WALL_THICKNESS = 0.3;
export const HOLE_RADIUS = 0.6;

/**
 * A hole sits in the middle of its cell, except in a dead end, where it's pushed toward the
 * closed end so it's as far as possible from the corridor the marble came along.
 */
export function placeHole(
  cell: Cell,
  passages: number[][],
  cols: number,
  rows: number,
  cellSize: number,
  wallThickness: number,
  holeRadius: number,
): Hole {
  const center = cellCenter(cell, cols, rows, cellSize);
  const open = DIRS.filter((d) => passages[cell.row][cell.col] & d.bit);
  if (open.length === 1) {
    const d = open[0];
    const shift = Math.max(0, cellSize / 2 - wallThickness / 2 - holeRadius - 0.05);
    // Move opposite the opening. Rows grow toward -z, so a row step of +1 is -z in world space.
    center.x -= d.dc * shift;
    center.z += d.dr * shift;
  }
  return { x: center.x, z: center.z, radius: holeRadius };
}

/** Builds a complete, solvable level layout. */
export function generateMaze(
  cols: number,
  rows: number,
  holeCount: number,
  seed: number,
  cellSize = CELL_SIZE,
  wallThickness = WALL_THICKNESS,
  holeRadius = HOLE_RADIUS,
): MazeLayout {
  const rand = mulberry32(seed);
  const passages = carveMaze(cols, rows, rand);
  const start: Cell = { col: 0, row: rows - 1 }; // near-left corner
  const goal: Cell = { col: cols - 1, row: 0 }; // far-right corner
  const solution = findPath(passages, start, goal);
  const walls = buildWalls(passages, cellSize, wallThickness);

  // Holes go only on cells that are NOT on the solution path and not adjacent to start/goal,
  // so every level is always completable. Prefer cells next to the solution path, where a
  // careless roll is most likely to end up.
  const onPath = new Set(solution.map((c) => `${c.col},${c.row}`));
  const nearEnds = (c: Cell) =>
    Math.abs(c.col - start.col) + Math.abs(c.row - start.row) <= 1 ||
    Math.abs(c.col - goal.col) + Math.abs(c.row - goal.row) <= 1;

  const candidates: { cell: Cell; weight: number }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = { col: c, row: r };
      if (onPath.has(`${c},${r}`) || nearEnds(cell)) continue;
      let adjacentToPath = false;
      for (const d of DIRS) {
        if ((passages[r][c] & d.bit) && onPath.has(`${c + d.dc},${r + d.dr}`)) adjacentToPath = true;
      }
      candidates.push({ cell, weight: adjacentToPath ? 3 : 1 });
    }
  }

  const holes: Hole[] = [];
  const count = Math.min(holeCount, candidates.length);
  for (let i = 0; i < count; i++) {
    const total = candidates.reduce((s, c) => s + c.weight, 0);
    let pick = rand() * total;
    let idx = 0;
    while (idx < candidates.length - 1 && pick >= candidates[idx].weight) {
      pick -= candidates[idx].weight;
      idx++;
    }
    const { cell } = candidates.splice(idx, 1)[0];
    holes.push(placeHole(cell, passages, cols, rows, cellSize, wallThickness, holeRadius));
  }

  return {
    cols,
    rows,
    cellSize,
    wallThickness,
    width: cols * cellSize + wallThickness,
    depth: rows * cellSize + wallThickness,
    walls,
    holes,
    start,
    goal,
    solution,
    passages,
  };
}
