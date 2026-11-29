import "./style.css";
import { Game } from "./game";
import { TiltInput } from "./input";
import { Sfx } from "./audio";
import { Ui } from "./ui";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const ui = new Ui();
const input = new TiltInput(canvas);
const sfx = new Sfx();
const game = new Game(canvas, ui, input, sfx);

const isTouch = matchMedia("(pointer: coarse)").matches;

function startAt(level: number) {
  sfx.unlock();
  game.startLevel(level);
}

async function toggleMotion(): Promise<boolean> {
  if (input.isMotionEnabled) {
    input.disableMotion();
    ui.toast("Motion control off: drag to tilt");
    return false;
  }
  const ok = await input.enableMotion();
  ui.toast(ok ? "Motion control on: tilt your phone" : "Motion control isn't available here. Drag to tilt.");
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
  if (saved > 1) buttons.push({ label: "Start over", primary: false, onClick: () => startAt(1) });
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
  game.showPreview(saved);
  ui.showPanel(
    "Tilt Marble Maze",
    `${how}<p>Roll the marble to the <span class="goal">green ring</span> before time runs out. Avoid the holes.</p>`,
    buttons,
    "title",
  );
}

ui.pauseBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  game.togglePause();
});
ui.muteBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  sfx.muted = !sfx.muted;
  ui.setMuted(sfx.muted);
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
});

showTitle();

// Hooks for automated browser tests: ?debug exposes a small API on window.
if (new URLSearchParams(location.search).has("debug")) {
  (window as unknown as Record<string, unknown>).__maze = {
    snapshot: () => game.debugSnapshot(),
    setTilt: (x: number, z: number) => (input.override = { x, z }),
    clearTilt: () => (input.override = null),
    start: (level: number) => startAt(level),
  };
}
