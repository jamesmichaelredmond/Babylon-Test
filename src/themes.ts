/**
 * Visual themes for each world: procedurally painted, seamlessly tiling textures (no image
 * files) plus lighting presets. Textures are painted on first use and cached.
 */
import type { Scene } from "@babylonjs/core/scene";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { WorldId } from "./worlds";

export interface ThemeLook {
  floorTex: DynamicTexture;
  wallTex: DynamicTexture;
  floorSpecular: Color3;
  wallSpecular: Color3;
  /** Non-black makes the walls glow (through the glow layer). */
  wallEmissive: Color3;
  rimColor: Color3;
  marbleEmissive: Color3;
  clear: Color4;
  ambient: Color3;
  hemi: number;
  sun: number;
  glow: number;
  /** Night: a spotlight rides above the marble and the rest of the scene is dark. */
  spotlight: boolean;
}

type Painter = (ctx: CanvasRenderingContext2D, size: number, rand: () => number) => void;

const SIZE = 512;

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Runs `draw` at the 9 wrapped offsets so anything crossing an edge reappears on the other side. */
function wrapped(ctx: CanvasRenderingContext2D, size: number, draw: () => void) {
  for (const dx of [-size, 0, size])
    for (const dy of [-size, 0, size]) {
      ctx.save();
      ctx.translate(dx, dy);
      draw();
      ctx.restore();
    }
}

const wood =
  (base: string, grain: string): Painter =>
  (ctx, size, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = grain;
    for (let i = 0; i < 90; i++) {
      const y0 = rand() * size;
      ctx.globalAlpha = 0.05 + rand() * 0.12;
      ctx.lineWidth = 0.5 + rand() * 2.5;
      const amp = 2 + rand() * 6;
      // Whole number of periods across the width so the texture tiles without a seam.
      const freq = ((1 + Math.floor(rand() * 4)) * Math.PI * 2) / size;
      const phase = rand() * Math.PI * 2;
      for (const shift of [-size, 0, size]) {
        ctx.beginPath();
        for (let x = 0; x <= size; x += 8) {
          const y = y0 + shift + Math.sin(x * freq + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };

const marble =
  (base: string, cloud: string, vein: string, veins: number): Painter =>
  (ctx, size, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    // Soft clouds.
    for (let i = 0; i < 26; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 40 + rand() * 120;
      const a = 0.05 + rand() * 0.08;
      wrapped(ctx, size, () => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, cloud);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = a;
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      });
    }
    // Veins: wandering lines.
    ctx.strokeStyle = vein;
    ctx.lineCap = "round";
    for (let i = 0; i < veins; i++) {
      const pts: [number, number][] = [];
      let x = rand() * size;
      let y = rand() * size;
      let ang = rand() * Math.PI * 2;
      for (let k = 0; k < 40; k++) {
        pts.push([x, y]);
        ang += (rand() - 0.5) * 0.7;
        x += Math.cos(ang) * 9;
        y += Math.sin(ang) * 9;
      }
      const alpha = 0.12 + rand() * 0.3;
      const width = 0.6 + rand() * 2.2;
      wrapped(ctx, size, () => {
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
  };

const ice: Painter = (ctx, size, rand) => {
  ctx.fillStyle = "#cde9f6";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 30; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 30 + rand() * 110;
    const light = rand() < 0.5;
    wrapped(ctx, size, () => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, light ? "rgba(255,255,255,0.35)" : "rgba(120,180,215,0.25)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  // Cracks: straight-ish segments with sharp turns and little side branches.
  ctx.strokeStyle = "#ffffff";
  for (let i = 0; i < 16; i++) {
    const pts: [number, number][] = [];
    let x = rand() * size;
    let y = rand() * size;
    let ang = rand() * Math.PI * 2;
    const steps = 4 + Math.floor(rand() * 6);
    for (let k = 0; k < steps; k++) {
      pts.push([x, y]);
      ang += (rand() - 0.5) * 1.4;
      const len = 12 + rand() * 30;
      x += Math.cos(ang) * len;
      y += Math.sin(ang) * len;
    }
    pts.push([x, y]);
    const alpha = 0.35 + rand() * 0.4;
    wrapped(ctx, size, () => {
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1;
      ctx.beginPath();
      pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
};

const snow: Painter = (ctx, size, rand) => {
  ctx.fillStyle = "#eef5fa";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.globalAlpha = 0.08 + rand() * 0.12;
    ctx.fillStyle = rand() < 0.5 ? "#b9d3e6" : "#ffffff";
    ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
  }
  ctx.globalAlpha = 1;
};

const grid =
  (base: string, line: string, cells: number): Painter =>
  (ctx, size, rand) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      ctx.globalAlpha = 0.05 + rand() * 0.06;
      ctx.fillStyle = "#3b4f8a";
      ctx.fillRect(rand() * size, rand() * size, 2, 2);
    }
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = line;
    ctx.lineWidth = 2;
    const step = size / cells;
    for (let i = 0; i <= cells; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, size);
      ctx.moveTo(0, i * step);
      ctx.lineTo(size, i * step);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

export class Themes {
  private cache = new Map<string, DynamicTexture>();
  private looks = new Map<WorldId, ThemeLook>();

  constructor(private scene: Scene) {}

  private tex(name: string, paint: Painter, seed: number): DynamicTexture {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const tex = new DynamicTexture(name, { width: SIZE, height: SIZE }, this.scene, true);
    paint(tex.getContext() as CanvasRenderingContext2D, SIZE, seeded(seed));
    tex.update();
    tex.wrapU = tex.wrapV = 1; // WRAP
    this.cache.set(name, tex);
    return tex;
  }

  get(id: WorldId): ThemeLook {
    const hit = this.looks.get(id);
    if (hit) return hit;
    const look = this.build(id);
    this.looks.set(id, look);
    return look;
  }

  private build(id: WorldId): ThemeLook {
    const black = Color3.Black();
    switch (id) {
      case "marble":
        return {
          floorTex: this.tex("marbleFloor", marble("#ece8e1", "#b9b2a6", "#6f6a63", 16), 7),
          wallTex: this.tex("marbleWall", marble("#1e2b27", "#3d5a50", "#c9d6cf", 12), 19),
          floorSpecular: new Color3(0.35, 0.35, 0.35),
          wallSpecular: new Color3(0.5, 0.5, 0.5),
          wallEmissive: black,
          rimColor: new Color3(0.78, 0.62, 0.3),
          marbleEmissive: new Color3(0.08, 0.08, 0.1),
          clear: new Color4(0.09, 0.08, 0.1, 1),
          ambient: new Color3(0.25, 0.25, 0.28),
          hemi: 0.6,
          sun: 0.85,
          glow: 0.45,
          spotlight: false,
        };
      case "ice":
        return {
          floorTex: this.tex("iceFloor", ice, 23),
          wallTex: this.tex("snowWall", snow, 31),
          floorSpecular: new Color3(0.7, 0.75, 0.8),
          wallSpecular: new Color3(0.2, 0.2, 0.25),
          wallEmissive: black,
          rimColor: new Color3(0.85, 0.9, 0.95),
          marbleEmissive: new Color3(0.08, 0.08, 0.1),
          clear: new Color4(0.06, 0.1, 0.16, 1),
          ambient: new Color3(0.3, 0.33, 0.38),
          hemi: 0.65,
          sun: 0.8,
          glow: 0.45,
          spotlight: false,
        };
      case "night":
        return {
          floorTex: this.tex("nightFloor", grid("#0b1020", "#1c2b55", 8), 41),
          wallTex: this.tex("nightWall", grid("#121836", "#2a3d7a", 4), 43),
          floorSpecular: new Color3(0.15, 0.15, 0.2),
          wallSpecular: new Color3(0.2, 0.2, 0.3),
          wallEmissive: new Color3(0.05, 0.3, 0.55),
          rimColor: new Color3(0.2, 0.2, 0.25),
          marbleEmissive: new Color3(0.3, 0.3, 0.38),
          clear: new Color4(0.01, 0.015, 0.035, 1),
          ambient: new Color3(0.05, 0.05, 0.08),
          hemi: 0.06,
          sun: 0.04,
          glow: 0.75,
          spotlight: true,
        };
      default:
        return {
          floorTex: this.tex("oakFloor", wood("#d9b382", "#7a4b23"), 11),
          wallTex: this.tex("oakWall", wood("#8c5a33", "#3b2210"), 29),
          floorSpecular: new Color3(0.08, 0.07, 0.06),
          wallSpecular: new Color3(0.12, 0.1, 0.08),
          wallEmissive: black,
          rimColor: new Color3(0.35, 0.33, 0.32),
          marbleEmissive: new Color3(0.08, 0.08, 0.1),
          clear: new Color4(0.07, 0.09, 0.13, 1),
          ambient: new Color3(0.25, 0.25, 0.28),
          hemi: 0.55,
          sun: 0.85,
          glow: 0.45,
          spotlight: false,
        };
    }
  }
}
