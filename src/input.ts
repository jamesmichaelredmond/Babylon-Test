/**
 * Collects tilt intent from keyboard, mouse/touch drag and device motion.
 * Output is a normalized vector in [-1, 1]: x > 0 means "roll right", z > 0 means "roll away
 * from the player" (up the screen).
 */

export type TiltSource = "keyboard" | "pointer" | "motion" | "none";

const clamp = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

export class TiltInput {
  private keys = new Set<string>();
  private keyX = 0;
  private keyZ = 0;

  private dragging = false;
  private dragOrigin = { x: 0, y: 0 };
  private dragVec = { x: 0, z: 0 };

  private motionEnabled = false;
  private motionVec = { x: 0, z: 0 };
  private baseline: { beta: number; gamma: number } | null = null;
  private lastOrientation: { beta: number; gamma: number } | null = null;

  /** Test/debug override; when set it wins over every other source. */
  override: { x: number; z: number } | null = null;

  lastSource: TiltSource = "none";

  /** Settings multiplier: >1 means less phone tilt / drag is needed for full board tilt. */
  sensitivity = 1;

  /** Screen pixels of drag needed for full tilt. Scaled to the screen so phones feel right. */
  private get dragRange(): number {
    return Math.max(45, (Math.min(window.innerWidth, window.innerHeight) * 0.18) / this.sensitivity);
  }

  constructor(private target: HTMLElement) {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", () => this.keys.clear());
    target.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    window.addEventListener("pointercancel", this.onPointerUp);
  }

  get isMotionEnabled(): boolean {
    return this.motionEnabled;
  }

  static get motionSupported(): boolean {
    return typeof window !== "undefined" && "DeviceOrientationEvent" in window;
  }

  /**
   * Must be called from a user gesture (tap) because iOS requires permission for motion data.
   * Resolves true when motion control is active.
   */
  async enableMotion(): Promise<boolean> {
    if (!TiltInput.motionSupported) return false;
    const DOE = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<"granted" | "denied">;
    };
    try {
      if (typeof DOE.requestPermission === "function") {
        const result = await DOE.requestPermission();
        if (result !== "granted") return false;
      }
    } catch {
      return false;
    }
    if (!this.motionEnabled) window.addEventListener("deviceorientation", this.onOrientation);
    this.motionEnabled = true;
    this.baseline = null; // calibrate on the next reading
    return true;
  }

  disableMotion(): void {
    window.removeEventListener("deviceorientation", this.onOrientation);
    this.motionEnabled = false;
    this.motionVec = { x: 0, z: 0 };
  }

  /** Treat however the device is held right now as "level". */
  calibrate(): void {
    this.baseline = this.lastOrientation ? { ...this.lastOrientation } : null;
  }

  /** Current tilt intent, normalized. */
  read(): { x: number; z: number } {
    if (this.override) {
      this.lastSource = "keyboard";
      return { x: clamp(this.override.x), z: clamp(this.override.z) };
    }
    if (this.dragging) {
      this.lastSource = "pointer";
      return { ...this.dragVec };
    }
    if (this.keyX !== 0 || this.keyZ !== 0) {
      this.lastSource = "keyboard";
      return { x: this.keyX, z: this.keyZ };
    }
    if (this.motionEnabled) {
      this.lastSource = "motion";
      return { ...this.motionVec };
    }
    this.lastSource = "none";
    return { x: 0, z: 0 };
  }

  releaseAll(): void {
    this.keys.clear();
    this.updateKeys();
    this.dragging = false;
    this.dragVec = { x: 0, z: 0 };
  }

  private updateKeys() {
    const has = (...k: string[]) => k.some((key) => this.keys.has(key));
    this.keyX = (has("ArrowRight", "KeyD") ? 1 : 0) - (has("ArrowLeft", "KeyA") ? 1 : 0);
    this.keyZ = (has("ArrowUp", "KeyW") ? 1 : 0) - (has("ArrowDown", "KeyS") ? 1 : 0);
    // Diagonals shouldn't be stronger than straight tilts.
    if (this.keyX !== 0 && this.keyZ !== 0) {
      this.keyX *= Math.SQRT1_2;
      this.keyZ *= Math.SQRT1_2;
    }
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)) {
      this.keys.add(e.code);
      this.updateKeys();
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    this.updateKeys();
  };

  private onPointerDown = (e: PointerEvent) => {
    this.dragging = true;
    this.dragOrigin = { x: e.clientX, y: e.clientY };
    this.dragVec = { x: 0, z: 0 };
    try {
      this.target.setPointerCapture(e.pointerId);
    } catch {
      /* not all browsers allow capture here */
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const range = this.dragRange;
    let x = (e.clientX - this.dragOrigin.x) / range;
    let z = -(e.clientY - this.dragOrigin.y) / range;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    this.dragVec = { x, z };
  };

  private onPointerUp = () => {
    this.dragging = false;
    this.dragVec = { x: 0, z: 0 };
  };

  private onOrientation = (e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    this.lastOrientation = { beta: e.beta, gamma: e.gamma };
    if (!this.baseline) this.baseline = { ...this.lastOrientation };

    // Portrait: gamma = left/right roll, beta = front/back pitch.
    // Tipping the top edge of the phone down (beta decreasing) should roll the marble up-screen.
    const fullTiltDeg = 18 / this.sensitivity;
    const dx = (e.gamma - this.baseline.gamma) / fullTiltDeg;
    const dy = -(e.beta - this.baseline.beta) / fullTiltDeg;

    // Rotate device axes into screen axes when the phone is in landscape.
    const angle = ((screen.orientation?.angle ?? 0) * Math.PI) / 180;
    const sx = dx * Math.cos(angle) - dy * Math.sin(angle);
    const sy = dx * Math.sin(angle) + dy * Math.cos(angle);

    let x = clamp(sx);
    let z = clamp(sy);
    // Small dead zone so a resting phone doesn't creep.
    const dead = 0.05;
    x = Math.abs(x) < dead ? 0 : x;
    z = Math.abs(z) < dead ? 0 : z;
    this.motionVec = { x, z };
  };
}
