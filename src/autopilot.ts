/**
 * A simple controller that steers the marble along the solution path, sidestepping holes in the
 * way. Used to prove levels are beatable (unit tests and ?debug browser runs), not in normal play.
 */
import { cellCenter, findPath, type Cell, type MazeLayout } from "./maze";
import { DEFAULT_PARAMS, type MarbleState } from "./physics";

export class Autopilot {
  readonly waypoints: { x: number; z: number }[];
  private idx = 1;

  constructor(
    layout: MazeLayout,
    private cruise = 2.2,
  ) {
    const half = layout.cellSize / 2;
    // Hug the far wall when passing a hole: as far from the centerline as the marble fits.
    const pass = half - layout.wallThickness / 2 - DEFAULT_PARAMS.radius - 0.03;
    this.waypoints = Autopilot.tour(layout).map((cell) => {
      const c = cellCenter(cell, layout.cols, layout.rows, layout.cellSize);
      const hole = layout.holes.find((h) => h.onPath && Math.abs(h.x - c.x) < half && Math.abs(h.z - c.z) < half);
      if (!hole) return c;
      const dx = c.x - hole.x;
      const dz = c.z - hole.z;
      const d = Math.hypot(dx, dz) || 1;
      return { x: c.x + (dx / d) * pass, z: c.z + (dz / d) * pass };
    });
  }

  /**
   * Cells to visit: start, each gem in the order its branch leaves the route (detouring in and
   * back out), then the goal.
   */
  static tour(layout: MazeLayout): Cell[] {
    const key = (c: Cell) => `${c.col},${c.row}`;
    const routeIndex = new Map(layout.solution.map((c, i) => [key(c), i]));
    const attach = (cell: Cell) => {
      for (const step of findPath(layout.passages, cell, layout.start)) {
        const i = routeIndex.get(key(step));
        if (i !== undefined) return i;
      }
      return 0;
    };
    const ordered = [...layout.gems].sort((a, b) => attach(a.cell) - attach(b.cell));
    const cells: Cell[] = [layout.start];
    for (const target of [...ordered.map((g) => g.cell), layout.goal]) {
      const leg = findPath(layout.passages, cells[cells.length - 1], target);
      cells.push(...leg.slice(1));
    }
    return cells;
  }

  get done(): boolean {
    return this.idx >= this.waypoints.length - 1;
  }

  /** Normalized tilt (-1..1 per axis) to apply this frame. */
  tilt(s: MarbleState): { x: number; z: number } {
    while (this.idx < this.waypoints.length - 1) {
      const w = this.waypoints[this.idx];
      if (Math.hypot(w.x - s.x, w.z - s.z) < 0.3) this.idx++;
      else break;
    }
    const t = this.waypoints[this.idx];
    const dx = t.x - s.x;
    const dz = t.z - s.z;
    const d = Math.hypot(dx, dz) || 1;
    const speed = Math.min(this.cruise, d * 2.2);
    const k = 0.7;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    return { x: clamp(((dx / d) * speed - s.vx) * k), z: clamp(((dz / d) * speed - s.vz) * k) };
  }
}
