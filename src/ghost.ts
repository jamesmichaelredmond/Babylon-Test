/**
 * Ghost runs: the marble's path is sampled at a fixed rate against level time (which only runs
 * while rolling), saved for your best clear of each level, and replayed as a see-through marble
 * you can race. Samples are quantized to centimetres and stored as base64 Int16 pairs, so a
 * minute-long run is about 10 KB.
 */

import { MAZE_VERSION } from "./maze";

export const GHOST_HZ = 30;

export class GhostRecorder {
  private xs: number[] = [];
  private zs: number[] = [];

  /** Call every frame while playing; records a sample whenever level time crosses the next tick. */
  record(elapsed: number, x: number, z: number): void {
    while (this.xs.length <= elapsed * GHOST_HZ) {
      this.xs.push(x);
      this.zs.push(z);
    }
  }

  get samples(): number {
    return this.xs.length;
  }

  encode(): string {
    const data = new Int16Array(this.xs.length * 2);
    for (let i = 0; i < this.xs.length; i++) {
      data[i * 2] = clamp16(Math.round(this.xs[i] * 100));
      data[i * 2 + 1] = clamp16(Math.round(this.zs[i] * 100));
    }
    return bytesToBase64(new Uint8Array(data.buffer));
  }
}

export class GhostPlayback {
  private constructor(private data: Int16Array) {}

  static decode(s: string): GhostPlayback | null {
    try {
      const bytes = base64ToBytes(s);
      if (bytes.length < 4 || bytes.length % 4 !== 0) return null;
      return new GhostPlayback(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2));
    } catch {
      return null;
    }
  }

  get duration(): number {
    return (this.data.length / 2 - 1) / GHOST_HZ;
  }

  /** Position at a level time, interpolated between samples; clamps to the ends. */
  at(t: number): { x: number; z: number } {
    const n = this.data.length / 2;
    const f = Math.max(0, Math.min(n - 1, t * GHOST_HZ));
    const i = Math.floor(f);
    const j = Math.min(n - 1, i + 1);
    const k = f - i;
    const x0 = this.data[i * 2] / 100;
    const z0 = this.data[i * 2 + 1] / 100;
    const x1 = this.data[j * 2] / 100;
    const z1 = this.data[j * 2 + 1] / 100;
    // A jump of more than a couple of units between samples is a respawn: don't slide across.
    if (Math.hypot(x1 - x0, z1 - z0) > 2) return k < 0.5 ? { x: x0, z: z0 } : { x: x1, z: z1 };
    return { x: x0 + (x1 - x0) * k, z: z0 + (z1 - z0) * k };
  }
}

const clamp16 = (v: number) => Math.max(-32768, Math.min(32767, v));

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Keyed by maze generator version too, so a ghost never replays on a different layout.
const key = (id: number | string) => `tilt-marble-maze.ghost.m${MAZE_VERSION}.${id}`;

export function loadGhost(id: number | string): GhostPlayback | null {
  try {
    const s = localStorage.getItem(key(id));
    return s ? GhostPlayback.decode(s) : null;
  } catch {
    return null;
  }
}

export function saveGhost(id: number | string, rec: GhostRecorder): void {
  try {
    localStorage.setItem(key(id), rec.encode());
  } catch {
    /* storage full or unavailable: the ghost is a nice-to-have */
  }
}
