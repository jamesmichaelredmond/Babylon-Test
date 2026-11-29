/** Best times and unlocked level, kept in localStorage. Storage can be missing or throw. */
export interface Progress {
  /** Highest level unlocked. */
  maxLevel: number;
  /** Best clear time per level, seconds. */
  best: Record<number, number>;
  /** Most stars earned per level (1-3). */
  stars: Record<number, number>;
  /** Best time per daily maze, keyed by YYYYMMDD. */
  daily: Record<number, number>;
}

const KEY = "tilt-marble-maze.progress.v1";

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Progress>;
      return {
        maxLevel: Math.max(1, Math.floor(Number(p.maxLevel) || 1)),
        best: typeof p.best === "object" && p.best ? p.best : {},
        stars: typeof p.stars === "object" && p.stars ? p.stars : {},
        daily: typeof p.daily === "object" && p.daily ? p.daily : {},
      };
    }
  } catch {
    /* private mode, disabled storage, or corrupt data */
  }
  return { maxLevel: 1, best: {}, stars: {}, daily: {} };
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

export function totalStars(p: Progress): number {
  return Object.values(p.stars).reduce((a, b) => a + b, 0);
}
