import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Vector3, Quaternion } from "@babylonjs/core/Maths/math.vector";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { SpotLight } from "@babylonjs/core/Lights/spotLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePolyhedron } from "@babylonjs/core/Meshes/Builders/polyhedronBuilder";
import { TrailMesh } from "@babylonjs/core/Meshes/trailMesh";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import "@babylonjs/core/Particles/particleSystemComponent";

import { fitCamera } from "./camera-fit";
import { cellCenter, dailyConfig, generateDaily, generateLevel, GOAL_RADIUS, levelConfig, PICKUP_RADIUS, type MazeLayout } from "./maze";
import { DEFAULT_PARAMS, MAX_TILT, MarbleSim, TILT_RESPONSE } from "./physics";
import { Autopilot } from "./autopilot";
import type { TiltInput } from "./input";
import type { Sfx } from "./audio";
import { formatTime, type Ui } from "./ui";
import { loadProgress, saveProgress, totalStars, type Progress } from "./storage";
import { parTime, starsFor } from "./scoring";
import { GhostRecorder, loadGhost, saveGhost, type GhostPlayback } from "./ghost";
import { isWorldStart, worldFor, worldForDaily, worldIndex, WORLDS, type World } from "./worlds";
import { Themes } from "./themes";
import type { Music } from "./music";
import { newlyUnlocked, skinById, type Skin } from "./skins";

export type Phase = "menu" | "dropping" | "playing" | "falling" | "won" | "timeout" | "paused";

const WALL_HEIGHT = 0.7;
const BOARD_MARGIN = 0.8;
/** Camera looks at the board from the player's side (-z), tipped 24 degrees off straight down. */
const CAMERA_ALPHA = -Math.PI / 2;
const CAMERA_BETA = 0.42;
const BASE_THICKNESS = 0.5;
const DROP_TIME = 0.55;
const FALL_TIME = 0.6;

const QUALITY_KEY = "tilt-marble-maze.quality";

const easeOutBounce = (t: number) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
  return n1 * (t -= 2.625 / d1) * t + 0.984375;
};

export class Game {
  readonly engine: Engine;
  readonly scene: Scene;
  private camera: ArcRotateCamera;
  private shadows: ShadowGenerator;
  private glow: GlowLayer;
  private board: TransformNode;
  private levelRoot: TransformNode | null = null;
  private marble: Mesh;
  private goalRing: Mesh | null = null;
  private goalPad: Mesh | null = null;
  private gemMeshes: Mesh[] = [];
  private gemPops: { mesh: Mesh; t: number }[] = [];
  /** collected[i] is true once gem i has been picked up this level. */
  collected: boolean[] = [];
  goalOpen = true;
  private lastLockedHint = 0;
  /** Deepest the marble got into a hole's lip on the current pass (0 = not near one). */
  private lipDepth = 0;
  private lastCloseCall = -10;
  /** Background music, attached by main once audio is unlocked. */
  music: Music | null = null;
  /** Settings: show the ghost of your best run. */
  ghostEnabled = true;
  /** Dev mode: everything unlocked, level skipping. Doesn't award stars or unlocks itself. */
  devMode = false;
  /** YYYYMMDD while playing the daily maze, otherwise null. */
  daily: number | null = null;
  /** First-ever play: show how to tilt until the player does. */
  private hintActive = false;
  private goalLight: PointLight;
  private confetti: ParticleSystem;
  private dust: ParticleSystem;
  private sparkle: ParticleSystem;
  private ghostMesh: Mesh;
  private trail!: TrailMesh;
  private trailAnchor!: TransformNode;
  private skinTextures = new Map<string, { diffuse: DynamicTexture; emissive: DynamicTexture | null }>();
  skin: Skin = skinById("classic");
  private hemi: HemisphericLight;
  private sun: DirectionalLight;
  private spot: SpotLight;
  private themes: Themes;
  world: World = worldFor(1);
  private ghost: GhostPlayback | null = null;
  private ghostRec = new GhostRecorder();
  /** Adaptive quality: 0 = full, 1 = native-res render, 2 = no glow, 3 = no shadows. */
  private quality = 0;
  private fpsWindow = { frames: 0, time: 0 };
  // Off in ?debug runs (headless test browsers are slow and would always degrade), unless asked.
  private adaptive = !new URLSearchParams(location.search).has("debug") || new URLSearchParams(location.search).has("adaptive");
  /** 0..1 progress of the new board rising into place at level start (1 = done). */
  private boardRise = 1;
  /** Camera shake strength (decays to 0). */
  private shake = 0;

  private mats: Record<
    "floor" | "wall" | "hole" | "rim" | "goal" | "goalLocked" | "gem" | "start" | "marble",
    StandardMaterial
  >;
  private holeTexture: DynamicTexture;

  layout!: MazeLayout;
  sim!: MarbleSim;
  level = 1;
  phase: Phase = "menu";
  private phaseBeforePause: Phase = "playing";
  private phaseTime = 0;
  timeLeft = 0;
  elapsed = 0;
  falls = 0;
  private tilt = { x: 0, z: 0 };
  private fallFrom = { x: 0, z: 0 };
  private fallHole = { x: 0, z: 0 };
  private progress: Progress;
  /** 3-star time for the current level. */
  par = 0;
  /** Set by main: return to the title screen / open the level select. */
  onMenu: () => void = () => {};
  onLevels: () => void = () => {};
  onSettings: (back: () => void) => void = () => {};

  constructor(
    canvas: HTMLCanvasElement,
    private ui: Ui,
    private input: TiltInput,
    private sfx: Sfx,
  ) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }, true);

    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.07, 0.09, 0.13, 1);
    this.scene.ambientColor = new Color3(0.25, 0.25, 0.28);

    this.camera = new ArcRotateCamera("cam", CAMERA_ALPHA, CAMERA_BETA, 20, Vector3.Zero(), this.scene);
    this.camera.fov = 0.75;
    this.camera.minZ = 0.1;

    const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, -0.3), this.scene);
    hemi.intensity = 0.55;
    hemi.groundColor = new Color3(0.2, 0.18, 0.2);
    this.hemi = hemi;

    const sun = new DirectionalLight("sun", new Vector3(-0.35, -1, 0.45), this.scene);
    sun.position = new Vector3(8, 20, -10);
    sun.intensity = 0.85;
    this.sun = sun;

    // Night world: a light that rides above the marble.
    this.spot = new SpotLight("spot", new Vector3(0, 8, 0), new Vector3(0, -1, 0), 1.05, 1.6, this.scene);
    this.spot.diffuse = new Color3(1, 0.95, 0.85);
    this.spot.specular = new Color3(1, 1, 1);
    this.spot.intensity = 1.5;
    this.spot.setEnabled(false);
    this.shadows = new ShadowGenerator(1024, sun);
    this.shadows.usePoissonSampling = true;
    this.shadows.bias = 0.0008;
    this.shadows.darkness = 0.35;

    this.glow = new GlowLayer("glow", this.scene, { mainTextureSamples: 2 });
    this.glow.intensity = 0.45;

    this.goalLight = new PointLight("goalLight", Vector3.Zero(), this.scene);
    this.goalLight.diffuse = new Color3(0.3, 1, 0.55);
    this.goalLight.specular = new Color3(0.3, 1, 0.55);
    this.goalLight.intensity = 0.6;
    this.goalLight.range = 4;

    this.board = new TransformNode("board", this.scene);
    this.board.rotationQuaternion = null;

    this.holeTexture = this.makeHoleTexture();
    this.mats = this.makeMaterials();
    this.themes = new Themes(this.scene);
    this.applyTheme(worldFor(1));
    this.setSkin(this.skin);

    this.marble = CreateSphere("marble", { diameter: DEFAULT_PARAMS.radius * 2, segments: 32 }, this.scene);
    this.marble.material = this.mats.marble;
    this.marble.parent = this.board;
    this.marble.rotationQuaternion = Quaternion.Identity();
    this.shadows.addShadowCaster(this.marble);
    this.glow.addExcludedMesh(this.marble);

    // Neon light trail behind the marble (Midnight world). The trail's cross-section follows its
    // generator's rotation, so it is driven by an anchor that tracks the marble's position and
    // faces its direction of travel, rather than by the spinning marble itself.
    this.trailAnchor = new TransformNode("trailAnchor", this.scene);
    this.trailAnchor.parent = this.board;
    this.trail = new TrailMesh("trail", this.trailAnchor, this.scene, {
      diameter: DEFAULT_PARAMS.radius * 0.9,
      length: 36,
      autoStart: false,
    });
    const trailMat = new StandardMaterial("trailMat", this.scene);
    trailMat.emissiveColor = new Color3(0.2, 0.75, 1);
    trailMat.diffuseColor = Color3.Black();
    trailMat.specularColor = Color3.Black();
    trailMat.disableLighting = true;
    trailMat.backFaceCulling = false;
    trailMat.alpha = 0.7;
    this.trail.material = trailMat;
    this.trail.alwaysSelectAsActiveMesh = true; // its bounding box never updates
    this.trail.setEnabled(false);

    // Ghost of your best run: a see-through marble with no shadow.
    this.ghostMesh = CreateSphere("ghost", { diameter: DEFAULT_PARAMS.radius * 2, segments: 20 }, this.scene);
    const ghostMat = new StandardMaterial("ghostMat", this.scene);
    ghostMat.diffuseColor = new Color3(0.45, 0.65, 1);
    ghostMat.emissiveColor = new Color3(0.25, 0.45, 0.95);
    ghostMat.specularColor = Color3.Black();
    ghostMat.alpha = 0.55;
    this.ghostMesh.material = ghostMat;
    this.ghostMesh.parent = this.board;
    this.ghostMesh.isPickable = false;
    this.ghostMesh.setEnabled(false);
    this.glow.addExcludedMesh(this.ghostMesh);

    this.confetti = this.makeConfetti();
    this.dust = this.makeDust();
    this.sparkle = this.makeSparkle();

    this.progress = loadProgress();
    try {
      this.setQuality(Number(localStorage.getItem(QUALITY_KEY)) || 0);
    } catch {
      /* storage unavailable */
    }

    this.scene.onBeforeRenderObservable.add(() => this.update(this.engine.getDeltaTime() / 1000));
    this.engine.runRenderLoop(() => this.scene.render());
    window.addEventListener("resize", () => this.checkCanvasSize());
  }

  get savedLevel(): number {
    return this.progress.maxLevel;
  }

  dailyBest(id: number): number | undefined {
    return this.progress.daily[id];
  }

  get totalStars(): number {
    return totalStars(this.progress);
  }

  /** Level select data: every unlocked level plus the next locked one. */
  levelList(): { n: number; stars: number; best?: number; locked: boolean; world: string; worldIdx: number }[] {
    const out = [];
    // Dev mode lists the first three laps of the worlds (60 levels), all playable.
    const last = this.devMode ? Math.max(60, this.progress.maxLevel + 1) : this.progress.maxLevel + 1;
    for (let n = 1; n <= last; n++) {
      out.push({
        n,
        stars: this.progress.stars[n] ?? 0,
        best: this.progress.best[n],
        locked: !this.devMode && n > this.progress.maxLevel,
        world: worldFor(n).name,
        worldIdx: worldIndex(n),
      });
    }
    return out;
  }

  /* ------------------------------------------------------------------ setup helpers */

  private makeHoleTexture(): DynamicTexture {
    const size = 256;
    const tex = new DynamicTexture("holeTex", { width: size, height: size }, this.scene, true);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.72, "rgba(0,0,0,1)");
    g.addColorStop(0.8, "rgba(10,6,4,0.85)");
    g.addColorStop(1, "rgba(30,18,10,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeMaterials() {
    // Floor and wall textures and colors come from the world theme (applyTheme).
    const floor = new StandardMaterial("floorMat", this.scene);
    const wall = new StandardMaterial("wallMat", this.scene);

    const hole = new StandardMaterial("holeMat", this.scene);
    hole.diffuseTexture = this.holeTexture;
    hole.useAlphaFromDiffuseTexture = true;
    hole.diffuseColor = Color3.Black();
    hole.specularColor = Color3.Black();
    hole.disableLighting = true;
    // Decals lie flat on the floor: pull them toward the camera in depth so they never z-fight it.
    hole.zOffset = -4;
    hole.emissiveColor = Color3.Black();

    const rim = new StandardMaterial("rimMat", this.scene);
    rim.diffuseColor = new Color3(0.35, 0.33, 0.32);
    rim.specularColor = new Color3(0.6, 0.6, 0.6);
    rim.specularPower = 40;
    // The rim must win over the hole decal, which is itself pulled forward over the floor.
    rim.zOffset = -8;

    const goal = new StandardMaterial("goalMat", this.scene);
    goal.diffuseColor = new Color3(0.1, 0.5, 0.25);
    goal.emissiveColor = new Color3(0.1, 0.8, 0.3);
    goal.specularColor = Color3.Black();

    const start = new StandardMaterial("startMat", this.scene);
    start.diffuseColor = new Color3(0.9, 0.85, 0.7);
    start.alpha = 0.35;
    start.specularColor = Color3.Black();
    start.zOffset = -4;

    const marble = new StandardMaterial("marbleMat", this.scene);
    marble.specularColor = new Color3(1, 1, 1);
    marble.specularPower = 90;
    marble.emissiveFresnelParameters = new FresnelParameters({
      leftColor: new Color3(0.55, 0.65, 0.85),
      rightColor: Color3.Black(),
      bias: 0.25,
      power: 2.5,
    });
    marble.emissiveColor = new Color3(0.08, 0.08, 0.1);

    const goalLocked = new StandardMaterial("goalLockedMat", this.scene);
    goalLocked.diffuseColor = new Color3(0.28, 0.3, 0.36);
    goalLocked.emissiveColor = new Color3(0.1, 0.11, 0.14);
    goalLocked.specularColor = Color3.Black();

    const gem = new StandardMaterial("gemMat", this.scene);
    gem.diffuseColor = new Color3(1, 0.72, 0.12);
    gem.emissiveColor = new Color3(0.32, 0.18, 0.0);
    gem.specularColor = new Color3(1, 1, 0.9);
    gem.specularPower = 48;

    return { floor, wall, hole, rim, goal, goalLocked, gem, start, marble };
  }

  private dotTexture(): DynamicTexture {
    if (this.dotTex) return this.dotTex;
    const tex = new DynamicTexture("dotTex", { width: 64, height: 64 }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 64, 64);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.6, "rgba(255,255,255,0.95)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(32, 32, 30, 0, Math.PI * 2);
    ctx.fill();
    tex.hasAlpha = true;
    tex.update();
    this.dotTex = tex;
    return tex;
  }

  private dotTex: DynamicTexture | null = null;

  /** Puffs of sawdust where the marble smacks a wall. */
  private makeDust(): ParticleSystem {
    const ps = new ParticleSystem("dust", 200, this.scene);
    ps.particleTexture = this.dotTexture();
    ps.emitter = Vector3.Zero();
    ps.minEmitBox = new Vector3(-0.05, 0, -0.05);
    ps.maxEmitBox = new Vector3(0.05, 0.1, 0.05);
    ps.color1 = new Color4(0.95, 0.85, 0.65, 0.9);
    ps.color2 = new Color4(0.8, 0.65, 0.45, 0.8);
    ps.colorDead = new Color4(0.8, 0.7, 0.5, 0);
    ps.minSize = 0.06;
    ps.maxSize = 0.16;
    ps.minLifeTime = 0.25;
    ps.maxLifeTime = 0.5;
    ps.emitRate = 0;
    ps.gravity = new Vector3(0, -4, 0);
    ps.direction1 = new Vector3(-1, 1.5, -1);
    ps.direction2 = new Vector3(1, 3, 1);
    ps.minEmitPower = 0.4;
    ps.maxEmitPower = 1.2;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /** Gold sparkles when a gem is collected. */
  private makeSparkle(): ParticleSystem {
    const ps = new ParticleSystem("sparkle", 200, this.scene);
    ps.particleTexture = this.dotTexture();
    ps.emitter = Vector3.Zero();
    ps.minEmitBox = new Vector3(-0.1, 0, -0.1);
    ps.maxEmitBox = new Vector3(0.1, 0.2, 0.1);
    ps.color1 = new Color4(1, 0.9, 0.4, 1);
    ps.color2 = new Color4(1, 0.7, 0.1, 1);
    ps.colorDead = new Color4(1, 1, 0.8, 0);
    ps.minSize = 0.05;
    ps.maxSize = 0.14;
    ps.minLifeTime = 0.3;
    ps.maxLifeTime = 0.7;
    ps.emitRate = 0;
    ps.gravity = new Vector3(0, -3, 0);
    ps.direction1 = new Vector3(-2, 2, -2);
    ps.direction2 = new Vector3(2, 5, 2);
    ps.minEmitPower = 0.6;
    ps.maxEmitPower = 1.4;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    return ps;
  }

  /** Emits `count` particles from a board-space point (emitters are world space; the board tilts). */
  private emitAt(ps: ParticleSystem, x: number, y: number, z: number, count: number): void {
    ps.emitter = Vector3.TransformCoordinates(new Vector3(x, y, z), this.board.computeWorldMatrix(true));
    ps.manualEmitCount = count;
    if (!ps.isStarted()) ps.start();
  }

  private makeConfetti(): ParticleSystem {
    const ps = new ParticleSystem("confetti", 400, this.scene);
    ps.particleTexture = this.dotTexture();
    ps.emitter = Vector3.Zero();
    ps.minEmitBox = new Vector3(-0.2, 0, -0.2);
    ps.maxEmitBox = new Vector3(0.2, 0.2, 0.2);
    ps.color1 = new Color4(1, 0.85, 0.2, 1);
    ps.color2 = new Color4(0.3, 1, 0.6, 1);
    ps.colorDead = new Color4(1, 0.3, 0.6, 0);
    ps.minSize = 0.08;
    ps.maxSize = 0.2;
    ps.minLifeTime = 0.6;
    ps.maxLifeTime = 1.4;
    ps.emitRate = 0;
    ps.gravity = new Vector3(0, -12, 0);
    ps.direction1 = new Vector3(-1.5, 5, -1.5);
    ps.direction2 = new Vector3(1.5, 8, 1.5);
    ps.minEmitPower = 0.8;
    ps.maxEmitPower = 1.6;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    return ps;
  }

  /* ------------------------------------------------------------------ level building */

  /** Paints (once) and applies a marble skin. */
  setSkin(skin: Skin): void {
    this.skin = skin;
    let tex = this.skinTextures.get(skin.id);
    if (!tex) {
      const make = (name: string) => {
        const t = new DynamicTexture(name, { width: 512, height: 256 }, this.scene, true);
        skin.paint(t.getContext() as CanvasRenderingContext2D, 512, 256);
        t.update();
        return t;
      };
      const diffuse = make(`skin-${skin.id}`);
      let emissive: DynamicTexture | null = null;
      if (skin.glow > 0) {
        emissive = make(`skin-${skin.id}-glow`);
        emissive.level = skin.glow;
      }
      tex = { diffuse, emissive };
      this.skinTextures.set(skin.id, tex);
    }
    const m = this.mats.marble;
    m.diffuseTexture = tex.diffuse;
    m.emissiveTexture = tex.emissive;
    m.specularColor = new Color3(skin.specular, skin.specular, skin.specular);
    m.specularPower = skin.specularPower;
    m.alpha = skin.alpha;
  }

  /** Switches materials, lighting and physics to a world. */
  private applyTheme(world: World): void {
    this.world = world;
    const look = this.themes.get(this.world.id);
    this.mats.floor.diffuseTexture = look.floorTex;
    this.mats.floor.specularColor = look.floorSpecular;
    this.mats.wall.diffuseTexture = look.wallTex;
    this.mats.wall.specularColor = look.wallSpecular;
    this.mats.wall.emissiveColor = look.wallEmissive;
    this.mats.rim.diffuseColor = look.rimColor;
    this.mats.marble.emissiveColor = look.marbleEmissive;
    this.scene.clearColor = look.clear;
    this.scene.ambientColor = look.ambient;
    this.hemi.intensity = look.hemi;
    this.sun.intensity = look.sun;
    this.glow.intensity = look.glow;
    this.spot.setEnabled(look.spotlight);
    this.trail?.setEnabled(look.spotlight); // undefined during construction
    this.music?.setWorld(world.id);
  }

  /** Builds a level's board behind the title screen without starting play. */
  showPreview(level: number): void {
    this.boardRise = 1;
    this.level = Math.max(1, level);
    this.daily = null;
    this.layout = generateLevel(this.level);
    this.applyTheme(worldFor(this.level));
    this.buildLevelMeshes();
    const s = this.startPos();
    this.sim = new MarbleSim(s.x, s.z, this.layout.walls, this.layout.holes, this.world.physics);
    this.marble.position.set(s.x, DEFAULT_PARAMS.radius, s.z);
    this.marble.scaling.setAll(1);
    this.marble.visibility = 1;
    this.fitCamera();
    this.ghost = null;
    this.ghostMesh.setEnabled(false);
    this.setPhase("menu");
  }

  startLevel(level: number): void {
    this.level = Math.max(1, Math.floor(level));
    this.daily = null;
    this.begin(generateLevel(this.level), levelConfig(this.level).timeLimit, worldFor(this.level));
  }

  /** Today's shared maze. */
  startDaily(id: number): void {
    this.daily = id;
    const world = worldForDaily(id);
    const w = WORLDS.indexOf(world);
    this.begin(generateDaily(id, w), dailyConfig(id, w).timeLimit, world);
  }

  /** "Level 7" or "Daily Maze". */
  get label(): string {
    return this.daily !== null ? "Daily Maze" : `Level ${this.level}`;
  }

  private restart(): void {
    if (this.daily !== null) this.startDaily(this.daily);
    else this.startLevel(this.level);
  }

  /** Key for saved ghosts: the level number, or d<YYYYMMDD> for daily mazes. */
  private get runKey(): string | number {
    return this.daily !== null ? `d${this.daily}` : this.level;
  }

  private get bestTime(): number | undefined {
    return this.daily !== null ? this.progress.daily[this.daily] : this.progress.best[this.level];
  }

  private begin(layout: MazeLayout, timeLimit: number, world: World): void {
    this.autopilot = null;
    this.layout = layout;
    this.applyTheme(world);
    this.buildLevelMeshes();
    const s = this.startPos();
    this.sim = new MarbleSim(s.x, s.z, this.layout.walls, this.layout.holes, this.world.physics);
    this.timeLeft = timeLimit;
    this.par = parTime(this.layout);
    this.elapsed = 0;
    this.ghostRec = new GhostRecorder();
    this.ghost = this.ghostEnabled ? loadGhost(this.runKey) : null;
    this.ghostMesh.setEnabled(!!this.ghost);
    this.ghostMesh.visibility = 1;
    this.placeGhost();
    this.trail.stop();
    this.falls = 0;
    this.tilt = { x: 0, z: 0 };
    this.input.releaseAll();
    this.input.calibrate();
    this.ui.hidePanel();
    this.ui.showHud(true);
    this.ui.showLevelButton(true);
    this.updateHud();
    this.fitCamera(); // after the HUD is visible so its height is measured
    this.setPhase("dropping");
    this.boardRise = 0;
    const n = this.layout.gems.length;
    const line = `${n} ${n === 1 ? "gem" : "gems"} · ★★★ under ${this.par}s`;
    if (this.daily !== null) {
      this.ui.banner("Daily Maze", `${this.world.name} · ${line}`);
    } else if (isWorldStart(this.level) && this.level > 1) {
      // New world: introduce it and its twist; the level line follows as a toast.
      this.ui.banner(this.world.name, this.world.twist);
      setTimeout(() => this.ui.toast(`Level ${this.level} · ${line}`, 2400), 1900);
    } else {
      this.ui.banner(`Level ${this.level}`, line);
    }
    this.ui.hint(false);
    this.hintActive = this.daily === null && this.level === 1 && this.progress.best[1] === undefined;
    if (this.hintActive) setTimeout(() => this.hintActive && this.ui.hint(true), 1200);
    const best = this.bestTime;
    if (this.ghost && best !== undefined) setTimeout(() => this.ui.toast(`👻 Racing your best: ${formatTime(best)}s`, 2200), 1500);
  }

  private startPos() {
    return cellCenter(this.layout.start, this.layout.cols, this.layout.rows, this.layout.cellSize);
  }

  private goalPos() {
    return cellCenter(this.layout.goal, this.layout.cols, this.layout.rows, this.layout.cellSize);
  }

  private buildLevelMeshes(): void {
    if (this.levelRoot) {
      for (const m of this.levelRoot.getChildMeshes()) this.shadows.removeShadowCaster(m);
      this.levelRoot.dispose(false, false);
    }
    const L = this.layout;
    const root = new TransformNode("level", this.scene);
    root.parent = this.board;
    this.levelRoot = root;

    // Base slab with a rim around the maze.
    const margin = BOARD_MARGIN;
    const base = CreateBox("base", { width: L.width + margin, depth: L.depth + margin, height: BASE_THICKNESS }, this.scene);
    base.position.y = -BASE_THICKNESS / 2;
    base.parent = root;
    base.material = this.mats.floor;
    (this.mats.floor.diffuseTexture as DynamicTexture).uScale = (L.width + margin) / 6;
    (this.mats.floor.diffuseTexture as DynamicTexture).vScale = (L.depth + margin) / 6;
    base.receiveShadows = true;

    // Walls, merged into a single draw call.
    const pieces = L.walls.map((w, i) => {
      const b = CreateBox(`w${i}`, { width: w.w, depth: w.d, height: WALL_HEIGHT }, this.scene);
      b.position.set(w.x, WALL_HEIGHT / 2, w.z);
      return b;
    });
    const walls = Mesh.MergeMeshes(pieces, true, true);
    if (walls) {
      walls.name = "walls";
      walls.parent = root;
      walls.material = this.mats.wall;
      walls.receiveShadows = true;
      this.shadows.addShadowCaster(walls);
    }

    // Holes: a dark gradient disc and a metal rim.
    for (const [i, h] of L.holes.entries()) {
      const disc = CreateDisc(`hole${i}`, { radius: h.radius * 1.25, tessellation: 40 }, this.scene);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(h.x, 0.015, h.z);
      disc.parent = root;
      disc.material = this.mats.hole;
      const rim = CreateTorus(`rim${i}`, { diameter: h.radius * 2.05, thickness: 0.07, tessellation: 40 }, this.scene);
      rim.position.set(h.x, 0.0, h.z);
      rim.parent = root;
      rim.material = this.mats.rim;
    }

    // Start marker.
    const s = this.startPos();
    const startDisc = CreateDisc("start", { radius: 0.6, tessellation: 40 }, this.scene);
    startDisc.rotation.x = Math.PI / 2;
    startDisc.position.set(s.x, 0.01, s.z);
    startDisc.parent = root;
    startDisc.material = this.mats.start;

    // Goal: glowing pad and a spinning ring.
    const g = this.goalPos();
    const pad = CreateCylinder("goalPad", { diameter: GOAL_RADIUS * 2.1, height: 0.04, tessellation: 40 }, this.scene);
    pad.position.set(g.x, 0.02, g.z);
    pad.parent = root;
    pad.material = this.mats.goal;
    const ring = CreateTorus("goalRing", { diameter: 1.25, thickness: 0.08, tessellation: 48 }, this.scene);
    ring.position.set(g.x, 0.5, g.z);
    ring.parent = root;
    ring.material = this.mats.goal;
    this.goalRing = ring;
    this.goalPad = pad;
    this.goalLight.parent = root;
    this.goalLight.position.set(g.x, 1.2, g.z);

    // Gems: spinning gold octahedrons. The goal stays locked until every one is collected.
    this.gemMeshes = L.gems.map((gem, i) => {
      // Octahedron stretched tall, flat shaded so each facet catches the light.
      const m = CreatePolyhedron(`gem${i}`, { type: 1, size: 0.34, sizeY: 0.5 }, this.scene);
      m.convertToFlatShadedMesh();
      m.position.set(gem.x, 0.6, gem.z);
      m.parent = root;
      m.material = this.mats.gem;
      this.shadows.addShadowCaster(m);
      return m;
    });
    this.gemPops = [];
    this.collected = L.gems.map(() => false);
    this.setGoalOpen(L.gems.length === 0, false);
  }

  get gemsCollected(): number {
    return this.collected.filter(Boolean).length;
  }

  private setGoalOpen(open: boolean, announce: boolean): void {
    this.goalOpen = open;
    const mat = open ? this.mats.goal : this.mats.goalLocked;
    if (this.goalPad) this.goalPad.material = mat;
    if (this.goalRing) this.goalRing.material = mat;
    this.goalLight.intensity = open ? 0.6 : 0;
    if (!announce) return;
    this.sfx.goalOpen();
    this.ui.toast("Goal open! Roll to the green ring");
    this.burst(this.goalPos(), 70);
  }

  /** Confetti from a board-space point (emitters are in world space, and the board is tilted). */
  private burst(p: { x: number; z: number }, count: number): void {
    this.emitAt(this.confetti, p.x, 0.3, p.z, count);
  }

  /**
   * "Close call!": the marble got well into a hole's lip (being pulled in) and escaped. Measured
   * as how deep inside the lip it got, so a graze doesn't count but a real wobble does.
   */
  private checkCloseCall(x: number, z: number): void {
    let depth = 0;
    for (const h of this.layout.holes) {
      const lip = h.radius + DEFAULT_PARAMS.radius * 0.35;
      const d = Math.hypot(h.x - x, h.z - z);
      if (d < lip) depth = Math.max(depth, (lip - d) / lip);
    }
    if (depth > 0) {
      this.lipDepth = Math.max(this.lipDepth, depth);
      return;
    }
    if (this.lipDepth > 0.25 && this.elapsed - this.lastCloseCall > 4) {
      this.lastCloseCall = this.elapsed;
      this.ui.toast(this.lipDepth > 0.38 ? "😮 Whoa, close call!" : "Close call!", 1200);
      this.vibrate(10);
    }
    this.lipDepth = 0;
  }

  /** Ghost marble follows the saved best run in level time, then fades at its finish. */
  private placeGhost(): void {
    if (!this.ghost) return;
    const p = this.ghost.at(this.elapsed);
    this.ghostMesh.position.set(p.x, DEFAULT_PARAMS.radius, p.z);
    const over = this.elapsed - this.ghost.duration;
    this.ghostMesh.visibility = over > 0 ? Math.max(0, 1 - over / 0.6) : 1;
  }

  private collectGem(i: number): void {
    this.collected[i] = true;
    const mesh = this.gemMeshes[i];
    this.shadows.removeShadowCaster(mesh);
    this.gemPops.push({ mesh, t: 0 });
    const gem = this.layout.gems[i];
    this.emitAt(this.sparkle, gem.x, 0.6, gem.z, 40);
    this.ui.popGems();
    this.sfx.pickup(this.gemsCollected, this.collected.length);
    this.vibrate(15);
    if (this.collected.every(Boolean)) this.setGoalOpen(true, true);
  }

  /** Frames the whole board for the current screen shape (portrait phone or landscape desktop). */
  private fitCamera(): void {
    const L = this.layout;
    // Use the CSS layout size: the backing buffer can still be the default 300x150 at startup.
    const canvas = this.engine.getRenderingCanvas()!;
    const cw = canvas.clientWidth || window.innerWidth;
    const ch = canvas.clientHeight || window.innerHeight;
    // Keep the board clear of the HUD bar (measured when visible, so the title screen matches).
    const hud = document.getElementById("hud");
    const hudPx = Math.max(64, hud && !hud.classList.contains("hidden") ? hud.getBoundingClientRect().height : 0);
    const edgePx = 10;
    const fit = fitCamera({
      halfW: (L.width + BOARD_MARGIN) / 2,
      halfD: (L.depth + BOARD_MARGIN) / 2,
      yMin: -BASE_THICKNESS,
      yMax: WALL_HEIGHT,
      maxTilt: MAX_TILT,
      alpha: CAMERA_ALPHA,
      beta: CAMERA_BETA,
      fov: this.camera.fov,
      aspect: cw / Math.max(1, ch),
      safe: {
        left: -1 + (2 * edgePx) / cw,
        right: 1 - (2 * edgePx) / cw,
        bottom: -1 + (2 * edgePx) / ch,
        top: 1 - (2 * (hudPx + 4)) / ch,
      },
    });
    // Order matters: assigning a new target keeps the camera where it is and recomputes
    // alpha/beta/radius from that position, so set the target first, then the angles and distance.
    this.camera.target = new Vector3(0, 0, fit.targetZ);
    this.camera.alpha = CAMERA_ALPHA;
    this.camera.beta = CAMERA_BETA;
    this.camera.radius = fit.radius;
    // Depth precision depends on near/far. A 0.1 near plane with the camera 25-50 units away left
    // too little precision to separate the hole decals from the floor (the flicker). The whole
    // board is always well past 30% of the camera distance, so clip there.
    this.camera.minZ = fit.radius * 0.3;
    this.camera.maxZ = fit.radius * 3;
  }

  /* ------------------------------------------------------------------ state */

  private setPhase(p: Phase): void {
    this.phase = p;
    this.phaseTime = 0;
    this.music?.duck(p === "menu" || p === "paused" || p === "won" || p === "timeout");
  }

  pause(): void {
    if (this.phase === "menu" || this.phase === "paused" || this.phase === "won" || this.phase === "timeout") return;
    this.phaseBeforePause = this.phase;
    this.setPhase("paused");
    this.input.releaseAll();
    this.showPausePanel();
  }

  private showPausePanel(): void {
    this.ui.showPanel(
      "Paused",
      `<p>${this.label} · ${formatTime(this.timeLeft)} left</p>`,
      [
        { label: "Resume", primary: true, onClick: () => this.resume() },
        { label: "Restart", onClick: () => this.restart() },
        ...(this.devMode && this.daily === null
          ? [
              { label: "Next level ▶ (dev)", onClick: () => this.startLevel(this.level + 1) },
              ...(this.level > 1 ? [{ label: "◀ Previous level (dev)", onClick: () => this.startLevel(this.level - 1) }] : []),
            ]
          : []),
        { label: "Settings", onClick: () => this.onSettings(() => this.showPausePanel()) },
        { label: "Levels", onClick: () => this.leaveTo(this.onLevels) },
        { label: "Main menu", onClick: () => this.leaveTo(this.onMenu) },
      ],
    );
  }

  /** Stop the current run and hand over to a menu. */
  private leaveTo(go: () => void): void {
    this.autopilot = null;
    this.hintActive = false;
    this.ui.hint(false);
    this.ui.showHud(false);
    this.showPreview(this.daily !== null ? this.progress.maxLevel : this.level);
    go();
  }

  resume(): void {
    if (this.phase !== "paused") return;
    this.ui.hidePanel();
    this.input.calibrate();
    this.phase = this.phaseBeforePause;
    this.music?.duck(false);
  }

  togglePause(): void {
    if (this.phase === "paused") this.resume();
    else this.pause();
  }

  private updateHud(): void {
    const crossed = this.ui.updateHud({
      label: this.label,
      timeLeft: this.timeLeft,
      falls: this.falls,
      gems: this.gemsCollected,
      gemsTotal: this.collected.length,
    });
    if (crossed && this.phase === "playing") this.sfx.tick();
  }

  /* ------------------------------------------------------------------ main loop */

  private lastCanvasSize = "";

  /** Mobile browsers change layout size (URL bar, rotation) without always firing resize. */
  private checkCanvasSize(): void {
    const c = this.engine.getRenderingCanvas()!;
    const key = `${c.clientWidth}x${c.clientHeight}`;
    if (key === this.lastCanvasSize) return;
    this.lastCanvasSize = key;
    this.engine.resize();
    if (this.layout) this.fitCamera();
  }

  private update(dt: number): void {
    dt = Math.min(dt, 0.1);
    this.checkCanvasSize();
    this.phaseTime += dt;

    const now = performance.now() / 1000;
    this.gemMeshes.forEach((m, i) => {
      if (this.collected[i]) return;
      m.rotation.y += dt * 2.2;
      m.position.y = 0.6 + Math.sin(now * 3 + i * 1.7) * 0.08;
    });
    for (const pop of this.gemPops) {
      pop.t += dt;
      const k = Math.min(1, pop.t / 0.3);
      pop.mesh.scaling.setAll(1 + k * 0.9);
      pop.mesh.position.y += dt * 3;
      pop.mesh.visibility = 1 - k;
      if (k >= 1) pop.mesh.setEnabled(false);
    }
    this.gemPops = this.gemPops.filter((p) => p.t < 0.3);

    if (this.goalRing) {
      this.goalRing.rotation.y += dt * 1.6;
      this.goalRing.position.y = 0.45 + Math.sin(performance.now() / 400) * 0.08;
    }
    // Level start: the new board rises up from below (the marble drops in as it arrives).
    if (this.boardRise < 1) {
      this.boardRise = Math.min(1, this.boardRise + dt / 0.55);
      const e = 1 - Math.pow(1 - this.boardRise, 3);
      this.board.position.y = -(1 - e) * 5;
    } else if (this.board.position.y !== 0) {
      this.board.position.y = 0;
    }

    if (this.phase === "menu") {
      // Gentle idle wobble behind the title screen.
      const t = performance.now() / 1000;
      this.board.rotation.z = Math.sin(t * 0.7) * 0.06;
      this.board.rotation.x = Math.cos(t * 0.5) * 0.05;
      return;
    }
    if (this.spot.isEnabled()) {
      const m = this.marble.getAbsolutePosition();
      this.spot.position.set(m.x, m.y + 7.5, m.z);
    }

    // Speed-driven rolling sound: only while the marble is actually rolling on the board.
    this.sfx.roll(this.phase === "playing" ? Math.hypot(this.sim.state.vx, this.sim.state.vz) : 0);

    // Camera shake rides on the screen offset (moving the target would re-aim the camera).
    if (this.shake > 0.001) {
      this.shake *= Math.exp(-7 * dt);
      const amp = this.shake * this.camera.radius * 0.02;
      this.camera.targetScreenOffset.set((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    } else if (this.shake !== 0) {
      this.shake = 0;
      this.camera.targetScreenOffset.set(0, 0);
    }

    if (this.phase === "paused") return;

    // Board tilt follows input only while playing; otherwise eases back to level.
    const want =
      this.phase !== "playing" ? { x: 0, z: 0 } : this.autopilot ? this.autopilot.tilt(this.sim.state) : this.input.read();
    if (this.hintActive && Math.hypot(want.x, want.z) > 0.2) {
      this.hintActive = false;
      this.ui.hint(false);
    }
    const k = 1 - Math.exp(-TILT_RESPONSE * dt);
    this.tilt.x += (want.x * MAX_TILT - this.tilt.x) * k;
    this.tilt.z += (want.z * MAX_TILT - this.tilt.z) * k;
    // See tests/visual-tilt.test.ts: rotation.z < 0 lowers +x, rotation.x > 0 lowers +z.
    this.board.rotation.z = -this.tilt.x;
    this.board.rotation.x = this.tilt.z;

    const r = DEFAULT_PARAMS.radius;
    switch (this.phase) {
      case "dropping": {
        const s = this.sim.state;
        const t = Math.min(1, this.phaseTime / DROP_TIME);
        this.marble.position.set(s.x, r + (1 - easeOutBounce(t)) * 4, s.z);
        this.marble.scaling.setAll(1);
        this.marble.visibility = 1;
        if (t >= 1) {
          this.input.calibrate();
          this.setPhase("playing");
          this.trailAnchor.position.set(s.x, r * 0.6, s.z);
          this.trailAnchor.computeWorldMatrix(true);
          if (this.trail.isEnabled()) {
            this.trail.reset();
            this.trail.start();
          }
        }
        break;
      }
      case "playing": {
        this.watchFrameRate(dt);
        const before = { x: this.sim.state.x, z: this.sim.state.z };
        const ev = this.sim.update(dt, this.tilt.x, this.tilt.z);
        const s = this.sim.state;
        this.rollMarble(s.x - before.x, s.z - before.z);
        this.marble.position.set(s.x, r, s.z);
        this.trailAnchor.position.set(s.x, r * 0.6, s.z);
        if (Math.hypot(s.vx, s.vz) > 0.2) this.trailAnchor.rotation.y = Math.atan2(s.vx, s.vz);
        if (ev.impact > 1.2) {
          this.sfx.click(ev.impact);
          if (ev.impact > 2.5) {
            const r0 = DEFAULT_PARAMS.radius;
            this.emitAt(this.dust, s.x - ev.impactNx * r0, 0.15, s.z - ev.impactNz * r0, Math.min(24, Math.round(ev.impact * 2.5)));
          }
          if (ev.impact > 6) {
            this.shake = Math.max(this.shake, 0.04 * Math.min(1, (ev.impact - 6) / 6));
            this.vibrate(8);
          }
        }

        this.timeLeft -= dt;
        this.elapsed += dt;
        this.ghostRec.record(this.elapsed, s.x, s.z);
        this.placeGhost();

        if (ev.fellInto >= 0) {
          const h = this.layout.holes[ev.fellInto];
          this.fallFrom = { x: s.x, z: s.z };
          this.fallHole = { x: h.x, z: h.z };
          this.falls++;
          this.lipDepth = 0;
          this.sfx.fall();
          this.vibrate(60);
          this.shake = 0.12;
          this.setPhase("falling");
        } else {
          this.checkCloseCall(s.x, s.z);
          this.layout.gems.forEach((gem, i) => {
            if (!this.collected[i] && Math.hypot(gem.x - s.x, gem.z - s.z) < PICKUP_RADIUS) this.collectGem(i);
          });
          const g = this.goalPos();
          const atGoal = Math.hypot(s.x - g.x, s.z - g.z) < GOAL_RADIUS;
          if (atGoal && this.goalOpen) this.win();
          else if (this.timeLeft <= 0) this.timeOut();
          else if (atGoal && this.elapsed - this.lastLockedHint > 2.5) {
            this.lastLockedHint = this.elapsed;
            const left = this.collected.length - this.gemsCollected;
            this.ui.toast(`Locked: ${left} more ${left === 1 ? "gem" : "gems"} to collect`);
          }
        }
        this.updateHud();
        break;
      }
      case "falling": {
        const t = Math.min(1, this.phaseTime / FALL_TIME);
        const e = t * t;
        const x = this.fallFrom.x + (this.fallHole.x - this.fallFrom.x) * Math.min(1, t * 2.5);
        const z = this.fallFrom.z + (this.fallHole.z - this.fallFrom.z) * Math.min(1, t * 2.5);
        this.marble.position.set(x, r - e * 1.6, z);
        this.marble.scaling.setAll(1 - e * 0.35);
        this.marble.visibility = 1 - Math.max(0, t - 0.6) / 0.4;
        if (t >= 1) {
          const s = this.startPos();
          this.sim.reset(s.x, s.z);
          if (this.autopilot) this.autopilot = new Autopilot(this.layout);
          this.trail.stop();
          this.setPhase("dropping");
        }
        break;
      }
      case "won": {
        const g = this.goalPos();
        const t = Math.min(1, this.phaseTime / 0.5);
        const s = this.sim.state;
        this.marble.position.set(s.x + (g.x - s.x) * t, r + Math.sin(t * Math.PI) * 0.3, s.z + (g.z - s.z) * t);
        if (this.phaseTime > 1.1 && !this.ui.panelOpen) this.showWinPanel();
        break;
      }
      default:
        break;
    }
  }

  /** Rotates the marble so it visibly rolls by the given board-space displacement. */
  private rollMarble(dx: number, dz: number): void {
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-6) return;
    // Axis (dz, 0, -dx) rolls the top of the marble toward the direction of travel
    // (verified in tests/visual-tilt.test.ts).
    const axis = new Vector3(dz / dist, 0, -dx / dist);
    const delta = Quaternion.RotationAxis(axis, dist / DEFAULT_PARAMS.radius);
    this.marble.rotationQuaternion = delta.multiply(this.marble.rotationQuaternion!);
    this.marble.rotationQuaternion.normalize();
  }

  /** "High", "Medium", "Low" or "Lowest", for the settings screen. */
  get qualityName(): string {
    return ["High", "Medium", "Low", "Lowest"][this.quality];
  }

  /** Back to full quality; it will step down again only if the frame rate needs it. */
  resetQuality(): void {
    this.setQuality(0);
    this.fpsWindow = { frames: 0, time: 0 };
    try {
      localStorage.removeItem(QUALITY_KEY);
    } catch {
      /* ignore */
    }
  }

  private setQuality(q: number): void {
    this.quality = Math.max(0, Math.min(3, Math.floor(q)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.engine.setHardwareScalingLevel(this.quality >= 1 ? 1 : 1 / dpr);
    this.glow.isEnabled = this.quality < 2;
    this.sun.shadowEnabled = this.quality < 3;
  }

  /** Steps quality down if the frame rate stays low while playing (checked every 3 seconds). */
  private watchFrameRate(dt: number): void {
    if (!this.adaptive || this.quality >= 3) return;
    this.fpsWindow.frames++;
    this.fpsWindow.time += dt;
    if (this.fpsWindow.time < 3) return;
    const fps = this.fpsWindow.frames / this.fpsWindow.time;
    this.fpsWindow = { frames: 0, time: 0 };
    if (fps >= 40) return;
    // Skip the resolution step on screens that already render at 1x.
    let next = this.quality + 1;
    if (next === 1 && (window.devicePixelRatio || 1) <= 1) next = 2;
    this.setQuality(next);
    try {
      localStorage.setItem(QUALITY_KEY, String(this.quality));
    } catch {
      /* ignore */
    }
  }

  private vibrate(ms: number): void {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* unsupported */
    }
  }

  private win(): void {
    this.setPhase("won");
    this.sfx.win();
    this.vibrate(30);
    this.burst(this.goalPos(), 160);

    const starsBefore = totalStars(this.progress);
    const time = this.elapsed;
    const prevBest = this.bestTime;
    const isBest = prevBest === undefined || time < prevBest;
    const stars = starsFor(time, this.par);
    if (isBest) {
      if (this.daily !== null) this.progress.daily[this.daily] = time;
      else this.progress.best[this.level] = time;
      saveGhost(this.runKey, this.ghostRec);
    }
    if (this.daily === null) {
      this.progress.stars[this.level] = Math.max(this.progress.stars[this.level] ?? 0, stars);
      this.progress.maxLevel = Math.max(this.progress.maxLevel, this.level + 1);
    }
    saveProgress(this.progress);
    this.lastWin = { time, isBest, prevBest, stars };
    const unlocked = newlyUnlocked(starsBefore, totalStars(this.progress));
    if (unlocked.length) {
      setTimeout(() => {
        this.sfx.goalOpen();
        this.ui.toast(`🎉 New marble unlocked: ${unlocked.map((u) => u.name).join(", ")}!`, 3500);
      }, 1800);
    }
  }

  private lastWin: { time: number; isBest: boolean; prevBest: number | undefined; stars: number } | null = null;

  private showWinPanel(): void {
    const w = this.lastWin;
    if (!w) return;
    const bestLine = w.isBest
      ? `<p class="best">${w.prevBest === undefined ? "First clear!" : "New best time!"}</p>`
      : `<p>Best: ${formatTime(w.prevBest!)}s</p>`;
    const starHtml = [1, 2, 3].map((i) => `<span class="${i <= w.stars ? "" : "dim"}">★</span>`).join("");
    const nextStar =
      w.stars === 3
        ? "Perfect run!"
        : w.stars === 2
          ? `★★★ under ${this.par}s`
          : `★★ under ${Math.floor(this.par * 1.5)}s · ★★★ under ${this.par}s`;
    this.ui.showLevelButton(false);
    this.ui.showPanel(
      `${this.label} cleared`,
      `<p class="stars">${starHtml}</p><p class="big">${formatTime(w.time)}s</p>${bestLine}<p class="par">${nextStar}</p><p>${this.collected.length} gems · ${this.falls} ${this.falls === 1 ? "fall" : "falls"}</p>`,
      [
        this.daily !== null
          ? { label: "Main menu", primary: true, onClick: () => this.leaveTo(this.onMenu) }
          : { label: "Next level", primary: true, onClick: () => this.startLevel(this.level + 1) },
        { label: w.stars < 3 ? "Retry for ★★★" : "Replay", onClick: () => this.restart() },
        { label: "Levels", onClick: () => this.leaveTo(this.onLevels) },
        { label: "Share", onClick: () => void this.share(w.time, w.stars) },
      ],
      "win",
    );
  }

  private async share(time: number, stars: number): Promise<void> {
    const url = location.href.split("?")[0].split("#")[0];
    const what = this.daily !== null ? `Daily Maze ${this.daily}` : `Level ${this.level}`;
    const text = `Tilt Marble Maze · ${what} (${this.world.name}) ${"★".repeat(stars)}${"☆".repeat(3 - stars)} in ${formatTime(time)}s. Beat that:`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Tilt Marble Maze", text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      this.ui.toast("Copied to clipboard");
    } catch {
      /* share sheet dismissed */
    }
  }

  private timeOut(): void {
    this.timeLeft = 0;
    this.setPhase("timeout");
    this.sfx.timeout();
    this.vibrate(120);
    this.ui.showLevelButton(false);
    this.ui.showPanel(
      "Out of time",
      `<p>${this.label} · ${this.falls} ${this.falls === 1 ? "fall" : "falls"}</p><p>Shortcut: tilt hard, then ease off before corners.</p>`,
      [
        { label: "Try again", primary: true, onClick: () => this.restart() },
        { label: "Levels", onClick: () => this.leaveTo(this.onLevels) },
        { label: "Main menu", onClick: () => this.leaveTo(this.onMenu) },
      ],
    );
  }

  /* ------------------------------------------------------------------ debug hooks (used by e2e tests) */

  private autopilot: Autopilot | null = null;

  /** Debug only: let the autopilot drive until the level ends. */
  debugAutopilot(on: boolean): void {
    this.autopilot = on && this.layout ? new Autopilot(this.layout) : null;
  }

  /** Debug only: put the marble somewhere (board coordinates), at rest. */
  debugTeleport(x: number, z: number): void {
    if (this.sim) this.sim.state = { x, z, vx: 0, vz: 0 };
  }

  debugSnapshot() {
    const toWorld = (c: { col: number; row: number }) =>
      cellCenter(c, this.layout.cols, this.layout.rows, this.layout.cellSize);
    return {
      phase: this.phase,
      level: this.level,
      timeLeft: this.timeLeft,
      falls: this.falls,
      gems: this.gemsCollected,
      gemsTotal: this.collected.length,
      goalOpen: this.goalOpen,
      ghost: !!this.ghost,
      music: this.music ? this.music.enabled : null,
      skin: this.skin.id,
      quality: this.quality,
      stars: totalStars(this.progress),
      marble: this.sim ? { ...this.sim.state } : null,
      solution: this.layout ? this.layout.solution.map(toWorld) : [],
      holes: this.layout ? this.layout.holes : [],
      camera: { radius: this.camera.radius, alpha: this.camera.alpha, beta: this.camera.beta, fov: this.camera.fov, targetZ: this.camera.target.z },
    };
  }
}
