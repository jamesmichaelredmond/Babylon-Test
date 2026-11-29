/** Best times and unlocked level, kept in localStorage. Storage can be missing or throw. */
export interface Progress {
  maxLevel: number;
  best: Record<number, number>;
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
      };
    }
  } catch {
    /* private mode, disabled storage, or corrupt data */
  }
  return { maxLevel: 1, best: {} };
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}
