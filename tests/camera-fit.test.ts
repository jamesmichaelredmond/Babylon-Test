import { describe, expect, it } from "vitest";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { fitCamera, projectAll, tiltedCorners, type FitInput } from "../src/camera-fit";
import { generateLevel } from "../src/maze";

const MAX_TILT = (14 * Math.PI) / 180;

function input(level: number, aspect: number, hudFrac = 0.09): FitInput {
  const m = generateLevel(level);
  const margin = 0.8;
  return {
    halfW: (m.width + margin) / 2,
    halfD: (m.depth + margin) / 2,
    yMin: -0.5,
    yMax: 0.7,
    maxTilt: MAX_TILT,
    alpha: -Math.PI / 2,
    beta: 0.42,
    fov: 0.75,
    aspect,
    safe: { left: -0.96, right: 0.96, bottom: -0.96, top: 1 - 2 * hudFrac - 0.02 },
  };
}

describe("camera fit projection", () => {
  it("matches Babylon's own ArcRotateCamera projection", () => {
    const engine = new NullEngine({ renderWidth: 390, renderHeight: 844, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
    const scene = new Scene(engine);
    const cam = new ArcRotateCamera("c", -Math.PI / 2, 0.42, 30, new Vector3(0, 0, 1.5), scene);
    cam.fov = 0.75;
    const i = input(3, engine.getRenderWidth() / engine.getRenderHeight());
    const p = new Vector3(4, 0.7, -6);
    const mine = projectAll(i, [p], 30, 1.5)[0];
    const vp = cam.getViewMatrix().multiply(cam.getProjectionMatrix(true));
    const theirs = Vector3.TransformCoordinates(p, vp);
    expect(mine.x).toBeCloseTo(theirs.x, 6);
    expect(mine.y).toBeCloseTo(theirs.y, 6);
    scene.dispose();
    engine.dispose();
  });
});

describe("fitCamera", () => {
  const screens = {
    "phone portrait": 390 / 844,
    "phone landscape": 844 / 390,
    tablet: 768 / 1024,
    desktop: 1280 / 800,
  };

  for (const [name, aspect] of Object.entries(screens)) {
    it(`keeps the board on screen at any tilt (${name}, levels 1-12), checked with Babylon's camera`, () => {
      const height = 800;
      const width = Math.round(height * aspect);
      const engine = new NullEngine({ renderWidth: width, renderHeight: height, textureSize: 512, deterministicLockstep: false, lockstepMaxSteps: 1 });
      const scene = new Scene(engine);
      for (let level = 1; level <= 12; level++) {
        const i = input(level, width / height);
        const fit = fitCamera(i);
        // Fresh camera each time: outside a render loop, ArcRotateCamera only syncs its position on creation.
        const cam = new ArcRotateCamera(`c${level}`, -Math.PI / 2, 0.42, fit.radius, new Vector3(0, 0, fit.targetZ), scene);
        cam.fov = 0.75;
        const view = cam.getViewMatrix(true);
        const vp = view.multiply(cam.getProjectionMatrix(true));
        // Finer tilt sampling than the fit itself used.
        const pts = tiltedCorners(i, [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]);
        const xs: number[] = [];
        const ys: number[] = [];
        for (const p of pts) {
          expect(Vector3.TransformCoordinates(p, view).z).toBeGreaterThan(1); // in front of the camera
          const q = Vector3.TransformCoordinates(p, vp);
          expect(q.x).toBeGreaterThanOrEqual(i.safe.left - 1e-3);
          expect(q.x).toBeLessThanOrEqual(i.safe.right + 1e-3);
          expect(q.y).toBeGreaterThanOrEqual(i.safe.bottom - 1e-3);
          expect(q.y).toBeLessThanOrEqual(i.safe.top + 1e-3);
          xs.push(q.x);
          ys.push(q.y);
        }
        // The game clips at 30% of the camera distance for depth precision; nothing visible may be
        // that close, including the marble dropping in from 5 units up.
        const high = tiltedCorners({ ...i, yMax: 5 }, [-1, 0, 1]);
        for (const p of high) expect(Vector3.TransformCoordinates(p, view).z).toBeGreaterThan(fit.radius * 0.3 * 1.2);
        // Not wastefully zoomed out: some edge comes close to the safe area at full tilt.
        const slack = Math.min(
          i.safe.right - Math.max(...xs),
          Math.min(...xs) - i.safe.left,
          i.safe.top - Math.max(...ys),
          Math.min(...ys) - i.safe.bottom,
        );
        expect(slack).toBeLessThan(0.03);
        // At rest the board should fill a good share of the screen in at least one direction.
        const rest = tiltedCorners(i, [0]).map((p) => Vector3.TransformCoordinates(p, vp));
        const spanX = Math.max(...rest.map((q) => q.x)) - Math.min(...rest.map((q) => q.x));
        const spanY = Math.max(...rest.map((q) => q.y)) - Math.min(...rest.map((q) => q.y));
        expect(Math.max(spanX / (i.safe.right - i.safe.left), spanY / (i.safe.top - i.safe.bottom))).toBeGreaterThan(0.8);
      }
      scene.dispose();
      engine.dispose();
    });
  }
});
