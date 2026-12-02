import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OctahedronGeometry,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RingGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import type { InputManager } from "../core/InputManager";
import type { PlayerGrowth } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { Player } from "../entities/Player";
import type { GameScene } from "../scene/GameScene";
import { VISUAL_COLORS } from "../visual/VisualConfig";

export const CHAPTER3_NUTRIENT_TARGET = 20;
export const CHAPTER3_CRACK_THRESHOLD = Math.ceil(CHAPTER3_NUTRIENT_TARGET * 0.8);

const START_SIZE = 1.8;
const END_SIZE = 2.8;
const WALL_Z = -35;
const WALL_HIT_Z = -33.45;
const CHARGE_DURATION = 1.4;
const DASH_DURATION = 0.8;
const DASH_SPEED = 18;
const DASH_COOLDOWN = 0.9;
const ROOT_DURATION = 3;
const ROOT_COOLDOWN = 6;
const MAGNET_RADIUS = 2.6;
const ATTRACTION_RADIUS = 6.2;
const TRAIL_COUNT = 120;
const TRAIL_DURATION = 3.8;
const SAND_COUNT = 150;
const COMPLETION_DURATION = 2.4;
const HIT_STOP_DURATION = 0.1;

const NUTRIENT_POSITIONS: readonly (readonly [number, number])[] = [
  [0,0], [5,-2], [10,-4], [14,-6],
  [8,-8], [2,-9], [-5,-10], [-13,-12],
  [-8,-14], [-2,-15], [5,-16], [13,-18],
  [8,-20], [2,-21], [-5,-22], [-13,-24],
  [-8,-26], [-2,-28], [5,-29], [12,-31],
];

export interface Chapter3Callbacks {
  onProgress: (collected: number, target: number) => void;
  onEnergy: (energy: number, maxEnergy: number) => void;
  onHealth: (hp: number, maxHp: number) => void;
  onDashCooldown: (remaining: number, duration: number) => void;
  onDamage: () => void;
  onDash: () => void;
  onPulse: () => void;
  onMessage: (message: string) => void;
  onComplete: () => void;
  onDefeat: () => void;
  onHitStop: (seconds: number) => void;
  onZoomOut: () => void;
}

/** 第三幕能力以结构化接口探测，兼容尚未升级的 Player/GameScene。 */
interface Chapter3Player {
  powerDash?: (direction: { x: number; y: number }, duration: number, speed: number) => void;
  setTreeGrowth?: (growth: number) => void;
  setRooted?: (rooted: boolean) => void;
  isInvulnerable?: boolean;
}

interface Chapter3Scene {
  goldBurst?: (position?: Vector3) => void;
  burstAt?: (position: Vector3, color: number, count: number, speed: number, life: number) => void;
  zoomOutPulse?: () => void;
  setTheme?: (theme: string) => void;
}

interface Nutrient {
  root: Group;
  home: Vector3;
  phase: number;
  collected: boolean;
  attracting: boolean;
}

interface TrailMark {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  life: number;
  duration: number;
  width: number;
  length: number;
}

interface SandParticle {
  x: number;
  y: number;
  z: number;
  speed: number;
  drift: number;
  active: boolean;
}

interface WallBrick {
  mesh: Mesh<BoxGeometry, MeshBasicMaterial>;
  home: Vector3;
  velocity: Vector3;
  spin: Vector3;
  falling: boolean;
  layer: number;
}

interface Wave {
  mesh: Mesh<RingGeometry, MeshBasicMaterial>;
  age: number;
  duration: number;
  maxScale: number;
}

const UP = new Vector3(0, 1, 0);

/** 第三幕：以技术养分生长，扎根冲垮否定之墙。 */
export class Chapter3System {
  private readonly chapterPlayer: Chapter3Player;
  private readonly chapterScene: Chapter3Scene;
  private readonly chapterRoot = new Group();
  private readonly nutrientLayer = new Group();
  private readonly trailLayer = new Group();
  private readonly rootLayer = new Group();
  private readonly wallLayer = new Group();
  private readonly nutrients: Nutrient[] = [];
  private readonly trails: TrailMark[] = [];
  private readonly waves: Wave[] = [];
  private readonly sand: SandParticle[] = [];
  private readonly sandPositions = new Float32Array(SAND_COUNT * 3);
  private readonly sandColors = new Float32Array(SAND_COUNT * 3);
  private readonly sandGeometry = new BufferGeometry();
  private readonly sandMaterial: PointsMaterial;
  private readonly sandPoints: Points;
  private readonly bricks: WallBrick[] = [];
  private readonly brickGeometry = new BoxGeometry(3.02, 1.48, 1.15);
  private readonly nutrientGeometry = new OctahedronGeometry(0.34, 0);
  private readonly nutrientMaterial = new MeshBasicMaterial({ color: VISUAL_COLORS.goldCore });
  private readonly nutrientRingGeometry = new TorusGeometry(0.55, 0.035, 5, 20);
  private readonly nutrientRingMaterial = new MeshBasicMaterial({
    color: VISUAL_COLORS.gold,
    transparent: true,
    opacity: 0.72,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly trailGeometry = new PlaneGeometry(1, 1);
  private readonly rootGeometry = new CylinderGeometry(0.045, 0.12, 1, 5);
  private readonly rootMaterial = new MeshBasicMaterial({
    color: VISUAL_COLORS.teal,
    transparent: true,
    opacity: 0.8,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly rootMeshes: Mesh<CylinderGeometry, MeshBasicMaterial>[] = [];
  private readonly rootRing: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly wallMaterials: MeshBasicMaterial[];
  private readonly crackGeometry = new BufferGeometry();
  private readonly crackMaterial = new LineBasicMaterial({
    color: 0xffd77a,
    transparent: true,
    opacity: 0.95,
    blending: AdditiveBlending,
  });
  private readonly cracks: LineSegments;
  private readonly tempColor = new Color();
  private readonly offset = new Vector3();
  private readonly rootDirection = new Vector3();
  private readonly previousPosition = new Vector3();
  private collected = 0;
  private charge = 0;
  private charging = false;
  private primaryWasHeld = false;
  private rechargeBlocked = false;
  private dashRemaining = 0;
  private dashCooldownRemaining = 0;
  private dashActive = false;
  private dashWasCharged = false;
  private rootedRemaining = 0;
  private rootCooldown = 0;
  private slowRemaining = 0;
  private damageCooldown = 0;
  private elapsed = 0;
  private trailCursor = 0;
  private trailDistance = 0;
  private sandSpawnAccumulator = 0;
  private statsTimer = 0;
  private wallCracked = false;
  private wallBroken = false;
  private wallHits = 0;
  private readonly trailTexture = this.createTrailTexture();
  private hitStopRemaining = 0;
  private completionTimer = -1;
  private completed = false;
  private defeatNotified = false;
  private disposed = false;

  constructor(
    private readonly scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter3Callbacks,
  ) {
    this.chapterPlayer = this.scene.player as Player & Chapter3Player;
    this.chapterScene = this.scene as GameScene & Chapter3Scene;
    this.scene.world.add(this.chapterRoot);
    this.chapterRoot.add(this.nutrientLayer, this.trailLayer, this.rootLayer, this.wallLayer);
    this.rootLayer.visible = false;
    this.wallMaterials = [
      new MeshBasicMaterial({ color: 0xb56d1f, toneMapped: false }),
      new MeshBasicMaterial({ color: 0xe7a43c, toneMapped: false }),
      new MeshBasicMaterial({ color: 0xffd576, toneMapped: false }),
    ];
    this.createNutrients();
    this.createTrailPool();
    this.createRoots();
    this.createWall();
    this.rootRing = new Mesh(
      new RingGeometry(0.92, 1.04, 48),
      new MeshBasicMaterial({
        color: VISUAL_COLORS.teal,
        transparent: true,
        opacity: 0.8,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.rootRing.rotation.x = -Math.PI / 2;
    this.rootRing.position.y = 0.09;
    this.rootLayer.add(this.rootRing);
    this.cracks = new LineSegments(this.crackGeometry, this.crackMaterial);
    this.cracks.visible = false;
    this.wallLayer.add(this.cracks);

    this.sandGeometry.setAttribute("position", new BufferAttribute(this.sandPositions, 3));
    this.sandGeometry.setAttribute("color", new BufferAttribute(this.sandColors, 3));
    this.sandMaterial = new PointsMaterial({
      size: 0.16,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      blending: AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sandPoints = new Points(this.sandGeometry, this.sandMaterial);
    this.sandPoints.frustumCulled = false;
    this.chapterRoot.add(this.sandPoints);
    for (let index = 0; index < SAND_COUNT; index += 1) {
      this.sand.push({ x: 0, y: -999, z: 0, speed: 0, drift: 0, active: false });
      this.sandPositions[index * 3 + 1] = -999;
    }
    this.reset();
  }

  get fragmentCount(): number {
    return this.collected;
  }

  get dashCooldown(): number {
    return this.dashCooldownRemaining;
  }

  get isComplete(): boolean {
    return this.completionTimer >= 0;
  }

  update(deltaTime: number): void {
    if (this.disposed) return;
    const dt = Math.min(Math.max(deltaTime, 0), 0.05);
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - dt);
      this.updateSandGeometry();
      this.publishStats();
      return;
    }

    this.elapsed += dt;
    this.dashCooldownRemaining = Math.max(0, this.dashCooldownRemaining - dt);
    this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    this.slowRemaining = Math.max(0, this.slowRemaining - dt);
    this.rootCooldown = Math.max(0, this.rootCooldown - dt);
    this.rootedRemaining = Math.max(0, this.rootedRemaining - dt);
    this.updateRootState();
    this.callbacks.onDashCooldown(this.dashCooldownRemaining, DASH_COOLDOWN);

    if (this.completionTimer >= 0) {
      this.completionTimer += dt;
      this.updateCompletion(dt);
      this.publishStats();
      return;
    }

    const primaryHeld = this.input.isActionPrimaryPressed();
    if (!primaryHeld) this.rechargeBlocked = false;
    if (primaryHeld && !this.rechargeBlocked && !this.dashActive && this.dashCooldownRemaining <= 0) {
      if (!this.charging) this.charging = true;
      this.charge = Math.min(CHARGE_DURATION, this.charge + dt);
      if (this.charge >= CHARGE_DURATION) this.releaseDash();
    } else if (this.primaryWasHeld && this.charging) {
      this.releaseDash();
    }
    this.primaryWasHeld = primaryHeld;

    this.previousPosition.copy(this.scene.player.position);
    if (this.dashActive) {
      this.updateDash(dt);
    } else {
      const speed = 4.1 * (this.slowRemaining > 0 ? 0.48 : 1) * (this.charging ? 0.58 : 1)
        * (this.rootedRemaining > 0 ? 0.35 : 1);
      this.scene.player.move(this.input.getMoveVector(), dt, speed);
      this.scene.player.position.x = Math.min(18, Math.max(-18, this.scene.player.position.x));
      if (!this.wallBroken) {
        this.scene.player.position.z = Math.max(WALL_HIT_Z, this.scene.player.position.z);
      }
    }
    this.updateTrails(dt);
    this.updateNutrients(dt);
    this.updateSand(dt);
    this.updateWaves(dt);
    this.updateWall(dt);
    this.updateRootVisuals(dt);
    this.syncPlayerGrowth();
    this.scene.setRevealRadius(this.slowRemaining > 0 ? 5 : 6.8 + this.collected * 0.08);
    const state = this.growth.value;
    this.callbacks.onEnergy(state.energy, state.maxEnergy);
    this.callbacks.onHealth(state.hp, state.maxHp);
    this.statsTimer += dt;
    if (this.statsTimer >= 0.1) {
      this.statsTimer = 0;
      this.publishStats();
    }
  }

  primaryAction(): void {
    if (this.disposed || this.completionTimer >= 0 || this.dashActive || this.dashCooldownRemaining > 0) return;
    if (this.charging) {
      this.releaseDash();
      return;
    }
    this.charging = true;
    this.charge = 0;
    this.callbacks.onMessage("长按 A 蓄力，松开或再次按下 A：扎根，向现实高墙突进。");
  }

  secondaryAction(): void {
    if (this.disposed || this.completionTimer >= 0 || this.dashActive || this.rootedRemaining > 0 || this.rootCooldown > 0) return;
    this.rootedRemaining = ROOT_DURATION;
    this.rootCooldown = ROOT_COOLDOWN;
    this.rootLayer.visible = true;
    this.chapterPlayer.setRooted?.(true);
    this.sound.playPulse();
    this.callbacks.onPulse();
    this.callbacks.onMessage("根系穿透荒野：3 秒内免疫否定风沙，养分磁吸范围加倍。");
    this.spawnWave(VISUAL_COLORS.teal, 0.7, 7, 0.14);
    this.publishStats();
  }

  cancelCharge(): void {
    this.charging = false;
    this.charge = 0;
    this.primaryWasHeld = false;
    this.rechargeBlocked = true;
  }

  reset(): void {
    if (this.disposed) return;
    this.collected = 0;
    this.charge = 0;
    this.charging = false;
    this.primaryWasHeld = false;
    this.rechargeBlocked = false;
    this.dashRemaining = 0;
    this.dashCooldownRemaining = 0;
    this.dashActive = false;
    this.dashWasCharged = false;
    this.rootedRemaining = 0;
    this.rootCooldown = 0;
    this.slowRemaining = 0;
    this.damageCooldown = 0;
    this.elapsed = 0;
    this.trailCursor = 0;
    this.trailDistance = 0;
    this.sandSpawnAccumulator = 0;
    this.statsTimer = 0;
    this.wallCracked = false;
    this.wallBroken = false;
    this.wallHits = 0;
    this.hitStopRemaining = 0;
    this.completionTimer = -1;
    this.completed = false;
    this.defeatNotified = false;
    this.growth.setChapter(3, START_SIZE);
    this.growth.resetChapterResources();
    this.scene.player.reset(START_SIZE);
    this.scene.player.setMovementBounds(-39, 19);
    this.scene.player.position.set(0, 0, 3);
    this.scene.player.setTargetScale(START_SIZE);
    this.chapterPlayer.setTreeGrowth?.(0);
    this.chapterPlayer.setRooted?.(false);
    this.chapterScene.setTheme?.("desert");
    this.scene.setRevealRadius(6.8);
    this.rootLayer.visible = false;
    for (const nutrient of this.nutrients) {
      nutrient.collected = false;
      nutrient.attracting = false;
      nutrient.root.visible = true;
      nutrient.root.position.copy(nutrient.home);
      nutrient.root.scale.setScalar(1);
    }
    for (const trail of this.trails) {
      trail.life = 0;
      trail.mesh.visible = false;
    }
    for (const wave of this.waves) {
      wave.mesh.removeFromParent();
      wave.mesh.geometry.dispose();
      wave.mesh.material.dispose();
    }
    this.waves.length = 0;
    for (const brick of this.bricks) {
      brick.falling = false;
      brick.mesh.visible = true;
      brick.mesh.position.copy(brick.home);
      brick.mesh.rotation.set(0, 0, 0);
      brick.velocity.set(0, 0, 0);
      brick.spin.set(0, 0, 0);
    }
    for (const material of this.wallMaterials) material.opacity = 1;
    this.cracks.visible = false;
    for (const particle of this.sand) {
      particle.active = false;
      particle.y = -999;
    }
    this.updateSandGeometry();
    this.callbacks.onProgress(0, CHAPTER3_NUTRIENT_TARGET);
    this.callbacks.onEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.callbacks.onHealth(this.growth.value.hp, this.growth.value.maxHp);
    this.callbacks.onDashCooldown(0, DASH_COOLDOWN);
    this.publishStats();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.chapterRoot.removeFromParent();
    for (const nutrient of this.nutrients) nutrient.root.clear();
    for (const trail of this.trails) {
      trail.mesh.removeFromParent();
      trail.mesh.material.dispose();
    }
    for (const wave of this.waves) {
      wave.mesh.removeFromParent();
      wave.mesh.geometry.dispose();
      wave.mesh.material.dispose();
    }
    for (const brick of this.bricks) brick.mesh.removeFromParent();
    for (const root of this.rootMeshes) root.removeFromParent();
    this.trailGeometry.dispose();
    this.trailTexture.dispose();
    this.nutrientGeometry.dispose();
    this.nutrientMaterial.dispose();
    this.nutrientRingGeometry.dispose();
    this.nutrientRingMaterial.dispose();
    this.rootGeometry.dispose();
    this.rootMaterial.dispose();
    this.rootRing.geometry.dispose();
    this.rootRing.material.dispose();
    this.brickGeometry.dispose();
    for (const material of this.wallMaterials) material.dispose();
    this.crackGeometry.dispose();
    this.crackMaterial.dispose();
    this.sandGeometry.dispose();
    this.sandMaterial.dispose();
    this.chapterRoot.clear();
    this.chapterPlayer.setRooted?.(false);
  }

  private createNutrients(): void {
    for (const [index, position] of NUTRIENT_POSITIONS.entries()) {
      const root = new Group();
      const core = new Mesh(this.nutrientGeometry, this.nutrientMaterial);
      const ring = new Mesh(this.nutrientRingGeometry, this.nutrientRingMaterial);
      ring.rotation.x = Math.PI / 2;
      root.add(core, ring);
      const home = new Vector3(position[0], 0.85, position[1]);
      root.position.copy(home);
      this.nutrientLayer.add(root);
      this.nutrients.push({ root, home, phase: index * 0.83, collected: false, attracting: false });
    }
  }

  private createTrailPool(): void {
    for (let index = 0; index < TRAIL_COUNT; index += 1) {
      const mesh = new Mesh(
        this.trailGeometry,
        new MeshBasicMaterial({
          color: index % 3 === 0 ? 0x8ff5b5 : 0x35c98a,
          map: this.trailTexture,
          transparent: true,
          opacity: 0,
          side: DoubleSide,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.trailLayer.add(mesh);
      this.trails.push({ mesh, life: 0, duration: TRAIL_DURATION, width: 0.5, length: 0.5 });
    }
  }

  private createTrailTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot draw pixel seedlings.");
    ctx.fillStyle = "#277e4c"; ctx.fillRect(7, 7, 2, 8);
    ctx.fillStyle = "#6ff6a0";
    ctx.fillRect(2, 4, 6, 4); ctx.fillRect(8, 2, 6, 4); ctx.fillRect(5, 10, 6, 3);
    ctx.fillStyle = "#d4ffb8"; ctx.fillRect(3, 4, 3, 1); ctx.fillRect(9, 2, 3, 1);
    const texture = new CanvasTexture(canvas);
    texture.magFilter = texture.minFilter = NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  private createRoots(): void {
    for (let index = 0; index < 10; index += 1) {
      const root = new Mesh(this.rootGeometry, this.rootMaterial);
      root.visible = false;
      this.rootLayer.add(root);
      this.rootMeshes.push(root);
    }
  }

  private createWall(): void {
    for (let layer = 0; layer < 3; layer += 1) {
      for (let row = 0; row < 5; row += 1) {
        for (let column = 0; column < 9; column += 1) {
          const material = this.wallMaterials[layer];
          if (!material) continue;
          const mesh = new Mesh(this.brickGeometry, material);
          const home = new Vector3((column - 4) * 3.08 + (layer === 1 ? 0.35 : 0), 0.78 + row * 1.53, WALL_Z - layer * 1.2);
          mesh.position.copy(home);
          this.wallLayer.add(mesh);
          this.bricks.push({ mesh, home, velocity: new Vector3(), spin: new Vector3(), falling: false, layer });
        }
      }
    }
    const points: number[] = [];
    let seed = 371;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    let x = 1.8;
    let y = 7.7;
    points.push(x, y, WALL_Z + 0.61);
    for (let index = 0; index < 13; index += 1) {
      x += (random() - 0.5) * 3.4;
      y -= 0.5 + random() * 0.35;
      points.push(x, y, WALL_Z + 0.61);
      if (index === 3 || index === 7) {
        points.push(x, y, WALL_Z + 0.61, x + (random() - 0.5) * 4, y - 0.4, WALL_Z + 0.61);
      }
    }
    this.crackGeometry.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  }

  private updateNutrients(dt: number): void {
    const rooted = this.rootedRemaining > 0;
    const magnetRadius = MAGNET_RADIUS * (rooted ? 2 : 1) + this.collected * 0.035;
    for (const nutrient of this.nutrients) {
      if (nutrient.collected) continue;
      nutrient.root.position.y = nutrient.home.y + Math.sin(this.elapsed * 2.4 + nutrient.phase) * 0.16;
      nutrient.root.rotation.y += dt * 1.4;
      const distance = nutrient.root.position.distanceTo(this.scene.player.position);
      if (!nutrient.attracting && distance <= magnetRadius) nutrient.attracting = true;
      if (!nutrient.attracting) continue;
      this.offset.copy(this.scene.player.position).sub(nutrient.root.position);
      this.offset.y = 0;
      const groundDistance = this.offset.length();
      const speed = 5 + Math.max(0, ATTRACTION_RADIUS - groundDistance) * 2.2;
      if (groundDistance > 0.001) nutrient.root.position.addScaledVector(this.offset.normalize(), speed * dt);
      if (groundDistance < 0.65 * this.currentSize()) this.collectNutrient(nutrient);
    }
  }

  private collectNutrient(nutrient: Nutrient): void {
    if (nutrient.collected) return;
    nutrient.collected = true;
    nutrient.root.visible = false;
    this.collected += 1;
    this.growth.addNutrient();
    this.growth.restoreEnergy(5);
    this.scene.player.flash();
    this.goldBurstAt(nutrient.root.position);
    this.sound.playFragment(this.collected - 1);
    this.spawnWave(VISUAL_COLORS.gold, 0.38, 2.5, 0.12);
    this.callbacks.onProgress(this.collected, CHAPTER3_NUTRIENT_TARGET);
    this.syncPlayerGrowth();
    if (this.collected === CHAPTER3_CRACK_THRESHOLD && !this.wallCracked) this.crackWall();
    if (this.collected === CHAPTER3_NUTRIENT_TARGET) {
      this.callbacks.onMessage("养分已足够。让根系记住方向，冲破那堵墙。");
    } else if (this.collected === 4) {
      this.callbacks.onMessage("B · 扎下发光根系：免疫风沙，磁吸范围加倍。");
    }
    this.publishStats();
  }

  private crackWall(): void {
    this.wallCracked = true;
    this.cracks.visible = true;
    this.scene.shake(0.13);
    this.scene.redBurst(new Vector3(1.8, 3.5, WALL_Z));
    this.callbacks.onMessage("现实高墙出现裂纹！长按 A 蓄满 1.4 秒，扎根突进。");
    this.publishStats();
  }

  private updateDash(dt: number): void {
    this.dashRemaining = Math.max(0, this.dashRemaining - dt);
    this.scene.player.move({ x: 0, y: 0 }, dt, this.dashWasCharged ? DASH_SPEED : DASH_SPEED * 0.62);
    this.scene.player.position.z = Math.max(-39, this.scene.player.position.z);
    if (!this.wallBroken && this.scene.player.position.z <= WALL_HIT_Z) {
      this.scene.player.position.z = WALL_HIT_Z;
      this.scene.player.stop();
      this.dashActive = false;
      this.dashRemaining = 0;
      this.dashCooldownRemaining = DASH_COOLDOWN;
      if (this.collected >= CHAPTER3_NUTRIENT_TARGET && this.dashWasCharged) {
        this.breakWall();
      } else {
        this.sound.playDamage();
        this.scene.shake(0.1);
        this.callbacks.onMessage(this.dashWasCharged ? "墙还很坚固。先吸收全部 20 份技术养分。" : "突进力量不足。长按 A 蓄满力，再撞一次。");
        this.callbacks.onHitStop(HIT_STOP_DURATION);
        this.hitStopRemaining = HIT_STOP_DURATION;
      }
      this.publishStats();
      return;
    }
    if (this.dashRemaining <= 0) {
      this.dashActive = false;
      this.dashCooldownRemaining = DASH_COOLDOWN;
    }
  }

  private releaseDash(): void {
    if (!this.charging || this.completionTimer >= 0) return;
    const charged = this.charge >= CHARGE_DURATION;
    this.rootedRemaining = 0;
    this.updateRootState();
    this.charging = false;
    this.charge = 0;
    this.rechargeBlocked = true;
    this.dashActive = true;
    this.dashWasCharged = charged;
    this.dashRemaining = DASH_DURATION;
    this.dashCooldownRemaining = DASH_COOLDOWN;
    this.sound.playDash();
    this.callbacks.onDash();
    this.scene.shake(charged ? 0.13 : 0.06);
    this.spawnWave(charged ? VISUAL_COLORS.goldCore : VISUAL_COLORS.teal, 0.45, 4, 0.18);
    const powered = this.chapterPlayer.powerDash;
    if (powered) {
      powered.call(this.chapterPlayer, { x: 0, y: -1 }, DASH_DURATION, charged ? DASH_SPEED : DASH_SPEED * 0.62);
    } else {
      this.scene.player.dash({ x: 0, y: -1 });
    }
    if (charged) this.callbacks.onMessage("扎根突进！");
  }

  private breakWall(): void {
    if (this.wallBroken) return;
    this.wallHits += 1;
    this.scene.player.stop();
    for (const [index, brick] of this.bricks.entries()) {
      if (brick.layer !== this.wallHits - 1) continue;
      brick.falling = true;
      brick.velocity.set((brick.home.x - this.scene.player.position.x) * 0.4, 3 + index % 4, -3 - index % 3);
      brick.spin.set(1.4, index % 3 - 1, 0.8);
    }
    if (this.wallHits < 3) {
      this.cracks.visible = true;
      this.cracks.position.z = -(this.wallHits * 1.2);
      this.scene.shake(0.4);
      this.callbacks.onHitStop(HIT_STOP_DURATION);
      this.sound.playHit();
      this.burstAt(new Vector3(this.scene.player.position.x, 3, WALL_Z), VISUAL_COLORS.gold, 45, 7, 1.2);
      this.callbacks.onMessage(`高墙第 ${this.wallHits}/3 层碎裂！再次长按 A 蓄满冲撞。`);
      this.publishStats();
      return;
    }
    this.wallBroken = true;
    this.dashActive = false;
    this.rootedRemaining = 0;
    this.updateRootState();
    this.sound.playBreakthrough();
    this.callbacks.onHitStop(HIT_STOP_DURATION);
    this.callbacks.onZoomOut();
    this.hitStopRemaining = HIT_STOP_DURATION;
    this.completionTimer = 0;
    this.scene.clearFog();
    this.scene.shake(0.22);
    this.chapterScene.zoomOutPulse?.();
    const impact = new Vector3(this.scene.player.position.x, 2.2, WALL_Z);
    this.burstAt(impact, VISUAL_COLORS.goldCore, 110, 8, 1.5);
    this.burstAt(impact, VISUAL_COLORS.teal, 60, 5, 1.8);
    this.cracks.visible = false;
    for (const [index, brick] of this.bricks.entries()) {
      brick.falling = true;
      const direction = brick.home.x - this.scene.player.position.x;
      brick.velocity.set(direction * 0.55 + (index % 5 - 2) * 0.45, 2 + (index % 7) * 0.5, -3.5 - (index % 4));
      brick.spin.set((index % 3 - 1) * 1.8, (index % 5 - 2) * 0.8, (index % 4 - 1.5) * 1.3);
    }
    this.callbacks.onMessage("墙倒了。你不是越过现实，而是终于长成了自己的形状。");
    this.publishStats();
  }

  private updateCompletion(dt: number): void {
    this.updateWall(dt);
    this.updateWaves(dt);
    this.updateSand(dt);
    this.updateTrails(dt);
    for (const nutrient of this.nutrients) {
      if (!nutrient.collected) nutrient.root.rotation.y += dt;
    }
    if (this.completionTimer >= COMPLETION_DURATION && !this.completed) {
      this.completed = true;
      this.callbacks.onComplete();
    }
  }

  private updateWall(dt: number): void {
    if (this.wallHits === 0) return;
    const opacity = Math.max(0, 1 - Math.max(0, this.completionTimer - 0.35) / 1.1);
    for (const material of this.wallBroken ? this.wallMaterials : []) {
      material.transparent = true;
      material.opacity = opacity;
    }
    for (const brick of this.bricks) {
      if (!brick.falling) continue;
      brick.velocity.y -= 9 * dt;
      brick.mesh.position.addScaledVector(brick.velocity, dt);
      brick.mesh.rotation.x += brick.spin.x * dt;
      brick.mesh.rotation.y += brick.spin.y * dt;
      brick.mesh.rotation.z += brick.spin.z * dt;
      if (brick.mesh.position.y < -6) brick.mesh.visible = false;
    }
  }

  private updateSand(dt: number): void {
    if (this.wallBroken) return;
    this.sandSpawnAccumulator += dt * (12 + this.collected * 0.8);
    while (this.sandSpawnAccumulator >= 1) {
      this.sandSpawnAccumulator -= 1;
      const particle = this.sand.find((item) => !item.active);
      if (!particle) break;
      particle.active = true;
      particle.x = (Math.random() - 0.5) * 29;
      particle.y = 7.5 + Math.random() * 3;
      particle.z = WALL_Z + 1.5 + Math.random() * 12;
      particle.speed = 1.05 + Math.random() * 0.75;
      particle.drift = (Math.random() - 0.35) * 0.9;
    }
    const immune = this.rootedRemaining > 0 || this.chapterPlayer.isInvulnerable === true;
    const radius = 0.75 * this.currentSize();
    for (const particle of this.sand) {
      if (!particle.active) continue;
      particle.y -= particle.speed * dt;
      particle.z += particle.drift * dt;
      const dx = particle.x - this.scene.player.position.x;
      const dz = particle.z - this.scene.player.position.z;
      if (!immune && particle.y < 1.2 * this.currentSize() && particle.y > 0 && dx * dx + dz * dz < radius * radius) {
        particle.active = false;
        this.applyDamage();
      }
      if (particle.y <= 0) particle.active = false;
    }
    this.updateSandGeometry();
  }

  private updateSandGeometry(): void {
    for (const [index, particle] of this.sand.entries()) {
      const offset = index * 3;
      this.sandPositions[offset] = particle.x;
      this.sandPositions[offset + 1] = particle.active ? particle.y : -999;
      this.sandPositions[offset + 2] = particle.z;
      this.tempColor.setHex(index % 4 === 0 ? VISUAL_COLORS.goldDeep : VISUAL_COLORS.red);
      this.sandColors[offset] = this.tempColor.r;
      this.sandColors[offset + 1] = this.tempColor.g;
      this.sandColors[offset + 2] = this.tempColor.b;
    }
    this.sandGeometry.attributes.position!.needsUpdate = true;
    this.sandGeometry.attributes.color!.needsUpdate = true;
  }

  private applyDamage(): void {
    if (this.damageCooldown > 0 || this.completionTimer >= 0 || this.defeatNotified) return;
    this.damageCooldown = 0.9;
    this.slowRemaining = 1.6;
    this.growth.damage(4);
    this.scene.player.hit();
    this.scene.redBurst();
    this.scene.shake(0.08);
    this.sound.playDamage();
    this.callbacks.onDamage();
    this.callbacks.onMessage("否定风沙拖慢了生长。按 B 扎下根系，或继续向墙突进。");
    if (this.growth.value.hp <= 0) {
      this.defeatNotified = true;
      this.charging = false;
      this.charge = 0;
      this.dashActive = false;
      this.callbacks.onDefeat();
    }
    this.publishStats();
  }

  private updateTrails(dt: number): void {
    this.offset.copy(this.scene.player.position).sub(this.previousPosition);
    this.offset.y = 0;
    const distance = this.offset.length();
    if (distance > 0.002) {
      this.trailDistance += distance;
      const spacing = 0.8;
      if (this.trailDistance >= spacing) {
        this.trailDistance %= spacing;
        this.spawnTrail();
      }
    }
    for (const trail of this.trails) {
      if (trail.life <= 0) continue;
      trail.life = Math.min(1, trail.life + dt);
      const progress = trail.life;
      trail.mesh.material.opacity = 0.4 + progress * 0.2;
      const growth = 0.7 + progress * 0.55;
      trail.mesh.scale.set(trail.width * growth, trail.length * growth, 1);
      trail.mesh.visible = trail.life > 0;
    }
  }

  private spawnTrail(): void {
    const trail = this.trails[this.trailCursor];
    if (!trail) return;
    this.trailCursor = (this.trailCursor + 1) % this.trails.length;
    trail.life = 0.001;
    trail.width = 0.9 + Math.random() * 0.4;
    trail.length = 1.1 + Math.random() * 0.4;
    trail.mesh.position.set(this.scene.player.position.x, 0.045, this.scene.player.position.z);
    trail.mesh.rotation.z = Math.random() * Math.PI;
    trail.mesh.scale.set(trail.width, trail.length, 1);
    trail.mesh.material.opacity = 0.56;
    trail.mesh.visible = true;
  }

  private updateRootState(): void {
    const rooted = this.rootedRemaining > 0;
    this.chapterPlayer.setRooted?.(rooted);
    this.rootLayer.visible = rooted;
    if (!rooted) return;
    this.rootLayer.position.set(this.scene.player.position.x, 0, this.scene.player.position.z);
    const pulse = 1 + Math.sin(this.elapsed * 6) * 0.08;
    this.rootRing.scale.setScalar((2.1 + (ROOT_DURATION - this.rootedRemaining) * 0.65) * pulse);
    this.rootRing.material.opacity = 0.35 + Math.sin(this.elapsed * 8) * 0.18;
  }

  private updateRootVisuals(dt: number): void {
    if (this.rootedRemaining <= 0) return;
    const reveal = Math.min(1, (ROOT_DURATION - this.rootedRemaining) * 2.5);
    for (const [index, root] of this.rootMeshes.entries()) {
      const angle = (index / this.rootMeshes.length) * Math.PI * 2 + 0.2;
      const length = (1.6 + (index % 4) * 0.55) * reveal;
      root.visible = length > 0.02;
      root.scale.set(1, length, 1);
      root.position.set(Math.cos(angle) * length * 0.42, 0.06, Math.sin(angle) * length * 0.42);
      this.rootDirection.set(Math.cos(angle), 0.12, Math.sin(angle)).normalize();
      root.quaternion.setFromUnitVectors(UP, this.rootDirection);
    }
    this.rootMaterial.opacity = 0.55 + Math.sin(this.elapsed * 7) * 0.2 + dt * 0;
  }

  private syncPlayerGrowth(): void {
    const size = this.currentSize();
    this.growth.setSize(size);
    this.scene.player.setTargetScale(size);
    this.chapterPlayer.setTreeGrowth?.(this.collected / CHAPTER3_NUTRIENT_TARGET);
  }

  private currentSize(): number {
    return START_SIZE + (END_SIZE - START_SIZE) * (this.collected / CHAPTER3_NUTRIENT_TARGET);
  }

  private spawnWave(color: number, duration: number, maxScale: number, width: number): void {
    const mesh = new Mesh(
      new RingGeometry(0.82, 0.82 + width, 48),
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.8,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(this.scene.player.position);
    mesh.position.y = 0.11;
    this.scene.world.add(mesh);
    this.waves.push({ mesh, age: 0, duration, maxScale });
  }

  private updateWaves(dt: number): void {
    for (let index = this.waves.length - 1; index >= 0; index -= 1) {
      const wave = this.waves[index];
      if (!wave) continue;
      wave.age += dt;
      const progress = wave.age / wave.duration;
      wave.mesh.scale.setScalar(1 + progress * wave.maxScale);
      wave.mesh.material.opacity = Math.max(0, (1 - progress) * 0.8);
      if (progress >= 1) {
        wave.mesh.removeFromParent();
        wave.mesh.geometry.dispose();
        wave.mesh.material.dispose();
        this.waves.splice(index, 1);
      }
    }
  }

  private goldBurstAt(position: Vector3): void {
    if (this.chapterScene.goldBurst) this.chapterScene.goldBurst(position);
    else this.scene.goldBurst();
  }

  private burstAt(position: Vector3, color: number, count: number, speed: number, life: number): void {
    if (this.chapterScene.burstAt) {
      this.chapterScene.burstAt(position, color, count, speed, life);
      return;
    }
    // 旧场景没有通用粒子接口时，以金/红两色现有爆发近似。
    for (let index = 0; index < Math.ceil(count / 18); index += 1) {
      this.offset.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2).add(position);
      if (color === VISUAL_COLORS.red) this.scene.redBurst(this.offset);
      else this.goldBurstAt(this.offset);
    }
    void speed;
    void life;
  }

  private publishStats(): void {
    const root = this.scene.canvas.closest<HTMLElement>("[data-gameRoot], [data-game-root]");
    if (!root) return;
    let nearest: Nutrient | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const nutrient of this.nutrients) {
      if (nutrient.collected) continue;
      const distance = nutrient.root.position.distanceToSquared(this.scene.player.position);
      if (distance < nearestDistance) {
        nearest = nutrient;
        nearestDistance = distance;
      }
    }
    root.dataset.chapter = "3";
    root.dataset.nutrients = String(this.collected);
    root.dataset.size = this.currentSize().toFixed(3);
    root.dataset.charge = (this.charge / CHARGE_DURATION).toFixed(3);
    root.dataset.wallCracked = String(this.wallCracked);
    root.dataset.wallBroken = String(this.wallBroken);
    root.dataset.wallHits = String(this.wallHits);
    root.dataset.seedlings = String(this.trails.filter(trail => trail.life > 0).length);
    root.dataset.dashActive = String(this.dashActive);
    root.dataset.dashCharged = String(this.dashWasCharged);
    root.dataset.rooted = String(this.rootedRemaining > 0);
    root.dataset.playerX = this.scene.player.position.x.toFixed(3);
    root.dataset.playerZ = this.scene.player.position.z.toFixed(3);
    root.dataset.dashCooldown = this.dashCooldownRemaining.toFixed(3);
    root.dataset.nearestPickupX = nearest?.root.position.x.toFixed(3) ?? "";
    root.dataset.nearestPickupZ = nearest?.root.position.z.toFixed(3) ?? "";
  }
}
