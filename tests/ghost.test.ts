import { describe, expect, it } from "vitest";
import { GHOST_HZ, GhostPlayback, GhostRecorder } from "../src/ghost";

describe("ghost runs", () => {
  it("round-trips a recorded path through encode/decode", () => {
    const rec = new GhostRecorder();
    // Frames at an uneven rate, like a real game.
    let t = 0;
    while (t < 5) {
      rec.record(t, Math.sin(t) * 3, t * 1.5 - 4);
      t += 1 / 47;
    }
    const ghost = GhostPlayback.decode(rec.encode())!;
    expect(ghost).not.toBeNull();
    expect(ghost.duration).toBeCloseTo(rec.samples / GHOST_HZ - 1 / GHOST_HZ, 6);
    for (const q of [0, 1, 2.5, 4.9]) {
      const p = ghost.at(q);
      expect(p.x).toBeCloseTo(Math.sin(q) * 3, 1);
      expect(p.z).toBeCloseTo(q * 1.5 - 4, 1);
    }
  });

  it("snaps across respawns instead of sliding", () => {
    const rec = new GhostRecorder();
    rec.record(0, 5, 5);
    rec.record(1 / GHOST_HZ, -8, -8); // fell in, back at the start
    const ghost = GhostPlayback.decode(rec.encode())!;
    const mid = ghost.at(0.4 / GHOST_HZ);
    expect(mid).toEqual({ x: 5, z: 5 });
  });

  it("rejects garbage", () => {
    expect(GhostPlayback.decode("not base64!!")).toBeNull();
    expect(GhostPlayback.decode("")).toBeNull();
  });
});
