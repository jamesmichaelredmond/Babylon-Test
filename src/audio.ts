/** Tiny synthesized sound effects (no audio files). Must be unlocked from a user gesture. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Effects bus (everything but music), so effects can be turned off on their own. */
  private fx: GainNode | null = null;
  private _fxOn = true;
  private lastClick = 0;
  private rollGain: GainNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private _muted = false;

  /** Called once when the audio context exists, so music can hook into the master bus. */
  onReady: ((ctx: AudioContext, master: GainNode) => void) | null = null;

  get effectsOn(): boolean {
    return this._fxOn;
  }

  set effectsOn(on: boolean) {
    this._fxOn = on;
    if (this.fx && this.ctx) this.fx.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.02);
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(m: boolean) {
    this._muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        this.fx = this.ctx.createGain();
        this.fx.gain.value = this._fxOn ? 1 : 0;
        this.fx.connect(this.master);
        this.startRollLoop();
        this.onReady?.(this.ctx, this.master);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Rolling rumble: a looping brown-noise buffer through a low-pass filter. roll() opens the
   * filter and raises the volume with speed, so a fast marble sounds like a fast marble.
   */
  private startRollLoop(): void {
    if (!this.ctx || !this.master) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = "lowpass";
    this.rollFilter.frequency.value = 200;
    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0;
    src.connect(this.rollFilter).connect(this.rollGain).connect(this.fx!);
    src.start();
  }

  /** Silence everything while the app is in the background (and resume after). */
  setBackground(hidden: boolean): void {
    if (!this.ctx) return;
    try {
      if (hidden) void this.ctx.suspend();
      else void this.ctx.resume();
    } catch {
      /* ignore */
    }
  }

  /** Call every frame with the marble's speed (0 when it isn't rolling on the board). */
  roll(speed: number): void {
    if (!this.ctx || !this.rollGain || !this.rollFilter) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, speed / 12);
    this.rollGain.gain.setTargetAtTime(speed < 0.15 ? 0 : 0.05 + v * 0.45, t, 0.05);
    this.rollFilter.frequency.setTargetAtTime(180 + v * 900, t, 0.05);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number) {
    if (!this.ctx || !this.fx || this._muted || !this._fxOn) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.fx);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Wall knock; louder for harder hits. */
  click(impactSpeed: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClick < 0.05) return;
    this.lastClick = now;
    const vol = Math.min(0.5, 0.04 + impactSpeed * 0.05);
    this.tone(180 + Math.random() * 60, 0.06, "triangle", vol);
  }

  /** Pitch climbs with each gem so the last one sounds like a finish. */
  pickup(got: number, total: number): void {
    const base = 880 * Math.pow(2, (got - 1) / Math.max(4, total * 2));
    this.tone(base, 0.09, "triangle", 0.22);
    this.tone(base * 1.5, 0.14, "triangle", 0.2, 0.06);
  }

  goalOpen(): void {
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.22, "sine", 0.22, 0.12 + i * 0.07));
  }

  fall(): void {
    this.tone(500, 0.5, "sine", 0.35, 0, 70);
  }

  win(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.25, i * 0.09));
  }

  timeout(): void {
    this.tone(220, 0.3, "square", 0.12);
    this.tone(165, 0.45, "square", 0.12, 0.25);
  }

  tick(): void {
    this.tone(1200, 0.03, "square", 0.05);
  }
}
