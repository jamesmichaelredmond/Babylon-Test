/**
 * Marble skins, unlocked by total stars. Each is painted procedurally onto a 2:1 canvas that wraps
 * around the sphere (equirectangular), so the same painter draws the in-game texture and the
 * menu swatch. No Babylon dependency here; game.ts turns these into materials.
 */

export type SkinId = "classic" | "tiger" | "catseye" | "earth" | "gold" | "lava" | "galaxy";

export interface Skin {
  id: SkinId;
  name: string;
  stars: number;
  /** Paints the full texture onto a w x h (2:1) canvas. */
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  specular: number;
  specularPower: number;
  /** Texture also drives emissive (glows: lava, galaxy). */
  glow: number;
  alpha: number;
}

function seeded(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Blobs that wrap horizontally (the texture seam runs down the back of the marble). */
function blob(ctx: CanvasRenderingContext2D, w: number, x: number, y: number, r: number, color: string) {
  for (const dx of [-w, 0, w]) {
    const g = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x + dx - r, y - r, r * 2, r * 2);
  }
}

export const SKINS: Skin[] = [
  {
    id: "classic",
    name: "Classic",
    stars: 0,
    specular: 1,
    specularPower: 90,
    glow: 0,
    alpha: 1,
    paint(ctx, w, h) {
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#dfe8f5");
      bg.addColorStop(0.5, "#b8c8de");
      bg.addColorStop(1, "#dfe8f5");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#e0483d";
      ctx.fillRect(0, h * 0.44, w, h * 0.12);
      ctx.fillStyle = "#2f6fd6";
      ctx.fillRect(w * 0.24, 0, w * 0.04, h);
      ctx.fillRect(w * 0.74, 0, w * 0.04, h);
    },
  },
  {
    id: "tiger",
    name: "Tiger's Eye",
    stars: 6,
    specular: 0.9,
    specularPower: 70,
    glow: 0,
    alpha: 1,
    paint(ctx, w, h) {
      const rand = seeded(5);
      ctx.fillStyle = "#6b3a12";
      ctx.fillRect(0, 0, w, h);
      // Chatoyant bands.
      for (let i = 0; i < 60; i++) {
        const y = rand() * h;
        const tone = ["#c98a2b", "#e6b04a", "#3d1f08", "#8a5216"][Math.floor(rand() * 4)];
        ctx.globalAlpha = 0.25 + rand() * 0.4;
        ctx.strokeStyle = tone;
        ctx.lineWidth = 2 + rand() * 8;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 8) {
          const yy = y + Math.sin((x / w) * Math.PI * 2 * 2 + i) * 6;
          if (x === 0) ctx.moveTo(x, yy);
          else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  },
  {
    id: "catseye",
    name: "Cat's Eye",
    stars: 12,
    specular: 1,
    specularPower: 140,
    glow: 0.15,
    alpha: 0.82,
    paint(ctx, w, h) {
      ctx.fillStyle = "#cfe9f2";
      ctx.fillRect(0, 0, w, h);
      // The swirl: a twisted ribbon around the middle.
      const colors = ["#ff4d6d", "#ffb703", "#06d6a0"];
      colors.forEach((c, i) => {
        ctx.strokeStyle = c;
        ctx.lineWidth = h * 0.07;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 4) {
          const y = h / 2 + Math.sin((x / w) * Math.PI * 2 * 3 + (i * Math.PI * 2) / 3) * h * 0.22;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    },
  },
  {
    id: "earth",
    name: "Earth",
    stars: 20,
    specular: 0.6,
    specularPower: 40,
    glow: 0.05,
    alpha: 1,
    paint(ctx, w, h) {
      const rand = seeded(17);
      const sea = ctx.createLinearGradient(0, 0, 0, h);
      sea.addColorStop(0, "#1b4f8f");
      sea.addColorStop(0.5, "#1f6fb2");
      sea.addColorStop(1, "#1b4f8f");
      ctx.fillStyle = sea;
      ctx.fillRect(0, 0, w, h);
      // Continents: clusters of green/brown blobs away from the poles.
      for (let c = 0; c < 6; c++) {
        const cx = rand() * w;
        const cy = h * (0.25 + rand() * 0.5);
        for (let i = 0; i < 14; i++) {
          const x = cx + (rand() - 0.5) * w * 0.12;
          const y = cy + (rand() - 0.5) * h * 0.25;
          blob(ctx, w, x, y, 10 + rand() * 22, rand() < 0.7 ? "rgba(70,140,60,0.95)" : "rgba(160,130,70,0.9)");
        }
      }
      // Ice caps and a few clouds.
      ctx.fillStyle = "#f2f6fa";
      ctx.fillRect(0, 0, w, h * 0.08);
      ctx.fillRect(0, h * 0.92, w, h * 0.08);
      for (let i = 0; i < 30; i++) blob(ctx, w, rand() * w, h * (0.15 + rand() * 0.7), 6 + rand() * 14, "rgba(255,255,255,0.5)");
    },
  },
  {
    id: "gold",
    name: "Solid Gold",
    stars: 30,
    specular: 1,
    specularPower: 160,
    glow: 0.08,
    alpha: 1,
    paint(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#fff1b8");
      g.addColorStop(0.35, "#e0a72e");
      g.addColorStop(0.5, "#b37a12");
      g.addColorStop(0.65, "#e0a72e");
      g.addColorStop(1, "#fff1b8");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Brushed-metal streaks.
      const rand = seeded(29);
      for (let i = 0; i < 120; i++) {
        ctx.globalAlpha = 0.06 + rand() * 0.08;
        ctx.fillStyle = rand() < 0.5 ? "#fff6d0" : "#7a5208";
        ctx.fillRect(0, rand() * h, w, 1 + rand() * 2);
      }
      ctx.globalAlpha = 1;
    },
  },
  {
    id: "lava",
    name: "Lava",
    stars: 40,
    specular: 0.3,
    specularPower: 30,
    glow: 0.9,
    alpha: 1,
    paint(ctx, w, h) {
      const rand = seeded(41);
      ctx.fillStyle = "#140806";
      ctx.fillRect(0, 0, w, h);
      // Rock plates.
      for (let i = 0; i < 40; i++) blob(ctx, w, rand() * w, rand() * h, 14 + rand() * 30, "rgba(55,28,20,0.9)");
      // Glowing cracks.
      ctx.lineCap = "round";
      for (let i = 0; i < 26; i++) {
        let x = rand() * w;
        let y = rand() * h;
        let ang = rand() * Math.PI * 2;
        const pts: [number, number][] = [];
        for (let k = 0; k < 8; k++) {
          pts.push([x, y]);
          ang += (rand() - 0.5) * 1.6;
          x += Math.cos(ang) * 14;
          y += Math.sin(ang) * 14;
        }
        for (const [width, color] of [
          [7, "rgba(255,80,0,0.35)"],
          [3, "#ff8a1f"],
          [1.2, "#ffe08a"],
        ] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
          ctx.stroke();
        }
      }
    },
  },
  {
    id: "galaxy",
    name: "Galaxy",
    stars: 50,
    specular: 1,
    specularPower: 120,
    glow: 0.6,
    alpha: 1,
    paint(ctx, w, h) {
      const rand = seeded(53);
      ctx.fillStyle = "#0a0518";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 18; i++) {
        const c = ["rgba(140,60,220,0.35)", "rgba(40,120,255,0.3)", "rgba(255,70,170,0.25)"][i % 3];
        blob(ctx, w, rand() * w, h * (0.2 + rand() * 0.6), 30 + rand() * 60, c);
      }
      for (let i = 0; i < 500; i++) {
        const big = rand() < 0.05;
        ctx.globalAlpha = 0.4 + rand() * 0.6;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(rand() * w, rand() * h, big ? 2.5 : 1.2, big ? 2.5 : 1.2);
      }
      ctx.globalAlpha = 1;
    },
  },
];

export function skinById(id: string | undefined): Skin {
  return SKINS.find((s) => s.id === id) ?? SKINS[0];
}

/** Skins newly unlocked by going from `before` to `after` total stars. */
export function newlyUnlocked(before: number, after: number): Skin[] {
  return SKINS.filter((s) => s.stars > before && s.stars <= after);
}
