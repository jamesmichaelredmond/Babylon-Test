/**
 * Stars: clearing a level earns 1 star, beating 1.5x par earns 2, beating par earns 3.
 * Par comes from the length of the route through every gem to the goal, so it scales with the
 * level instead of being hand-tuned. tests/scoring.test.ts checks a quick autopilot makes par
 * on every level, so 3 stars is always achievable.
 */
import { Autopilot } from "./autopilot";
import type { MazeLayout } from "./maze";

export function parTime(layout: MazeLayout): number {
  const cells = Autopilot.tour(layout).length - 1;
  return Math.round(cells * 1.1 + 3);
}

export function starsFor(time: number, par: number): 1 | 2 | 3 {
  if (time <= par) return 3;
  if (time <= par * 1.5) return 2;
  return 1;
}

export function starString(n: number, of = 3): string {
  return "★".repeat(n) + "☆".repeat(Math.max(0, of - n));
}
