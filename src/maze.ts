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
  /** True for holes placed in the way on the solution route (offset to one side of the corridor). */
  onPath: boolean;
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
  /** Pick-ups that must all be collected before the goal opens. */
  gems: Gem[];
}

export interface Gem {
  x: number;
  z: number;
  cell: Cell;
  /** True if the gem sits off the route, so getting it means a detour. */
  detour: boolean;
}

/**
 * Bump when generation changes so layouts differ: saved ghosts are keyed by it, so an old ghost
 * is never replayed on a new layout.
 */
export const MAZE_VERSION = 5;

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

/**
 * Maze styles. Each world uses one, so worlds play differently, not just look different:
 * - "winding": recursive backtracker; long twisty corridors, few branches.
 * - "branchy": randomized Prim's; lots of short side branches and junctions.
 * - "straight": backtracker that prefers to keep going the same way; long straightaways.
 * - "loops": winding, then some dead ends are knocked through to make loops (more than one way).
 */
export type MazeStyle = "winding" | "branchy" | "straight" | "loops";

/** Carves a maze. Returns passage bit flags per cell. Every style connects every cell. */
export function carveMaze(cols: number, rows: number, rand: () => number, style: MazeStyle = "winding"): number[][] {
  if (cols < 2 || rows < 2) throw new Error("Maze must be at least 2x2");
  const passages: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  const visited: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false));
  const inBounds = (c: number, r: number) => c >= 0 && c < cols && r >= 0 && r < rows;
  const link = (a: Cell, d: (typeof DIRS)[number]) => {
    passages[a.row][a.col] |= d.bit;
    passages[a.row + d.dr][a.col + d.dc] |= d.opposite;
  };

  if (style === "branchy") {
    // Randomized Prim's: grow from a random frontier cell each step.
    const frontier: { from: Cell; d: (typeof DIRS)[number] }[] = [];
    const visit = (c: Cell) => {
      visited[c.row][c.col] = true;
      for (const d of DIRS) {
        const nc = c.col + d.dc;
        const nr = c.row + d.dr;
        if (inBounds(nc, nr) && !visited[nr][nc]) frontier.push({ from: c, d });
      }
    };
    visit({ col: 0, row: rows - 1 });
    while (frontier.length) {
      const i = Math.floor(rand() * frontier.length);
      const { from, d } = frontier[i];
      frontier[i] = frontier[frontier.length - 1];
      frontier.pop();
      const to = { col: from.col + d.dc, row: from.row + d.dr };
      if (visited[to.row][to.col]) continue;
      link(from, d);
      visit(to);
    }
    return passages;
  }

  // Backtracker (winding / straight / loops).
  const stack: { cell: Cell; lastDir: number }[] = [{ cell: { col: 0, row: rows - 1 }, lastDir: -1 }];
  visited[rows - 1][0] = true;
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const cur = top.cell;
    const options = DIRS.map((d, i) => ({ d, i })).filter(({ d }) => {
      const c = cur.col + d.dc;
      const r = cur.row + d.dr;
      return inBounds(c, r) && !visited[r][c];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    let pick = options[Math.floor(rand() * options.length)];
    if (style === "straight") {
      const same = options.find((o) => o.i === top.lastDir);
      if (same && rand() < 0.75) pick = same;
    }
    const next = { col: cur.col + pick.d.dc, row: cur.row + pick.d.dr };
    link(cur, pick.d);
    visited[next.row][next.col] = true;
    stack.push({ cell: next, lastDir: pick.i });
  }

  if (style === "loops") {
    // Braid: open a wall at roughly a third of the dead ends, creating loops.
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const p = passages[r][c];
        const open = DIRS.filter((d) => p & d.bit).length;
        if (open !== 1 || rand() > 0.35) continue;
        const closed = DIRS.filter((d) => !(p & d.bit) && inBounds(c + d.dc, r + d.dr));
        if (closed.length) link({ col: c, row: r }, closed[Math.floor(rand() * closed.length)]);
      }
    }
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
  /** Holes placed in the way on the solution path. */
  pathHoles: number;
  /** How far path holes sit off the corridor centerline. Smaller = narrower gap past them. */
  pathOffset: number;
  /** Trap holes in side branches. */
  trapHoles: number;
  /** Gems to collect before the goal opens. */
  gems: number;
  /** Seconds allowed to finish. */
  timeLimit: number;
  seed: number;
  style: MazeStyle;
}

/** Maze style per world, in world order (Oak, Marble, Ice, Midnight). */
export const WORLD_STYLES: MazeStyle[] = ["winding", "branchy", "straight", "loops"];

/** Difficulty curve: mazes grow, more holes sit on the route, and the gaps past them narrow. */
export function levelConfig(level: number, seedBase = 1337): LevelConfig {
  const l = Math.max(1, Math.floor(level));
  // Capped narrower than tall so big levels still read well on a portrait phone.
  const cols = Math.min(4 + l, 8);
  const rows = Math.min(5 + l, 13);
  // After the first lap of the four worlds (20 levels), each further lap narrows the gaps past
  // holes, adds holes on the route, and tightens the clock.
  const lap = Math.floor((l - 1) / 20);
  const pathHoles = Math.min(1 + l, 12 + lap * 2, 16);
  const pathOffset = Math.max(0.38 - lap * 0.03, 0.52 - (l - 1) * 0.02, 0.32);
  const trapHoles = Math.min(1 + Math.floor(l * 0.75), 8);
  const gems = Math.min(2 + Math.floor(l / 2), 7 + Math.min(lap, 1));
  const cells = cols * rows;
  const clock = Math.max(0.75, 1 - lap * 0.1);
  const timeLimit = Math.round((20 + cells * 0.9 + pathHoles * 2.5 + trapHoles + gems * 6) * clock);
  const style = WORLD_STYLES[Math.floor((l - 1) / 5) % WORLD_STYLES.length];
  return { cols, rows, pathHoles, pathOffset, trapHoles, gems, timeLimit, seed: seedBase + l * 7919, style };
}

export const CELL_SIZE = 2.5;
export const WALL_THICKNESS = 0.3;
export const HOLE_RADIUS = 0.55;
/** Marble center within this distance of the goal center wins the level. */
export const GOAL_RADIUS = 0.55;
/** Marble center within this distance of a gem picks it up. */
export const PICKUP_RADIUS = 0.6;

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
  return { x: center.x, z: center.z, radius: holeRadius, onPath: false };
}

/**
 * The guaranteed-safe tour: start, then each gem in the order its branch leaves the route
 * (detouring in and back out), then the goal. Trap holes are never placed on these cells, and the
 * autopilot drives exactly this tour.
 */
export function tourCells(passages: number[][], solution: Cell[], start: Cell, goal: Cell, gemCells: Cell[]): Cell[] {
  const key = (c: Cell) => `${c.col},${c.row}`;
  const routeIndex = new Map(solution.map((c, i) => [key(c), i]));
  const attach = (cell: Cell) => {
    for (const step of findPath(passages, cell, start)) {
      const i = routeIndex.get(key(step));
      if (i !== undefined) return i;
    }
    return 0;
  };
  const ordered = [...gemCells].sort((a, b) => attach(a) - attach(b));
  const cells: Cell[] = [start];
  for (const target of [...ordered, goal]) {
    const leg = findPath(passages, cells[cells.length - 1], target);
    cells.push(...leg.slice(1));
  }
  return cells;
}

export interface MazeOptions {
  style?: MazeStyle;
  /** Gems to collect before the goal opens. */
  gems?: number;
  /** Holes placed in the way on straight stretches of the solution path. */
  pathHoles?: number;
  /** Distance of path holes from the corridor centerline. */
  pathOffset?: number;
  cellSize?: number;
  wallThickness?: number;
  holeRadius?: number;
}

/** Builds a complete, solvable level layout. `holeCount` is the number of side-branch trap holes. */
export function generateMaze(cols: number, rows: number, holeCount: number, seed: number, opts: MazeOptions = {}): MazeLayout {
  const cellSize = opts.cellSize ?? CELL_SIZE;
  const wallThickness = opts.wallThickness ?? WALL_THICKNESS;
  const holeRadius = opts.holeRadius ?? HOLE_RADIUS;
  // Keep path holes fully inside the corridor (not overlapping a wall).
  const maxOffset = cellSize / 2 - wallThickness / 2 - holeRadius - 0.02;
  const pathOffset = Math.min(opts.pathOffset ?? 0.45, maxOffset);

  const rand = mulberry32(seed);
  const passages = carveMaze(cols, rows, rand, opts.style ?? "winding");
  const start: Cell = { col: 0, row: rows - 1 }; // near-left corner
  const goal: Cell = { col: cols - 1, row: 0 }; // far-right corner
  const solution = findPath(passages, start, goal);
  const walls = buildWalls(passages, cellSize, wallThickness);
  const holes: Hole[] = [];

  // 1) Holes in the way: on straight stretches of the route (not corners, not next to the start
  //    or goal), pushed to one side so there's always a gap to slip past on the other side.
  //    At least two path cells apart so there's room to recover between them.
  const straight: number[] = [];
  for (let k = 2; k < solution.length - 2; k++) {
    const a = solution[k - 1];
    const b = solution[k + 1];
    const cell = solution[k];
    // A plain corridor: straight through, and no side openings. (A T-junction can look straight
    // along the route while a branch leaves sideways; a hole pushed to that side would block it.)
    const openings = DIRS.filter((d) => passages[cell.row][cell.col] & d.bit).length;
    if ((a.col === b.col || a.row === b.row) && openings === 2) straight.push(k);
  }
  for (let k = straight.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    [straight[k], straight[j]] = [straight[j], straight[k]];
  }
  const usedPath: number[] = [];
  for (const k of straight) {
    if (usedPath.length >= (opts.pathHoles ?? 0)) break;
    if (usedPath.some((u) => Math.abs(u - k) < 3)) continue;
    usedPath.push(k);
    const cell = solution[k];
    const runsAlongZ = solution[k - 1].col === solution[k + 1].col; // corridor runs along z
    const side = rand() < 0.5 ? -1 : 1;
    const c = cellCenter(cell, cols, rows, cellSize);
    holes.push({
      x: runsAlongZ ? c.x + side * pathOffset : c.x,
      z: runsAlongZ ? c.z : c.z + side * pathOffset,
      radius: holeRadius,
      onPath: true,
    });
  }

  // 2) Gems. Roughly half on the route (in cells without a hole) and half at the ends of side
  //    branches a few cells off the route, so collecting them means a detour. Traps are placed
  //    afterwards and never on the way to a gem.
  const key = (c: Cell) => `${c.col},${c.row}`;
  const routeKeys = new Set(solution.map(key));
  const holeCells = new Set(usedPath.map((k) => key(solution[k])));
  const gemCount = opts.gems ?? 0;
  const gems: Gem[] = [];
  const reserved = new Set<string>(routeKeys); // cells that must stay hole-free (route + detours)

  // Distance from the route for every cell, and the route index each side branch hangs off.
  const branchFrom = new Map<string, { dist: number }>();
  {
    const queue: Cell[] = [...solution];
    for (const c of solution) branchFrom.set(key(c), { dist: 0 });
    while (queue.length) {
      const cur = queue.shift()!;
      const info = branchFrom.get(key(cur))!;
      for (const d of DIRS) {
        if (!(passages[cur.row][cur.col] & d.bit)) continue;
        const next = { col: cur.col + d.dc, row: cur.row + d.dr };
        if (branchFrom.has(key(next))) continue;
        branchFrom.set(key(next), { dist: info.dist + 1 });
        queue.push(next);
      }
    }
  }
  const openings = (c: Cell) => DIRS.filter((d) => passages[c.row][c.col] & d.bit).length;
  const farFromGems = (c: Cell) => gems.every((g) => Math.abs(g.cell.col - c.col) + Math.abs(g.cell.row - c.row) >= 2);

  // Side-branch gems: cells 1-4 steps off the route; dead ends first (a true detour), then nearer.
  const offRoute: Cell[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const cell = { col: c, row: r };
      const dist = branchFrom.get(key(cell))!.dist;
      if (dist >= 1 && dist <= 4) offRoute.push(cell);
    }
  const shuffle = <T,>(arr: T[]) => {
    for (let k = arr.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [arr[k], arr[j]] = [arr[j], arr[k]];
    }
    return arr;
  };
  const rank = (c: Cell) => (openings(c) === 1 ? 0 : 10) + branchFrom.get(key(c))!.dist;
  shuffle(offRoute).sort((a, b) => rank(a) - rank(b));
  const detourTarget = Math.ceil(gemCount / 2);
  for (const cell of offRoute) {
    if (gems.filter((g) => g.detour).length >= detourTarget) break;
    if (!farFromGems(cell)) continue;
    const c = cellCenter(cell, cols, rows, cellSize);
    gems.push({ x: c.x, z: c.z, cell, detour: true });
    // Reserve the branch back to the route so no trap hole blocks it.
    for (const step of findPath(passages, cell, solution[0])) {
      if (routeKeys.has(key(step))) break;
      reserved.add(key(step));
    }
  }
  // Route gems fill the rest: not at the start or goal, not in a cell with a hole.
  const routeSpots = shuffle(solution.slice(2, -2).filter((c) => !holeCells.has(key(c))));
  for (const cell of routeSpots) {
    if (gems.length >= gemCount) break;
    if (!farFromGems(cell)) continue;
    const c = cellCenter(cell, cols, rows, cellSize);
    gems.push({ x: c.x, z: c.z, cell, detour: false });
  }

  // Everything on the tour through the gems stays hole-free too. (In mazes with loops the way
  // from one gem to the next can leave the reserved branches.)
  for (const c of tourCells(passages, solution, start, goal, gems.map((g) => g.cell))) reserved.add(key(c));

  // 3) Trap holes in side branches, preferring cells right next to the route, where an
  //    overshoot at a junction ends up.
  const onPath = reserved;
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

  const count = Math.min(holeCount, candidates.length);
  for (let i = 0; i < count; i++) {
    const total = candidates.reduce((sum, c) => sum + c.weight, 0);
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
    gems,
  };
}

/** The maze for a numbered level. */
export function generateLevel(level: number): MazeLayout {
  const cfg = levelConfig(level);
  return generateMaze(cfg.cols, cfg.rows, cfg.trapHoles, cfg.seed, {
    style: cfg.style,
    gems: cfg.gems,
    pathHoles: cfg.pathHoles,
    pathOffset: cfg.pathOffset,
  });
}

/** Today's daily maze id as YYYYMMDD in the player's local time. */
export function dailyId(date = new Date()): number {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

/** The daily maze: mid-game difficulty, same layout for everyone on a given date. */
export function dailyConfig(id: number, worldIdx = 0): LevelConfig {
  const base = levelConfig(9);
  return { ...base, seed: 900_000_000 + id, style: WORLD_STYLES[worldIdx % WORLD_STYLES.length] };
}

export function generateDaily(id: number, worldIdx = 0): MazeLayout {
  const cfg = dailyConfig(id, worldIdx);
  return generateMaze(cfg.cols, cfg.rows, cfg.trapHoles, cfg.seed, {
    style: cfg.style,
    gems: cfg.gems,
    pathHoles: cfg.pathHoles,
    pathOffset: cfg.pathOffset,
  });
}
