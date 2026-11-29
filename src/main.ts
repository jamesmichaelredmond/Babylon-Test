import "./style.css";
import { Game } from "./game";
import { TiltInput } from "./input";
import { Sfx } from "./audio";
import { formatTime, Ui } from "./ui";
import { dailyId } from "./maze";
import { Music } from "./music";
import { loadSettings, saveSettings, sensitivityScale, type Settings } from "./settings";
import { SKINS, skinById } from "./skins";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ui = new Ui();
const input = new TiltInput(canvas);
const sfx = new Sfx();
const game = new Game(canvas, ui, input, sfx);
const settings: Settings = loadSettings();
// ?dev in the URL switches dev mode on (and it stays on until turned off in Settings).
if (new URLSearchParams(location.search).has("dev")) settings.dev = true;

function applySettings(): void {
  // A skin you haven't unlocked (e.g. progress reset) falls back to Classic.
  const skin = skinById(settings.skin);
  game.devMode = settings.dev;
  game.setSkin(settings.dev || skin.stars <= game.totalStars ? skin : SKINS[0]);
  sfx.effectsOn = settings.sfx;
  input.sensitivity = sensitivityScale(settings.sensitivity);
  game.ghostEnabled = settings.ghost;
  if (game.music) game.music.enabled = settings.music;
  saveSettings(settings);
}

// Music needs the audio context, which only exists after the first tap.
sfx.onReady = (ctx, master) => {
  const music = new Music(ctx, master);
  music.setWorld(game.world.id);
  game.music = music;
  music.duck(game.phase === "menu");
  music.enabled = settings.music;
};
applySettings();

const isTouch = matchMedia("(pointer: coarse)").matches;
const isPhone = isTouch && Math.min(screen.width, screen.height) < 600;
const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Keep phones in portrait. Android allows a real lock (it needs fullscreen, which also hides the
 * browser bars). iOS has no web API for it, so the landscape guard below pauses the game instead.
 */
async function lockPortrait(): Promise<void> {
  if (!isPhone) return;
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
  } catch {
    /* not allowed (iOS) */
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await orientation.lock?.("portrait");
  } catch {
    /* not supported */
  }
}

/**
 * Keep the screen on while playing: with motion control nobody touches the screen, so phones
 * would otherwise dim and lock mid-level. Released in menus; re-acquired after the app returns
 * from the background (browsers drop the lock when hidden).
 */
let wakeLock: WakeLockSentinel | null = null;
let wantAwake = false;
async function keepAwake(on: boolean): Promise<void> {
  wantAwake = on;
  try {
    if (on && !wakeLock && "wakeLock" in navigator) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    /* not supported or not allowed right now */
  }
}

const rotateEl = document.getElementById("rotate")!;
const landscape = matchMedia("(orientation: landscape)");
function checkOrientation(): void {
  const blocked = isPhone && landscape.matches;
  rotateEl.classList.toggle("hidden", !blocked);
  if (blocked) {
    game.pause();
    input.releaseAll();
  }
}
landscape.addEventListener("change", checkOrientation);
window.addEventListener("resize", checkOrientation);

function startAt(level: number) {
  sfx.unlock();
  void lockPortrait();
  void keepAwake(true);
  game.startLevel(level);
}

async function toggleMotion(): Promise<boolean> {
  if (input.isMotionEnabled) {
    input.disableMotion();
    ui.toast("Motion control off: drag to tilt");
    return false;
  }
  const ok = await input.enableMotion();
  if (!ok) ui.toast("Motion control isn't available here. Drag to tilt.");
  else if (isIOS) ui.toast("Motion on. Tip: turn on Rotation Lock in Control Center", 3200);
  else ui.toast("Motion control on: tilt your phone");
  return ok;
}

function showTitle() {
  const saved = game.savedLevel;
  const how = isTouch
    ? `<p>Drag anywhere to tilt the board, or turn on <b>motion control</b> and tilt your phone.</p>`
    : `<p>Tilt the board with <b>arrow keys</b> / <b>WASD</b>, or click and drag.</p>`;
  const buttons = [
    {
      label: saved > 1 ? `Continue (level ${saved})` : "Play",
      primary: true,
      onClick: () => startAt(saved),
    },
  ];
  if (saved > 1 || settings.dev) buttons.push({ label: "Levels", primary: false, onClick: () => showLevels() });
  const today = dailyId();
  const dailyBest = game.dailyBest(today);
  buttons.push({
    label: dailyBest !== undefined ? `Daily Maze · best ${formatTime(dailyBest)}s` : "Daily Maze",
    primary: false,
    onClick: () => {
      sfx.unlock();
      void lockPortrait();
      void keepAwake(true);
      game.startDaily(today);
    },
  });
  buttons.push({ label: "Marbles", primary: false, onClick: () => showMarbles() });
  buttons.push({ label: "Settings", primary: false, onClick: () => showSettings(showTitle) });
  if (isTouch && TiltInput.motionSupported) {
    buttons.push({
      label: input.isMotionEnabled ? "Motion: on" : "Use motion control",
      primary: false,
      onClick: async () => {
        sfx.unlock();
        await toggleMotion();
        showTitle();
      },
    });
  }
  ui.showHud(false);
  void keepAwake(false);
  game.showPreview(saved);
  const stars = game.totalStars;
  ui.showPanel(
    "Tilt Marble Maze",
    `${settings.dev ? `<p class="dev">🛠 Dev mode: everything unlocked</p>` : ""}${stars > 0 ? `<p class="gem">★ ${stars} stars</p>` : ""}${how}<p>Grab every <span class="gem">◆ gem</span> to open the <span class="goal">green ring</span>, then roll into it before time runs out. Mind the holes.</p>`,
    buttons,
    "title",
  );
}

ui.pauseBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  game.togglePause();
});
const MUTE_KEY = "tilt-marble-maze.muted";
try {
  sfx.muted = localStorage.getItem(MUTE_KEY) === "1";
} catch {
  /* storage unavailable */
}
ui.setMuted(sfx.muted);
ui.muteBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  sfx.unlock();
  sfx.muted = !sfx.muted;
  ui.setMuted(sfx.muted);
  try {
    localStorage.setItem(MUTE_KEY, sfx.muted ? "1" : "0");
  } catch {
    /* ignore */
  }
});
ui.levelBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (input.isMotionEnabled) {
    input.calibrate();
    ui.toast("Calibrated: this angle is now level");
  } else if (isTouch && TiltInput.motionSupported) {
    sfx.unlock();
    void toggleMotion();
  } else {
    ui.toast("Arrow keys / WASD or drag to tilt");
  }
});
// Stop HUD taps from starting a drag on the canvas underneath.
for (const el of [ui.pauseBtn, ui.muteBtn, ui.levelBtn]) el.addEventListener("pointerdown", (e) => e.stopPropagation());

window.addEventListener("keydown", (e) => {
  if (e.code === "Escape" || e.code === "KeyP") game.togglePause();
  else if ((e.code === "Enter" || e.code === "Space") && ui.pressPrimary()) e.preventDefault();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) game.pause();
  sfx.setBackground(document.hidden);
  if (!document.hidden && wantAwake) void keepAwake(true);
});

function showSettings(back: () => void): void {
  sfx.unlock();
  const onOff = (b: boolean) => (b ? "On" : "Off");
  const sens = { low: "Low", normal: "Normal", high: "High" } as const;
  const next = { low: "normal", normal: "high", high: "low" } as const;
  const redraw = () => showSettings(back);
  ui.showPanel(
    "Settings",
    "<p>Tilt sensitivity applies to motion control and dragging. Graphics lowers itself automatically if the frame rate drops; tap it to reset to High.</p>",
    [
      { label: `Music: ${onOff(settings.music)}`, onClick: () => ((settings.music = !settings.music), applySettings(), redraw()) },
      { label: `Sound effects: ${onOff(settings.sfx)}`, onClick: () => ((settings.sfx = !settings.sfx), applySettings(), redraw()) },
      { label: `Ghost of best run: ${onOff(settings.ghost)}`, onClick: () => ((settings.ghost = !settings.ghost), applySettings(), redraw()) },
      {
        label: `Tilt sensitivity: ${sens[settings.sensitivity]}`,
        onClick: () => ((settings.sensitivity = next[settings.sensitivity]), applySettings(), redraw()),
      },
      {
        label: `Dev mode: ${onOff(settings.dev)}`,
        onClick: () => {
          settings.dev = !settings.dev;
          applySettings();
          ui.toast(settings.dev ? "Dev mode on: all levels and marbles unlocked" : "Dev mode off");
          redraw();
        },
      },
      {
        label: `Graphics: ${game.qualityName} (auto)`,
        onClick: () => (game.resetQuality(), ui.toast("Graphics reset to High; it lowers itself only if needed"), redraw()),
      },
      { label: "Done", primary: true, onClick: back },
    ],
    "settings",
  );
}

const swatches = new Map<string, string>();
function swatch(id: string): string {
  let url = swatches.get(id);
  if (!url) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    skinById(id).paint(c.getContext("2d")!, 256, 128);
    url = c.toDataURL();
    swatches.set(id, url);
  }
  return url;
}

function showMarbles(): void {
  const stars = game.totalStars;
  ui.showMarbles(
    SKINS.map((s) => ({ id: s.id, name: s.name, stars: s.stars, unlocked: settings.dev || s.stars <= stars, swatch: swatch(s.id) })),
    game.skin.id,
    stars,
    (id) => {
      settings.skin = id;
      applySettings();
      showMarbles();
    },
    () => showTitle(),
  );
}

function showLevels() {
  ui.showHud(false);
  void keepAwake(false);
  ui.showLevelSelect(game.levelList(), game.totalStars, (n) => startAt(n), () => showTitle());
}

game.onMenu = () => showTitle();
game.onSettings = (back) => showSettings(back);
game.onLevels = () => showLevels();

showTitle();
checkOrientation();

// Offline play: cache the game after the first visit (production builds only).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`sw.js?v=${__BUILD_ID__}`).catch(() => {
      /* offline support is optional */
    });
  });
}

// Hooks for automated browser tests: ?debug exposes a small API on window.
if (new URLSearchParams(location.search).has("debug")) {
  (window as unknown as Record<string, unknown>).__maze = {
    snapshot: () => game.debugSnapshot(),
    setTilt: (x: number, z: number) => (input.override = { x, z }),
    clearTilt: () => (input.override = null),
    start: (level: number) => startAt(level),
    daily: () => game.startDaily(dailyId()),
    teleport: (x: number, z: number) => game.debugTeleport(x, z),
    autopilot: (on = true) => game.debugAutopilot(on),
  };
}
