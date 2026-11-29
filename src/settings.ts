/** Player settings, persisted in localStorage. */
export type Sensitivity = "low" | "normal" | "high";

export interface Settings {
  /** Selected marble skin id. */
  skin: string;
  /** Developer mode: every level and marble unlocked, level skipping in the pause menu. */
  dev: boolean;
  music: boolean;
  sfx: boolean;
  ghost: boolean;
  sensitivity: Sensitivity;
}

const KEY = "tilt-marble-maze.settings.v1";
const DEFAULTS: Settings = { skin: "classic", dev: false, music: true, sfx: true, ghost: true, sensitivity: "normal" };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      return {
        skin: typeof s.skin === "string" ? s.skin : DEFAULTS.skin,
        dev: s.dev === true,
        music: s.music ?? DEFAULTS.music,
        sfx: s.sfx ?? DEFAULTS.sfx,
        ghost: s.ghost ?? DEFAULTS.ghost,
        sensitivity: s.sensitivity === "low" || s.sensitivity === "high" ? s.sensitivity : "normal",
      };
    }
  } catch {
    /* unavailable or corrupt */
  }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Multiplier on how much tilt a given phone angle or drag distance produces. */
export function sensitivityScale(s: Sensitivity): number {
  return s === "low" ? 0.7 : s === "high" ? 1.45 : 1;
}
