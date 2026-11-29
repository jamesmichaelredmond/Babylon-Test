/**
 * Generative background music, a different mood per world. A look-ahead scheduler plays a
 * four-chord loop as a soft pad with a bass note on each bar, plus a randomized arpeggio over the
 * chord tones, through a feedback delay. No audio files; everything is oscillators.
 */
import type { WorldId } from "./worlds";

interface Style {
  root: number; // MIDI note of the key
  bpm: number;
  /** Chords as semitone offsets from the root, one per bar. */
  progression: number[][];
  arpWave: OscillatorType;
  /** Chance of an arpeggio note on each eighth. */
  density: number;
  /** Octaves above the chord for the arpeggio. */
  arpOctave: number;
  arpDecay: number;
  /** Optional low-pass on the arpeggio (synthier worlds). */
  arpFilter?: number;
  bassPulse: boolean;
  delayMix: number;
}

const STYLES: Record<WorldId, Style> = {
  oak: {
    root: 60,
    bpm: 88,
    progression: [
      [0, 4, 7],
      [-3, 0, 4],
      [-7, -3, 0],
      [-5, -1, 2],
    ],
    arpWave: "triangle",
    density: 0.5,
    arpOctave: 1,
    arpDecay: 0.45,
    bassPulse: false,
    delayMix: 0.22,
  },
  marble: {
    root: 62,
    bpm: 70,
    progression: [
      [0, 3, 7],
      [5, 9, 12],
      [0, 3, 7],
      [-2, 2, 5],
    ],
    arpWave: "sine",
    density: 0.4,
    arpOctave: 1,
    arpDecay: 0.9,
    bassPulse: false,
    delayMix: 0.3,
  },
  ice: {
    root: 64,
    bpm: 64,
    progression: [
      [0, 4, 7],
      [2, 6, 9],
      [0, 4, 7],
      [-1, 2, 6],
    ],
    arpWave: "sine",
    density: 0.38,
    arpOctave: 2,
    arpDecay: 1.1,
    bassPulse: false,
    delayMix: 0.42,
  },
  night: {
    root: 57,
    bpm: 104,
    progression: [
      [0, 3, 7],
      [-4, 0, 3],
      [3, 7, 10],
      [-2, 2, 5],
    ],
    arpWave: "sawtooth",
    density: 0.72,
    arpOctave: 1,
    arpDecay: 0.22,
    arpFilter: 1400,
    bassPulse: true,
    delayMix: 0.3,
  },
};

const freq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export class Music {
  private out: GainNode;
  private wet: GainNode;
  private delay: DelayNode;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private style: Style = STYLES.oak;
  private level = 0.16;
  private _enabled = true;

  constructor(
    private ctx: AudioContext,
    destination: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(destination);
    // Feedback delay for a bit of space.
    this.delay = ctx.createDelay(2);
    const feedback = ctx.createGain();
    feedback.gain.value = 0.32;
    this.wet = ctx.createGain();
    this.delay.connect(feedback).connect(this.delay);
    this.delay.connect(this.wet).connect(this.out);
  }

  get enabled(): boolean {
    return this._enabled;
  }

  set enabled(on: boolean) {
    this._enabled = on;
    if (on) this.start();
    else this.stop();
  }

  /** Switch mood; the new style starts from its first chord. */
  setWorld(id: WorldId): void {
    const next = STYLES[id];
    if (next === this.style) return;
    this.style = next;
    this.step = 0;
    this.delay.delayTime.value = (60 / next.bpm) * 0.75;
    this.wet.gain.value = next.delayMix;
  }

  /** Quieter under menus and pauses. */
  duck(ducked: boolean): void {
    this.level = ducked ? 0.08 : 0.16;
    if (this.timer !== null) this.out.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.4);
  }

  start(): void {
    if (!this._enabled || this.timer !== null) return;
    this.delay.delayTime.value = (60 / this.style.bpm) * 0.75;
    this.wet.gain.value = this.style.delayMix;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.out.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.8);
    this.timer = window.setInterval(() => this.schedule(), 50);
  }

  stop(): void {
    if (this.timer === null) return;
    window.clearInterval(this.timer);
    this.timer = null;
    this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }

  private schedule(): void {
    // If the tab was suspended, don't try to catch up on a backlog of notes.
    if (this.nextTime < this.ctx.currentTime - 0.5) this.nextTime = this.ctx.currentTime + 0.05;
    const eighth = 60 / this.style.bpm / 2;
    while (this.nextTime < this.ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextTime, eighth);
      this.step++;
      this.nextTime += eighth;
    }
  }

  private playStep(step: number, t: number, eighth: number): void {
    const st = this.style;
    const bar = Math.floor(step / 8) % st.progression.length;
    const chord = st.progression[bar].map((n) => n + st.root);
    const inBar = step % 8;

    if (inBar === 0) {
      // Pad: the chord, softly, for the whole bar.
      for (const n of chord) this.pad(freq(n), t, eighth * 8);
      this.note(freq(chord[0] - 24), t, eighth * 6, "sine", 0.16, 0.02);
    }
    if (st.bassPulse && inBar % 2 === 1) this.note(freq(chord[0] - 24), t, eighth * 0.8, "triangle", 0.09, 0.005);

    if (Math.random() < st.density) {
      const pool = [...chord, chord[0] + 12];
      const n = pool[Math.floor(Math.random() * pool.length)] + 12 * st.arpOctave - 12;
      this.note(freq(n), t, st.arpDecay, st.arpWave, st.arpWave === "sawtooth" ? 0.035 : 0.07, 0.004, st.arpFilter, true);
    }
  }

  private note(
    f: number,
    t: number,
    dur: number,
    wave: OscillatorType,
    vol: number,
    attack: number,
    lowpass?: number,
    send = false,
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = f;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node: AudioNode = osc;
    if (lowpass) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = lowpass;
      node = osc.connect(filter);
    }
    node.connect(g);
    g.connect(this.out);
    if (send) g.connect(this.delay);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private pad(f: number, t: number, dur: number): void {
    for (const detune of [-6, 6]) {
      const osc = this.ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      osc.detune.value = detune;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + dur * 0.3);
      g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
      osc.connect(g).connect(this.out);
      osc.start(t);
      osc.stop(t + dur * 1.1);
    }
  }
}
