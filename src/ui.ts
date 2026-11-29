/** DOM overlay: HUD bar and modal screens. Kept dumb: the game decides what to show. */

export interface HudState {
  level: number;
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
  private toastTimer = 0;
  private lastSecond = -1;

  /** Returns true when the tick crosses into a new whole second under 10s, for a warning beep. */
  updateHud(h: HudState): boolean {
    this.level.textContent = `Level ${h.level}`;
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
