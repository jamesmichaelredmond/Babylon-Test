/** DOM overlay: HUD bar and modal screens. Kept dumb: the game decides what to show. */

export interface HudState {
  label: string;
  timeLeft: number;
  falls: number;
  gems: number;
  gemsTotal: number;
}

interface Button {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return m > 0 ? `${m}:${rest.toFixed(1).padStart(4, "0")}` : rest.toFixed(1);
}

export class Ui {
  private hud = $("hud");
  private level = $("hud-level");
  private time = $("hud-time");
  private falls = $("hud-falls");
  private gems = $("hud-gems");
  private overlay = $("overlay");
  private panel = $("panel");
  readonly pauseBtn = $<HTMLButtonElement>("btn-pause");
  readonly muteBtn = $<HTMLButtonElement>("btn-mute");
  readonly levelBtn = $<HTMLButtonElement>("btn-level");
  private toastEl = $("toast");
  private bannerEl = $("banner");
  private hintEl = $("hint");
  private toastTimer = 0;
  private lastSecond = -1;

  /** Returns true when the tick crosses into a new whole second under 10s, for a warning beep. */
  updateHud(h: HudState): boolean {
    this.level.textContent = h.label;
    this.time.textContent = formatTime(h.timeLeft);
    this.time.classList.toggle("warn", h.timeLeft <= 10);
    this.falls.textContent = `${h.falls} ${h.falls === 1 ? "fall" : "falls"}`;
    this.gems.textContent = `◆ ${h.gems}/${h.gemsTotal}`;
    this.gems.classList.toggle("done", h.gemsTotal > 0 && h.gems === h.gemsTotal);
    const sec = Math.ceil(h.timeLeft);
    const crossed = sec !== this.lastSecond && sec <= 10 && sec > 0;
    this.lastSecond = sec;
    return crossed;
  }

  showHud(show: boolean): void {
    this.hud.classList.toggle("hidden", !show);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? "🔇" : "🔊";
    this.muteBtn.setAttribute("aria-label", muted ? "Unmute" : "Mute");
  }

  showLevelButton(show: boolean): void {
    this.levelBtn.classList.toggle("hidden", !show);
  }

  /** Big centered title that fades out by itself (level intros). */
  banner(title: string, sub: string): void {
    this.bannerEl.innerHTML = "";
    const h = document.createElement("div");
    h.className = "banner-title";
    h.textContent = title;
    const p = document.createElement("div");
    p.className = "banner-sub";
    p.textContent = sub;
    this.bannerEl.append(h, p);
    this.bannerEl.classList.remove("show");
    void this.bannerEl.offsetWidth; // restart the CSS animation
    this.bannerEl.classList.add("show");
  }

  /** First-play hint ("drag to tilt"), worded for touch or keyboard. */
  hint(show: boolean): void {
    if (show) {
      const touch = matchMedia("(pointer: coarse)").matches;
      this.hintEl.textContent = touch ? "👆 Drag anywhere to tilt the board" : "⌨️ Arrow keys / WASD, or click and drag";
    }
    this.hintEl.classList.toggle("show", show);
  }

  popGems(): void {
    this.gems.classList.remove("pop");
    void this.gems.offsetWidth;
    this.gems.classList.add("pop");
  }

  toast(text: string, ms = 1600): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.add("show");
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove("show"), ms);
  }

  /** Shows a modal panel. `body` is trusted HTML authored in this codebase only. */
  showPanel(title: string, body: string, buttons: Button[], extraClass = ""): void {
    this.panel.className = `panel ${extraClass}`.trim();
    this.panel.innerHTML = "";
    const h = document.createElement("h1");
    h.textContent = title;
    this.panel.appendChild(h);
    const content = document.createElement("div");
    content.className = "panel-body";
    content.innerHTML = body;
    this.panel.appendChild(content);
    const row = document.createElement("div");
    row.className = "panel-buttons";
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.textContent = b.label;
      btn.className = b.primary ? "primary" : "";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        b.onClick();
      });
      row.appendChild(btn);
    }
    this.panel.appendChild(row);
    this.overlay.classList.remove("hidden");
    (row.querySelector("button.primary") as HTMLButtonElement | null)?.focus();
  }

  /** Grid of level tiles. Unlocked levels are buttons; the next locked one is shown greyed out. */
  showLevelSelect(
    levels: { n: number; stars: number; best?: number; locked: boolean; world: string; worldIdx: number }[],
    totalStars: number,
    onPick: (n: number) => void,
    onBack: () => void,
  ): void {
    this.showPanel("Levels", `<p>★ ${totalStars} / ${levels.filter((l) => !l.locked).length * 3}</p>`, [
      { label: "Back", onClick: onBack },
    ], "levels");
    const grid = document.createElement("div");
    grid.className = "level-grid";
    let lastWorld = "";
    for (const l of levels) {
      if (l.world !== lastWorld) {
        lastWorld = l.world;
        const h = document.createElement("div");
        h.className = `world-head w${l.worldIdx}`;
        h.textContent = l.world;
        grid.appendChild(h);
      }
      const b = document.createElement("button");
      b.className = `level-tile w${l.worldIdx}` + (l.locked ? " locked" : "");
      b.disabled = l.locked;
      const num = document.createElement("span");
      num.className = "n";
      num.textContent = l.locked ? "🔒" : String(l.n);
      const st = document.createElement("span");
      st.className = "s";
      st.textContent = l.locked ? "" : "★".repeat(l.stars) + "☆".repeat(3 - l.stars);
      const t = document.createElement("span");
      t.className = "t";
      t.textContent = l.best !== undefined ? `${formatTime(l.best)}s` : "";
      b.append(num, st, t);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onPick(l.n);
      });
      grid.appendChild(b);
    }
    this.panel.querySelector(".panel-body")!.appendChild(grid);
    // Scroll the newest unlocked level into view.
    const tiles = grid.querySelectorAll<HTMLButtonElement>("button:not(.locked)");
    tiles[tiles.length - 1]?.scrollIntoView({ block: "nearest" });
  }

  /** Marble picker: swatches for every skin; locked ones show the stars needed. */
  showMarbles(
    skins: { id: string; name: string; stars: number; unlocked: boolean; swatch: string }[],
    selected: string,
    totalStars: number,
    onPick: (id: string) => void,
    onBack: () => void,
  ): void {
    this.showPanel("Marbles", `<p>★ ${totalStars} · earn stars to unlock more</p>`, [{ label: "Done", primary: true, onClick: onBack }], "marbles");
    const grid = document.createElement("div");
    grid.className = "marble-grid";
    for (const sk of skins) {
      const b = document.createElement("button");
      b.className = "marble-tile" + (sk.id === selected ? " selected" : "") + (sk.unlocked ? "" : " locked");
      b.disabled = !sk.unlocked;
      const ball = document.createElement("span");
      ball.className = "ball";
      ball.style.backgroundImage = `url(${sk.swatch})`;
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = sk.name;
      const req = document.createElement("span");
      req.className = "req";
      req.textContent = sk.unlocked ? (sk.id === selected ? "Selected" : "") : `🔒 ${sk.stars} ★`;
      b.append(ball, name, req);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onPick(sk.id);
      });
      grid.appendChild(b);
    }
    this.panel.querySelector(".panel-body")!.appendChild(grid);
  }

  hidePanel(): void {
    this.overlay.classList.add("hidden");
  }

  get panelOpen(): boolean {
    return !this.overlay.classList.contains("hidden");
  }

  /** Activates the primary button (keyboard Enter/Space shortcut). */
  pressPrimary(): boolean {
    if (!this.panelOpen) return false;
    const btn = this.panel.querySelector("button.primary") as HTMLButtonElement | null;
    btn?.click();
    return !!btn;
  }
}
