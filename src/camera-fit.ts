/**
 * Camera framing: finds the closest camera distance (and a small target shift) that keeps the
 * whole board on screen at every tilt the player can reach. Pure math on Babylon's matrix
 * helpers, so it's unit tested without a browser.
 */
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";

export interface FitInput {
  /** Half extents of the board slab, rim included. */
  halfW: number;
  halfD: number;
  /** Lowest and highest points of the board (slab bottom, wall tops). */
  yMin: number;
  yMax: number;
  maxTilt: number;
  /** ArcRotateCamera angles and vertical field of view. */
  alpha: number;
  beta: number;
  fov: number;
  /** Viewport width / height. */
  aspect: number;
  /** Usable screen region in normalized device coordinates (-1..1). */
  safe: { left: number; right: number; bottom: number; top: number };
}

export interface FitResult {
  radius: number;
  targetZ: number;
}

/** Board corners at every extreme tilt (including both axes at full tilt at once). */
export function tiltedCorners(i: FitInput, tiltSteps = [-1, 0, 1]): Vector3[] {
  const corners: Vector3[] = [];
  for (const x of [-i.halfW, i.halfW])
    for (const z of [-i.halfD, i.halfD]) for (const y of [i.yMin, i.yMax]) corners.push(new Vector3(x, y, z));

  const out: Vector3[] = [];
  for (const tx of tiltSteps) {
    for (const tz of tiltSteps) {
      // Same mapping as Game.update: rotation.x = tiltZ, rotation.z = -tiltX.
      const m = Matrix.RotationYawPitchRoll(0, tz * i.maxTilt, -tx * i.maxTilt);
      for (const c of corners) out.push(Vector3.TransformCoordinates(c, m));
    }
  }
  return out;
}

function cameraMatrices(i: FitInput, radius: number, targetZ: number): { view: Matrix; proj: Matrix } {
  const target = new Vector3(0, 0, targetZ);
  // ArcRotateCamera position formula.
  const pos = new Vector3(
    target.x + radius * Math.cos(i.alpha) * Math.sin(i.beta),
    target.y + radius * Math.cos(i.beta),
    target.z + radius * Math.sin(i.alpha) * Math.sin(i.beta),
  );
  return {
    view: Matrix.LookAtLH(pos, target, Vector3.Up()),
    proj: Matrix.PerspectiveFovLH(i.fov, i.aspect, 0.1, 2000),
  };
}

export interface Projected {
  x: number;
  y: number;
  /** Distance in front of the camera. Points with depth <= 0 are behind it and their x/y are meaningless. */
  depth: number;
}

/** Normalized device coordinates (plus view depth) of points for a given camera. */
export function projectAll(i: FitInput, points: Vector3[], radius: number, targetZ: number): Projected[] {
  const { view, proj } = cameraMatrices(i, radius, targetZ);
  return points.map((p) => {
    const v = Vector3.TransformCoordinates(p, view);
    const c = Vector3.TransformCoordinates(v, proj);
    return { x: c.x, y: c.y, depth: v.z };
  });
}

function fits(i: FitInput, pts: Projected[]): boolean {
  const s = i.safe;
  return pts.every((p) => p.depth > 0.5 && p.x >= s.left && p.x <= s.right && p.y >= s.bottom && p.y <= s.top);
}

function minRadius(i: FitInput, points: Vector3[], targetZ: number): number {
  // Start outside the board's bounding sphere; closer than that some corners are behind the camera,
  // and projected coordinates of points behind the camera flip sign and can look "on screen".
  let lo = Math.max(...points.map((p) => p.length()));
  let hi = lo * 1.5;
  // Grow until it fits, then binary search.
  while (!fits(i, projectAll(i, points, hi, targetZ))) {
    lo = hi;
    hi *= 2;
    if (hi > 5000) return hi;
  }
  for (let k = 0; k < 28; k++) {
    const mid = (lo + hi) / 2;
    if (fits(i, projectAll(i, points, mid, targetZ))) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Closest framing that keeps every tilted corner inside the safe area. */
export function fitCamera(input: FitInput): FitResult {
  // Corners at in-between tilts can bulge very slightly past the extremes; keep a hair of slack.
  const pad = 0.01;
  const s = input.safe;
  const i: FitInput = {
    ...input,
    safe: { left: s.left + pad, right: s.right - pad, bottom: s.bottom + pad, top: s.top - pad },
  };
  const points = tiltedCorners(i);
  let best: FitResult = { radius: Infinity, targetZ: 0 };
  // Slide the look-at point along the board's depth to use asymmetric space (the HUD) well.
  const steps = 24;
  for (let k = 0; k <= steps; k++) {
    const targetZ = (-0.35 + (0.7 * k) / steps) * i.halfD;
    const radius = minRadius(i, points, targetZ);
    if (radius < best.radius) best = { radius, targetZ };
  }
  return best;
}
