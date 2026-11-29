/**
 * Marble physics in board-local space (the xz plane of the board).
 *
 * Rather than tilting a physics body (which tends to make marbles tunnel or jitter), the board
 * stays flat in physics space and the tilt is applied as a sideways component of gravity.
 * The renderer then rotates the whole board so it *looks* tilted. Pure logic, unit tested.
 */
import type { Hole, Rect } from "./maze";

export interface MarbleState {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface PhysicsParams {
  radius: number;
  /** Gravity in world units / s^2. Tuned for feel, not realism (cells are 2.5 units wide). */
  gravity: number;
  /** Fraction of velocity lost per second to rolling resistance. */
  rollingDrag: number;
  /** Bounciness against walls, 0..1. */
  restitution: number;
  maxSpeed: number;
  /** Fixed physics step in seconds. */
  fixedStep: number;
}

export const DEFAULT_PARAMS: PhysicsParams = {
  radius: 0.42,
  gravity: 60,
  rollingDrag: 0.45,
  restitution: 0.35,
  maxSpeed: 16,
  fixedStep: 1 / 240,
};

/** Steepest board tilt, in radians. */
export const MAX_TILT = (14 * Math.PI) / 180;
/** How quickly the board follows the input (per second); higher = snappier. */
export const TILT_RESPONSE = 12;

/** A solid rolling sphere accelerates at 5/7 g sin(theta) down a slope. */
const ROLLING_FACTOR = 5 / 7;

export interface StepEvents {
  /** Largest wall impact speed (normal component) seen during this update, 0 if none. */
  impact: number;
  /** Wall normal of that impact (points from the wall toward the marble). */
  impactNx: number;
  impactNz: number;
  /** Index of the hole the marble fell into, or -1. */
  fellInto: number;
}

/**
 * Pushes the marble out of a wall box if overlapping, and reflects its velocity.
 * Returns the normal impact speed (>0 if it was moving into the wall).
 */
export function collideRect(
  s: MarbleState,
  r: Rect,
  radius: number,
  restitution: number,
  normalOut?: { x: number; z: number },
): number {
  const minX = r.x - r.w / 2;
  const maxX = r.x + r.w / 2;
  const minZ = r.z - r.d / 2;
  const maxZ = r.z + r.d / 2;

  const qx = Math.max(minX, Math.min(s.x, maxX));
  const qz = Math.max(minZ, Math.min(s.z, maxZ));
  let dx = s.x - qx;
  let dz = s.z - qz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= radius * radius) return 0;

  let nx: number;
  let nz: number;
  if (distSq > 1e-12) {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    nz = dz / dist;
    s.x = qx + nx * radius;
    s.z = qz + nz * radius;
  } else {
    // Center is inside the box: push out along the axis of least penetration.
    const pen = [
      { v: s.x - minX, nx: -1, nz: 0 },
      { v: maxX - s.x, nx: 1, nz: 0 },
      { v: s.z - minZ, nx: 0, nz: -1 },
      { v: maxZ - s.z, nx: 0, nz: 1 },
    ].sort((a, b) => a.v - b.v)[0];
    nx = pen.nx;
    nz = pen.nz;
    if (nx !== 0) s.x = nx < 0 ? minX - radius : maxX + radius;
    else s.z = nz < 0 ? minZ - radius : maxZ + radius;
  }

  const vn = s.vx * nx + s.vz * nz;
  if (vn < 0) {
    s.vx -= (1 + restitution) * vn * nx;
    s.vz -= (1 + restitution) * vn * nz;
    if (normalOut) {
      normalOut.x = nx;
      normalOut.z = nz;
    }
    return -vn;
  }
  return 0;
}

/**
 * Advances the marble by one fixed step.
 * tiltX > 0 rolls the marble toward +x, tiltZ > 0 rolls it toward +z (radians).
 */
export function stepMarble(
  s: MarbleState,
  tiltX: number,
  tiltZ: number,
  walls: Rect[],
  holes: Hole[],
  p: PhysicsParams,
  events: StepEvents,
): void {
  const dt = p.fixedStep;
  let ax = ROLLING_FACTOR * p.gravity * Math.sin(tiltX);
  let az = ROLLING_FACTOR * p.gravity * Math.sin(tiltZ);

  // Holes have a lip: once the marble's edge is over the hole it gets pulled toward the middle.
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    const dx = h.x - s.x;
    const dz = h.z - s.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const lip = h.radius + p.radius * 0.35;
    if (dist < lip && dist > 1e-6) {
      const pull = p.gravity * 0.9 * (1 - dist / lip);
      ax += (dx / dist) * pull;
      az += (dz / dist) * pull;
    }
    if (dist < h.radius * 0.6) {
      events.fellInto = i;
      return;
    }
  }

  s.vx += ax * dt;
  s.vz += az * dt;

  const drag = Math.max(0, 1 - p.rollingDrag * dt);
  s.vx *= drag;
  s.vz *= drag;

  const speed = Math.hypot(s.vx, s.vz);
  if (speed > p.maxSpeed) {
    s.vx *= p.maxSpeed / speed;
    s.vz *= p.maxSpeed / speed;
  }

  s.x += s.vx * dt;
  s.z += s.vz * dt;

  // Two passes so a marble wedged into a corner settles against both walls.
  const n = { x: 0, z: 0 };
  for (let pass = 0; pass < 2; pass++) {
    for (const w of walls) {
      const imp = collideRect(s, w, p.radius, p.restitution, n);
      if (imp > events.impact) {
        events.impact = imp;
        events.impactNx = n.x;
        events.impactNz = n.z;
      }
    }
  }
}

/** Fixed-timestep driver. Keeps leftover time in the returned accumulator. */
export class MarbleSim {
  state: MarbleState;
  private accumulator = 0;

  constructor(
    x: number,
    z: number,
    public walls: Rect[],
    public holes: Hole[],
    public params: PhysicsParams = DEFAULT_PARAMS,
  ) {
    this.state = { x, z, vx: 0, vz: 0 };
  }

  reset(x: number, z: number): void {
    this.state = { x, z, vx: 0, vz: 0 };
    this.accumulator = 0;
  }

  update(dt: number, tiltX: number, tiltZ: number): StepEvents {
    const events: StepEvents = { impact: 0, impactNx: 0, impactNz: 0, fellInto: -1 };
    // Clamp huge frame gaps (tab switches) so the marble doesn't teleport.
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator >= this.params.fixedStep) {
      this.accumulator -= this.params.fixedStep;
      stepMarble(this.state, tiltX, tiltZ, this.walls, this.holes, this.params, events);
      if (events.fellInto >= 0) break;
    }
    return events;
  }
}
