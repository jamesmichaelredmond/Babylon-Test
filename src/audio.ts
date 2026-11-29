/** Tiny synthesized sound effects (no audio files). Must be unlocked from a user gesture. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lastClick = 0;
  muted = false;

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slideTo?: number) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(this.master);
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
