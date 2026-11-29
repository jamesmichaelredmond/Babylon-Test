/**
 * Guards the sign conventions game.ts relies on to make the rendered board and marble match
 * the physics. If Babylon ever changes handedness defaults, these will catch it.
 */
import { describe, expect, it } from "vitest";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";

const a = 0.2;

describe("board tilt mapping", () => {
  it("rotation.z = -tiltX lowers the +x side (marble rolls toward +x)", () => {
    const tiltX = a;
    const m = Matrix.RotationYawPitchRoll(0, 0, -tiltX);
    expect(Vector3.TransformCoordinates(new Vector3(1, 0, 0), m).y).toBeLessThan(0);
  });

  it("rotation.x = tiltZ lowers the +z side (marble rolls toward +z)", () => {
    const tiltZ = a;
    const m = Matrix.RotationYawPitchRoll(0, tiltZ, 0);
    expect(Vector3.TransformCoordinates(new Vector3(0, 0, 1), m).y).toBeLessThan(0);
  });
});

describe("marble rolling", () => {
  const topAfterRoll = (dx: number, dz: number) => {
    const dist = Math.hypot(dx, dz);
    const axis = new Vector3(dz / dist, 0, -dx / dist);
    const m = new Matrix();
    Quaternion.RotationAxis(axis, a).toRotationMatrix(m);
    return Vector3.TransformCoordinates(new Vector3(0, 1, 0), m);
  };

  it("top of the marble moves in the direction of travel", () => {
    expect(topAfterRoll(1, 0).x).toBeGreaterThan(0);
    expect(topAfterRoll(-1, 0).x).toBeLessThan(0);
    expect(topAfterRoll(0, 1).z).toBeGreaterThan(0);
    expect(topAfterRoll(0, -1).z).toBeLessThan(0);
  });

  it("delta.multiply(current) applies the delta after the current rotation", () => {
    const A = Quaternion.RotationAxis(new Vector3(1, 0, 0), Math.PI / 2);
    const B = Quaternion.RotationAxis(new Vector3(0, 1, 0), Math.PI / 2);
    const m = new Matrix();
    A.toRotationMatrix(m);
    const afterA = Vector3.TransformCoordinates(new Vector3(0, 1, 0), m);
    B.toRotationMatrix(m);
    const expected = Vector3.TransformCoordinates(afterA, m);
    B.multiply(A).toRotationMatrix(m);
    const got = Vector3.TransformCoordinates(new Vector3(0, 1, 0), m);
    expect(got.subtract(expected).length()).toBeLessThan(1e-9);
  });
});
