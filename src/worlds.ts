/**
 * Worlds: every 5 levels the board changes look and gets a physics twist. After the fourth world
 * they cycle, with the maze difficulty still climbing. Pure data (no Babylon), so tests can use
 * the physics side directly.
 */
import { DEFAULT_PARAMS, type PhysicsParams } from "./physics";

export type WorldId = "oak" | "marble" | "ice" | "night";

export interface World {
  id: WorldId;
  name: string;
  /** One-line description of the twist, shown when you enter the world. */
  twist: string;
  physics: PhysicsParams;
}

export const LEVELS_PER_WORLD = 5;

export const WORLDS: World[] = [
  {
    id: "oak",
    name: "Oak Workshop",
    twist: "Where it all starts. Mind the holes.",
    physics: DEFAULT_PARAMS,
  },
  {
    id: "marble",
    name: "Marble Hall",
    twist: "Rubber walls: everything bounces.",
    physics: { ...DEFAULT_PARAMS, restitution: 0.72 },
  },
  {
    id: "ice",
    name: "Frozen Lake",
    twist: "Ice: the marble slides and won't stop easily.",
    physics: { ...DEFAULT_PARAMS, rollingDrag: 0.06, restitution: 0.22 },
  },
  {
    id: "night",
    name: "Midnight",
    twist: "Lights out. Your marble carries the only light.",
    physics: DEFAULT_PARAMS,
  },
];

export function worldIndex(level: number): number {
  return Math.floor((Math.max(1, level) - 1) / LEVELS_PER_WORLD) % WORLDS.length;
}

export function worldFor(level: number): World {
  return WORLDS[worldIndex(level)];
}

/** True for the first level of each world, where the world intro is shown. */
export function isWorldStart(level: number): boolean {
  return (Math.max(1, level) - 1) % LEVELS_PER_WORLD === 0;
}

/** The daily maze cycles through the worlds, one per day. */
export function worldForDaily(id: number): World {
  const y = Math.floor(id / 10000);
  const m = Math.floor((id % 10000) / 100) - 1;
  const d = id % 100;
  const days = Math.floor(Date.UTC(y, m, d) / 86_400_000);
  return WORLDS[((days % WORLDS.length) + WORLDS.length) % WORLDS.length];
}
