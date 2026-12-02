import {
  AdditiveBlending,
  BoxGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import type { InputManager, MoveVector } from "../core/InputManager";
import type { PlayerGrowth, Route } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { GameScene } from "../scene/GameScene";
import { FragmentVFX, type FragmentVisual } from "../visual/FragmentVFX";
import { VISUAL_COLORS } from "../visual/VisualConfig";

export const CHAPTER2_FRAGMENT_TARGET = 16;
export const CHAPTER2_TARGET_SIZE = 2.07;
export const CHAPTER2_DASH_COOLDOWN = 2;

const CHAPTER2_START_SIZE = 1.2;
const FRAGMENT_GROWTH = 0.06;
const PULSE_GROWTH = 0.18;
const DASH_INVULNERABILITY = 0.34;
const REPAIR_BALL_COUNT = 4;
const ARENA_LIMIT = 17;
const WAVE_DURATION = 0.68;
const WAVE_SPEED = 13;

const FRAGMENT_POSITIONS: readonly (readonly [number, number])[] = [
  [0, -4], [4, -3], [-4, -3], [7, 1], [-7, 1], [2, 6], [-3, 7],
  [10, -5], [-10, -5], [5, -10], [-5, -10], [12, 6], [-12, 6],
  [8, 11], [-8, 11], [14, -1], [-14, -1], [1, -14], [-2, 14], [12, -12],
];

const ENEMY_POSITIONS: ReadonlyArray<readonly [readonly [number, number], readonly ["dummy" | "disciple", number, number]]> = [
  [[5, -6], ["dummy", 1.05, 8]],
  [[-6, -5], ["disciple", 1.75, 10]],
  [[8, 4], ["dummy", 1.05, 8]],
  [[-8, 5], ["disciple", 1.75, 10]],
  [[2, -11], ["dummy", 1.05, 8]],
  [[-3, 11], ["disciple", 1.75, 10]],
  [[12, -8], ["dummy", 1.05, 8]],
  [[-12, -8], ["dummy", 1.05, 8]],
  [[11, 11], ["disciple", 1.75, 10]],
  [[-11, 11], ["dummy", 1.05, 8]],
];

export interface Chapter2Callbacks {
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
}

interface SceneExtensions {
  setTheme?: (theme: "dojo") => void;
  burstAt?: (position: Vector3, color: number, count: number, speed: number, life: number) => void;
  zoomOutPulse?: () => void;
}

interface PlayerExtensions {
  setGrayed?: (grayed: boolean) => void;
  sideDash?: (axis: MoveVector) => void;
  readonly isInvulnerable?: boolean;
}

type Chapter2Scene = GameScene & SceneExtensions;
type Chapter2Player = GameScene["player"] & PlayerExtensions;

interface FistFragment {
  visual: FragmentVisual;
  home: Vector3;
  state: "idle" | "attracting" | "collected";
  availableAt: number;
}

interface Enemy {
  kind: "dummy" | "disciple";
  root: Group;
  body: Group;
  home: Vector3;
  phase: number;
  speed: number;
  damage: number;
  stun: number;
  windup: number;
  attackCooldown: number;
  hitFlash: number;
  knockback: Vector3;
  dead: boolean;
}

interface RepairBall {
  root: Group;
  home: Vector3;
  collected: boolean;
}

interface Wave {
  root: Group;
  materials: MeshBasicMaterial[];
  direction: Vector3;
  previous: Vector3;
  age: number;
}

/** Chapter II: a compact pixel dojo built around growth, timing and route recovery. */
export class Chapter2System {
  private readonly scene: Chapter2Scene;
  private readonly player: Chapter2Player;
  private readonly fragments: FistFragment[] = [];
  private readonly enemies: Enemy[] = [];
  private readonly repairBalls: RepairBall[] = [];
  private readonly waves: Wave[] = [];
  private readonly fragmentVfx: FragmentVFX;
  private readonly dojo = new Group();
  private readonly unitBox = new BoxGeometry(1, 1, 1);
  private readonly shadowGeometry = new PlaneGeometry(1.35, 0.8);
  private readonly repairGeometry = new IcosahedronGeometry(0.38, 0);
  private readonly repairRingGeometry = new TorusGeometry(0.56, 0.025, 6, 24);
  private readonly waveOuterGeometry = new BoxGeometry(2.8, 0.24, 6.4);
  private readonly waveInnerGeometry = new BoxGeometry(1.25, 0.28, 6.8);
  private readonly materials = {
    wood: new MeshStandardMaterial({ color: 0x765037, roughness: 0.92 }),
    woodDark: new MeshStandardMaterial({ color: 0x352a27, roughness: 1 }),
    woodLight: new MeshStandardMaterial({ color: 0xa8784d, roughness: 0.88 }),
    straw: new MeshStandardMaterial({ color: 0xb59a62, roughness: 1 }),
    stone: new MeshStandardMaterial({ color: VISUAL_COLORS.stone, roughness: 1 }),
    cloth: new MeshStandardMaterial({ color: 0xd8d4bd, roughness: 0.95 }),
    clothDark: new MeshStandardMaterial({ color: 0x465267, roughness: 1 }),
    skin: new MeshStandardMaterial({ color: 0xd7a66f, roughness: 0.9 }),
    belt: new MeshStandardMaterial({ color: VISUAL_COLORS.red, roughness: 0.85 }),
    torii: new MeshStandardMaterial({ color: 0x9f3340, roughness: 0.9 }),
    glow: new MeshBasicMaterial({ color: VISUAL_COLORS.goldCore, toneMapped: false }),
    repair: new MeshStandardMaterial({
      color: VISUAL_COLORS.goldCore,
      emissive: VISUAL_COLORS.gold,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
    repairRing: new MeshBasicMaterial({
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
    shadow: new MeshBasicMaterial({
      color: VISUAL_COLORS.shadow,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
  };
  private readonly facing = new Vector3(0, 0, -1);
  private readonly offset = new Vector3();
  private readonly toPlayer = new Vector3();
  private readonly pickupDirection = new Vector3();
  private readonly waveDelta = new Vector3();
  private readonly closestPoint = new Vector3();
  private collected = 0;
  private punchesReleased = 0;
  private repairCollected = 0;
  private dashRemaining = 0;
  private invulnerableRemaining = 0;
  private damageCooldown = 0;
  private elapsed = 0;
  private statsTimer = 0;
  private completionTimer = -1;
  private finished = false;
  private defeated = false;
  private disposed = false;

  constructor(
    scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter2Callbacks,
  ) {
    this.scene = scene as Chapter2Scene;
    this.player = scene.player as Chapter2Player;
    this.growth.setChapter(2, CHAPTER2_START_SIZE);
    this.scene.setTheme?.("dojo");
    this.fragmentVfx = new FragmentVFX(scene.world);
    this.createDojo();
    this.createFragments();
    this.createEnemies();
    this.createRepairBalls();
    this.player.setTargetScale(this.growth.value.size);
    this.callbacks.onProgress(0, 100);
    this.publishHud();
    this.publishStats();
  }

  get fragmentCount(): number {
    return this.collected;
  }

  get dashCooldown(): number {
    return this.dashRemaining;
  }

  get isComplete(): boolean {
    return this.completionTimer >= 0;
  }

  chooseRoute(route: Exclude<Route, "none">): void {
    if (this.disposed) return;
    if (this.growth.value.route !== route) this.growth.chooseRoute(route);
    const state = this.growth.value;
    this.player.setTargetScale(state.size);
    if (route === "shortcut") {
      this.callbacks.onMessage("捷径让体型暴涨，但十五秒后将自废武功。届时去四角集齐四颗金色重修球。");
    } else {
      this.clearRepairBalls();
      this.callbacks.onMessage("A · 十级野球拳：四颗拳意蓄满，向前轰出金红气劲。B · 化劲：侧滑并短暂无敌。");
    }
    this.publishHud();
    this.publishStats();
    this.checkCompletion();
  }

  update(deltaTime: number): void {
    if (this.disposed || this.defeated) return;
    const step = Math.min(Math.max(deltaTime, 0), 0.05);
    this.elapsed += step;
    this.dashRemaining = Math.max(0, this.dashRemaining - step);
    this.invulnerableRemaining = Math.max(0, this.invulnerableRemaining - step);
    this.damageCooldown = Math.max(0, this.damageCooldown - step);
    this.callbacks.onDashCooldown(this.dashRemaining, CHAPTER2_DASH_COOLDOWN);

    if (this.completionTimer >= 0) {
      this.completionTimer += step;
      this.updateWaves(step);
      this.updateEntityVisuals();
      this.publishHud();
      if (this.completionTimer >= 2.4 && !this.finished) {
        this.finished = true;
        this.callbacks.onComplete();
      }
      return;
    }

    const axis = this.input.getMoveVector();
    if (Math.hypot(axis.x, axis.y) > 0.05) this.facing.set(axis.x, 0, axis.y).normalize();
    this.player.move(axis, step, this.growth.value.route === "shortcut" ? 6.2 : 5.2);
    this.updateRouteLock(step);
    this.updateFragments(step);
    this.updateRepairBalls(step);
    this.updateEnemies(step);
    this.updateWaves(step);
    this.updateEntityVisuals();
    this.scene.setRevealRadius(5.8 + Math.min(this.collected, CHAPTER2_FRAGMENT_TARGET) * 0.12);
    this.publishHud();
    this.statsTimer += step;
    if (this.statsTimer >= 0.1) {
      this.statsTimer = 0;
      this.publishStats();
    }
    this.checkCompletion();
  }

  primaryAction(): void {
    if (this.disposed || this.defeated || this.completionTimer >= 0) return;
    const state = this.growth.value;
    if (state.fistCharge < state.fistChargeTarget) {
      const missing = state.fistChargeTarget - state.fistCharge;
      this.callbacks.onMessage(`十级野球拳尚未蓄满，还需 ${missing} 颗拳意。`);
      return;
    }

    this.growth.consumeFistCharge();
    this.punchesReleased += 1;
    this.sound.playPulse();
    this.callbacks.onPulse();
    this.spawnWave();
    this.scene.shake(0.16);
    if (!state.routeLocked) {
      this.growth.growSize(PULSE_GROWTH, CHAPTER2_TARGET_SIZE);
      this.player.setTargetScale(this.growth.value.size);
    } else {
      this.callbacks.onMessage("气劲可以轰碎木桩，但散功封印仍在压制体型成长。");
    }
    this.publishHud();
    this.publishStats();
    this.checkCompletion();
  }

  secondaryAction(): void {
    if (this.disposed || this.defeated || this.completionTimer >= 0 || this.dashRemaining > 0) return;
    const axis = this.input.getMoveVector();
    this.dashRemaining = CHAPTER2_DASH_COOLDOWN;
    this.invulnerableRemaining = DASH_INVULNERABILITY;
    if (this.player.sideDash) {
      this.player.sideDash(axis);
    } else {
      const length = Math.hypot(axis.x, axis.y);
      const sideAxis = length > 0.05
        ? { x: -axis.y / length, y: axis.x / length }
        : { x: -this.facing.z, y: this.facing.x };
      this.player.dash(sideAxis);
    }
    this.sound.playDash();
    this.callbacks.onDash();
    this.callbacks.onDashCooldown(this.dashRemaining, CHAPTER2_DASH_COOLDOWN);
    this.scene.shake(0.07);
    this.publishStats();
  }

  reset(): void {
    if (this.disposed) return;
    this.clearWaves();
    this.collected = 0;
    this.punchesReleased = 0;
    this.repairCollected = 0;
    this.dashRemaining = 0;
    this.invulnerableRemaining = 0;
    this.damageCooldown = 0;
    this.elapsed = 0;
    this.statsTimer = 0;
    this.completionTimer = -1;
    this.finished = false;
    this.defeated = false;
    this.facing.set(0, 0, -1);
    for (const fragment of this.fragments) {
      fragment.state = "idle";
      fragment.visual.root.visible = fragment.availableAt === 0;
      fragment.visual.root.position.copy(fragment.home);
      fragment.visual.root.scale.setScalar(1);
    }
    for (const enemy of this.enemies) {
      enemy.root.visible = true;
      enemy.root.position.copy(enemy.home);
      enemy.root.rotation.set(0, 0, 0);
      enemy.body.rotation.set(0, 0, 0);
      enemy.body.position.set(0, 0, 0);
      enemy.stun = 0;
      enemy.windup = 0;
      enemy.attackCooldown = 0.5 + enemy.phase * 0.05;
      enemy.hitFlash = 0;
      enemy.knockback.set(0, 0, 0);
      enemy.dead = false;
    }
    this.clearRepairBalls();
    this.growth.setChapter(2, CHAPTER2_START_SIZE);
    if (this.growth.value.route === "none") this.growth.chooseRoute("self-taught");
    this.growth.resetChapterResources();
    this.player.setTargetScale(this.growth.value.size);
    this.player.setGrayed?.(false);
    this.scene.setRevealRadius(5.8);
    this.callbacks.onProgress(0, 100);
    this.publishHud();
    this.publishStats();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearWaves();
    for (const fragment of this.fragments) fragment.visual.dispose();
    for (const enemy of this.enemies) enemy.root.removeFromParent();
    for (const ball of this.repairBalls) ball.root.removeFromParent();
    this.fragmentVfx.dispose();
    this.dojo.removeFromParent();
    this.unitBox.dispose();
    this.shadowGeometry.dispose();
    this.repairGeometry.dispose();
    this.repairRingGeometry.dispose();
    this.waveOuterGeometry.dispose();
    this.waveInnerGeometry.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }

  private createDojo(): void {
    this.scene.world.add(this.dojo);
    for (const x of [-18.2, 18.2]) this.addBox(this.dojo, this.materials.woodDark, x, 0.35, 0, 0.65, 0.9, 37);
    for (const z of [-18.2, 18.2]) this.addBox(this.dojo, this.materials.woodDark, 0, 0.35, z, 37, 0.9, 0.65);
    this.addBox(this.dojo, this.materials.straw, 0, 1.25, -18, 36, 2.5, 0.35);
    for (const x of [-12, -6, 0, 6, 12]) this.addBox(this.dojo, this.materials.woodDark, x, 1.3, -17.78, 0.22, 2.7, 0.16);

    for (const x of [-7.4, 7.4]) {
      this.addBox(this.dojo, this.materials.torii, x, 3, -15.8, 0.65, 6, 0.65);
      this.addBox(this.dojo, this.materials.stone, x, 0.25, -15.8, 1.05, 0.5, 1.05);
    }
    this.addBox(this.dojo, this.materials.torii, 0, 5.65, -15.8, 17.2, 0.55, 0.8);
    this.addBox(this.dojo, this.materials.woodDark, 0, 6.2, -15.8, 19, 0.38, 1);
    this.addBox(this.dojo, this.materials.woodLight, 0, 4.85, -15.8, 14.5, 0.32, 0.55);
    this.addBox(this.dojo, this.materials.woodDark, 0, 5.15, -15.35, 2.1, 1.25, 0.18);

    for (const [x, z] of [[-14, -11], [14, -11], [-14, 11], [14, 11]] as const) {
      this.addBox(this.dojo, this.materials.stone, x, 0.2, z, 1.1, 0.4, 1.1);
      this.addBox(this.dojo, this.materials.woodDark, x, 1.45, z, 0.28, 2.5, 0.28);
      this.addBox(this.dojo, this.materials.glow, x, 2.85, z, 0.72, 0.72, 0.72);
      this.addBox(this.dojo, this.materials.woodDark, x, 3.35, z, 1.05, 0.22, 1.05);
    }
  }

  private createFragments(): void {
    for (const [index, position] of FRAGMENT_POSITIONS.entries()) {
      const home = new Vector3(position[0], 0, position[1]);
      const visual = this.fragmentVfx.create(home, index * 0.73);
      const availableAt = Math.floor(index / 4) * 13;
      visual.root.visible = availableAt === 0;
      this.fragments.push({ visual, home, state: "idle", availableAt });
    }
  }

  private createEnemies(): void {
    for (const [position, definition] of ENEMY_POSITIONS) {
      const [kind, speed, damage] = definition;
      const root = new Group();
      const body = new Group();
      root.add(body);
      this.addShadow(root);
      if (kind === "dummy") this.buildDummy(body);
      else this.buildDisciple(body);
      root.position.set(position[0], 0, position[1]);
      this.scene.world.add(root);
      this.enemies.push({
        kind,
        root,
        body,
        home: root.position.clone(),
        phase: this.enemies.length * 1.31,
        speed,
        damage,
        stun: 0,
        windup: 0,
        attackCooldown: 0.6 + this.enemies.length * 0.08,
        hitFlash: 0,
        knockback: new Vector3(),
        dead: false,
      });
    }
  }

  private createRepairBalls(): void {
    for (let index = 0; index < REPAIR_BALL_COUNT; index += 1) {
      const root = new Group();
      const core = new Mesh(this.repairGeometry, this.materials.repair);
      const ring = new Mesh(this.repairRingGeometry, this.materials.repairRing);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.42;
      core.position.y = 0.72;
      root.add(core, ring);
      root.visible = false;
      this.scene.world.add(root);
      this.repairBalls.push({ root, home: new Vector3(), collected: true });
    }
  }

  private buildDummy(body: Group): void {
    this.addBox(body, this.materials.woodDark, 0, 0.18, 0, 1.15, 0.36, 1.15);
    this.addBox(body, this.materials.woodLight, 0, 1.35, 0, 0.48, 2.3, 0.48);
    this.addBox(body, this.materials.wood, 0, 2.65, 0, 0.72, 0.65, 0.65);
    this.addBox(body, this.materials.woodLight, 0, 1.95, 0, 2.05, 0.28, 0.32);
    this.addBox(body, this.materials.belt, 0, 1.42, 0, 0.55, 0.16, 0.55);
    this.addBox(body, this.materials.woodDark, -0.18, 2.7, 0.34, 0.1, 0.1, 0.04);
    this.addBox(body, this.materials.woodDark, 0.18, 2.7, 0.34, 0.1, 0.1, 0.04);
  }

  private buildDisciple(body: Group): void {
    this.addBox(body, this.materials.clothDark, -0.23, 0.38, 0, 0.28, 0.76, 0.32);
    this.addBox(body, this.materials.clothDark, 0.23, 0.38, 0, 0.28, 0.76, 0.32);
    this.addBox(body, this.materials.cloth, 0, 1.12, 0, 0.86, 0.88, 0.46);
    this.addBox(body, this.materials.cloth, -0.56, 1.12, 0, 0.25, 0.78, 0.3);
    this.addBox(body, this.materials.cloth, 0.56, 1.12, 0, 0.25, 0.78, 0.3);
    this.addBox(body, this.materials.skin, -0.56, 0.68, 0, 0.24, 0.22, 0.28);
    this.addBox(body, this.materials.skin, 0.56, 0.68, 0, 0.24, 0.22, 0.28);
    this.addBox(body, this.materials.skin, 0, 1.85, 0, 0.62, 0.62, 0.54);
    this.addBox(body, this.materials.clothDark, 0, 2.15, -0.03, 0.66, 0.18, 0.58);
    this.addBox(body, this.materials.belt, 0, 1.98, 0, 0.68, 0.13, 0.58);
    this.addBox(body, this.materials.belt, 0, 0.83, 0, 0.9, 0.15, 0.5);
    this.addBox(body, this.materials.belt, 0.2, 0.62, 0.27, 0.16, 0.42, 0.06);
  }

  private addBox(parent: Group, material: MeshBasicMaterial | MeshStandardMaterial, x: number, y: number, z: number, sx: number, sy: number, sz: number): Mesh {
    const mesh = new Mesh(this.unitBox, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  }

  private addShadow(parent: Group): void {
    const shadow = new Mesh(this.shadowGeometry, this.materials.shadow);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.035;
    parent.add(shadow);
  }

  private updateFragments(deltaTime: number): void {
    const magnetRadius = 3.1 + this.growth.value.size * 0.25;
    for (const fragment of this.fragments) {
      if (fragment.state === "collected") continue;
      if (this.elapsed < fragment.availableAt || this.growth.value.routeLocked) continue;
      fragment.visual.root.visible = true;
      if (this.growth.value.fistCharge >= this.growth.value.fistChargeTarget) continue;
      const position = fragment.visual.root.position;
      const distance = position.distanceTo(this.player.position);
      if (fragment.state === "idle" && distance <= magnetRadius) fragment.state = "attracting";
      if (fragment.state !== "attracting") continue;
      this.pickupDirection.copy(this.player.position).sub(position);
      const speed = Math.min(16, 5.5 + Math.max(0, magnetRadius - distance) * 4);
      position.addScaledVector(this.pickupDirection.normalize(), speed * deltaTime);
      fragment.visual.root.scale.multiplyScalar(Math.max(0.01, 1 - deltaTime * 1.4));
      if (position.distanceToSquared(this.player.position) < 0.55 * 0.55) this.collectFragment(fragment);
    }
  }

  private collectFragment(fragment: FistFragment): void {
    if (fragment.state === "collected") return;
    fragment.state = "collected";
    fragment.visual.root.visible = false;
    this.collected += 1;
    const charged = this.growth.addFistCharge();
    if (!this.growth.value.routeLocked) {
      this.growth.growSize(FRAGMENT_GROWTH, CHAPTER2_TARGET_SIZE);
      this.player.setTargetScale(this.growth.value.size);
    }
    this.player.flash();
    this.burst(fragment.visual.root.position, VISUAL_COLORS.gold, 9);
    this.sound.playFragment(this.collected - 1);
    this.callbacks.onProgress(Math.round(((this.growth.value.size - CHAPTER2_START_SIZE) / (CHAPTER2_TARGET_SIZE - CHAPTER2_START_SIZE)) * 100), 100);
    if (this.collected === 1) this.callbacks.onMessage("拳意会磁吸而来。每四颗蓄满一次十级野球拳，木桩在气劲前不堪一击。");
    if (charged) {
      this.callbacks.onMessage("十级野球拳已蓄满！按 A 向最后移动方向轰出金红气劲，体型增加 0.18。");
      this.sound.playPulse();
    }
    this.publishHud();
    this.publishStats();
  }

  private updateRepairBalls(deltaTime: number): void {
    for (const ball of this.repairBalls) {
      if (ball.collected) continue;
      this.offset.copy(this.player.position).sub(ball.root.position);
      const distance = this.offset.length();
      if (distance < 6.5) {
        const speed = Math.min(15, 6 + Math.max(0, 6.5 - distance) * 3.5);
        ball.root.position.addScaledVector(this.offset.normalize(), speed * deltaTime);
      }
      if (ball.root.position.distanceToSquared(this.player.position) < 0.75 * 0.75) this.collectRepairBall(ball);
    }
  }

  private collectRepairBall(ball: RepairBall): void {
    if (ball.collected) return;
    ball.collected = true;
    ball.root.visible = false;
    this.repairCollected += 1;
    this.player.flash();
    this.burst(ball.root.position, VISUAL_COLORS.gold, 16);
    this.sound.playFragment(this.repairCollected - 1);
    if (this.repairCollected >= REPAIR_BALL_COUNT && this.growth.value.routeLocked) {
      this.growth.unlockRoute();
      this.growth.setSize(CHAPTER2_START_SIZE);
      this.player.setTargetScale(CHAPTER2_START_SIZE);
      this.callbacks.onMessage("四颗重修球归位，散功封印碎裂。重新蓄满四次十级野球拳，开辟自己的路。");
      this.sound.playBreakthrough();
      this.clearRepairBalls();
      this.player.setGrayed(false);
      this.checkCompletion();
    } else {
      this.callbacks.onMessage(`散功重修球 ${this.repairCollected}/${REPAIR_BALL_COUNT}`);
    }
    this.publishHud();
    this.publishStats();
  }

  private updateRouteLock(deltaTime: number): void {
    const wasLocked = this.growth.value.routeLocked;
    if (this.growth.value.route !== "shortcut" || wasLocked) return;
    this.growth.tickRouteLock(deltaTime);
    if (this.growth.value.routeLocked) {
      this.growth.setSize(CHAPTER2_START_SIZE);
      this.player.setTargetScale(CHAPTER2_START_SIZE);
      this.player.setGrayed(true);
      this.spawnRepairBalls();
      this.callbacks.onMessage("路线锁定，自废武功。去演武场四角收集四颗散功重修球。");
      this.sound.playDamage();
    }
  }

  private spawnRepairBalls(): void {
    this.clearRepairBalls();
    this.repairCollected = 0;
    for (const [index, ball] of this.repairBalls.entries()) {
      ball.home.set(index % 2 === 0 ? -14 : 14, 0, index < 2 ? -14 : 14);
      ball.root.position.copy(ball.home);
      ball.root.scale.setScalar(1);
      ball.collected = false;
      ball.root.visible = true;
    }
  }

  private clearRepairBalls(): void {
    for (const ball of this.repairBalls) {
      ball.collected = true;
      ball.root.visible = false;
    }
  }

  private updateEnemies(deltaTime: number): void {
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      enemy.stun = Math.max(0, enemy.stun - deltaTime);
      enemy.attackCooldown = Math.max(0, enemy.attackCooldown - deltaTime);
      enemy.hitFlash = Math.max(0, enemy.hitFlash - deltaTime);
      this.toPlayer.copy(this.player.position).sub(enemy.root.position);
      this.toPlayer.y = 0;
      const distance = this.toPlayer.length();
      const attackRange = (enemy.kind === "dummy" ? 1.3 : 1.45) + this.growth.value.size * 0.08;
      if (enemy.stun > 0) {
        enemy.root.position.addScaledVector(enemy.knockback, deltaTime);
        enemy.knockback.multiplyScalar(Math.exp(-deltaTime * 5));
      } else if (distance < 18) {
        if (distance > attackRange * 0.82) {
          enemy.root.position.addScaledVector(this.toPlayer.normalize(), enemy.speed * deltaTime);
        } else if (enemy.attackCooldown <= 0 && enemy.windup <= 0) {
          enemy.windup = enemy.kind === "dummy" ? 0.42 : 0.26;
          enemy.attackCooldown = enemy.kind === "dummy" ? 1.55 : 1.2;
        }
        if (enemy.windup > 0) {
          enemy.windup = Math.max(0, enemy.windup - deltaTime);
          if (enemy.windup <= 0 && distance <= attackRange + 0.32) this.applyDamage(enemy);
        }
      } else {
        enemy.root.position.lerp(enemy.home, 1 - Math.exp(-deltaTime * 0.7));
      }
      enemy.root.position.x = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, enemy.root.position.x));
      enemy.root.position.z = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, enemy.root.position.z));
    }
  }

  private applyDamage(enemy: Enemy): void {
    if (this.damageCooldown > 0 || this.isPlayerInvulnerable() || this.defeated || this.completionTimer >= 0) return;
    this.damageCooldown = 0.95;
    this.growth.damage(enemy.damage);
    this.player.hit();
    this.scene.redBurst();
    this.scene.shake(0.12);
    this.sound.playDamage();
    this.callbacks.onDamage();
    this.offset.copy(enemy.root.position).sub(this.player.position);
    if (this.offset.lengthSq() > 0.001) enemy.knockback.copy(this.offset.normalize()).multiplyScalar(3.5);
    enemy.hitFlash = 0.25;
    this.callbacks.onMessage("弟子近身得手。看准起手，用 B 化劲侧滑避开攻击。");
    this.publishHud();
    if (this.growth.value.hp <= 0) {
      this.defeated = true;
      this.player.setGrayed?.(true);
      this.callbacks.onDefeat();
    }
  }

  private isPlayerInvulnerable(): boolean {
    return this.invulnerableRemaining > 0 || this.player.isInvulnerable === true || this.player.isDashing;
  }

  private spawnWave(): void {
    const root = new Group();
    const outerMaterial = new MeshBasicMaterial({
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const innerMaterial = new MeshBasicMaterial({
      color: VISUAL_COLORS.goldCore,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const outer = new Mesh(this.waveOuterGeometry, outerMaterial);
    const inner = new Mesh(this.waveInnerGeometry, innerMaterial);
    outer.position.y = 0.72;
    inner.position.y = 0.76;
    root.add(outer, inner);
    root.position.copy(this.player.position).addScaledVector(this.facing, 3.4);
    root.rotation.y = Math.atan2(this.facing.x, this.facing.z);
    this.scene.world.add(root);
    this.waves.push({
      root,
      materials: [outerMaterial, innerMaterial],
      direction: this.facing.clone(),
      previous: root.position.clone(),
      age: 0,
    });
  }

  private updateWaves(deltaTime: number): void {
    for (let index = this.waves.length - 1; index >= 0; index -= 1) {
      const wave = this.waves[index];
      if (!wave) continue;
      wave.age += deltaTime;
      wave.previous.copy(wave.root.position);
      wave.root.position.addScaledVector(wave.direction, WAVE_SPEED * deltaTime);
      const progress = wave.age / WAVE_DURATION;
      wave.root.scale.set(1 + progress * 0.18, 1, 1 + progress * 0.08);
      wave.materials[0]!.opacity = Math.max(0, (1 - progress) * 0.78);
      wave.materials[1]!.opacity = Math.max(0, (1 - progress) * 0.9);
      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        const distance = this.distanceToWave(enemy.root.position, wave.previous, wave.root.position);
        if (distance > 1.65 + this.growth.value.size * 0.08) continue;
        if (enemy.kind === "dummy") {
          this.breakEnemy(enemy);
        } else {
          enemy.stun = 1.6;
          enemy.windup = 0;
          enemy.hitFlash = 0.3;
          this.offset.copy(enemy.root.position).sub(this.player.position);
          if (this.offset.lengthSq() > 0.001) enemy.knockback.copy(this.offset.normalize()).multiplyScalar(8);
          this.burst(enemy.root.position, VISUAL_COLORS.red, 12);
          this.sound.playHit();
        }
      }
      if (progress >= 1) {
        wave.root.removeFromParent();
        for (const material of wave.materials) material.dispose();
        this.waves.splice(index, 1);
      }
    }
  }

  private breakEnemy(enemy: Enemy): void {
    if (enemy.dead) return;
    enemy.dead = true;
    enemy.root.visible = false;
    this.offset.copy(enemy.root.position).sub(this.player.position);
    if (this.offset.lengthSq() > 0.001) enemy.knockback.copy(this.offset.normalize()).multiplyScalar(6);
    this.burst(enemy.root.position, VISUAL_COLORS.gold, 22);
    this.scene.redBurst(enemy.root.position);
    this.sound.playHit();
    this.scene.shake(0.1);
    this.publishStats();
  }

  private distanceToWave(position: Vector3, start: Vector3, end: Vector3): number {
    this.waveDelta.copy(end).sub(start);
    const lengthSquared = this.waveDelta.lengthSq();
    if (lengthSquared <= 0.0001) {
      this.closestPoint.copy(start);
    } else {
      const t = Math.min(1, Math.max(0, this.offset.copy(position).sub(start).dot(this.waveDelta) / lengthSquared));
      this.closestPoint.copy(start).addScaledVector(this.waveDelta, t);
    }
    const dx = position.x - this.closestPoint.x;
    const dz = position.z - this.closestPoint.z;
    return Math.hypot(dx, dz);
  }

  private updateEntityVisuals(): void {
    for (const fragment of this.fragments) fragment.visual.attracting = fragment.state === "attracting";
    this.fragmentVfx.update(this.elapsed);
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      this.toPlayer.copy(this.player.position).sub(enemy.root.position);
      enemy.root.rotation.y = Math.atan2(this.toPlayer.x, this.toPlayer.z);
      enemy.body.position.y = Math.abs(Math.sin(this.elapsed * 4 + enemy.phase)) * 0.045;
      enemy.body.rotation.z = enemy.hitFlash > 0 ? Math.sin(this.elapsed * 65) * 0.13 : 0;
      enemy.body.rotation.x = enemy.windup > 0 ? -0.24 : 0;
    }
    for (const [index, ball] of this.repairBalls.entries()) {
      if (ball.collected) continue;
      const pulse = 1 + Math.sin(this.elapsed * 4 + index * 1.7) * 0.12;
      ball.root.scale.setScalar(pulse);
      ball.root.rotation.y += 0.02;
    }
  }

  private checkCompletion(): void {
    if (this.completionTimer >= 0 || this.defeated || this.disposed) return;
    if (this.growth.value.routeLocked || this.punchesReleased < 4 || this.growth.value.size < CHAPTER2_TARGET_SIZE - 0.0001) return;
    this.completionTimer = 0;
    this.scene.clearFog();
    this.scene.zoomOutPulse?.();
    this.player.setGrayed?.(false);
    this.sound.playBreakthrough();
    this.callbacks.onMessage("四记十级野球拳，震碎门派干扰。答案就在你自己的拳里。");
    this.publishHud();
    this.publishStats();
  }

  private publishHud(): void {
    const state = this.growth.value;
    this.callbacks.onProgress(this.punchesReleased, 4);
    this.callbacks.onEnergy(state.energy, state.maxEnergy);
    this.callbacks.onHealth(state.hp, state.maxHp);
  }

  private publishStats(): void {
    const root = this.scene.canvas.closest<HTMLElement>("[data-game-root]");
    if (!root) return;
    let nearest: Vector3 | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const fragment of this.fragments) {
      if (fragment.state === "collected" || this.elapsed < fragment.availableAt || this.growth.value.routeLocked) continue;
      const distance = fragment.visual.root.position.distanceToSquared(this.player.position);
      if (distance < nearestDistance) {
        nearest = fragment.visual.root.position;
        nearestDistance = distance;
      }
    }
    for (const ball of this.repairBalls) {
      if (ball.collected) continue;
      const distance = ball.root.position.distanceToSquared(this.player.position);
      if (distance < nearestDistance) {
        nearest = ball.root.position;
        nearestDistance = distance;
      }
    }
    const state = this.growth.value;
    root.dataset.chapter = "2";
    root.dataset.nutrients = "0";
    root.dataset.charge = "0";
    root.dataset.wallCracked = "false";
    root.dataset.rooted = "false";
    root.dataset.route = state.route;
    root.dataset.routeLocked = String(state.routeLocked);
    root.dataset.fistCharge = String(state.fistCharge);
    root.dataset.punches = String(this.punchesReleased);
    root.dataset.repairCollected = String(this.repairCollected);
    root.dataset.size = state.size.toFixed(3);
    root.dataset.nearestPickupX = nearest?.x.toFixed(3) ?? "";
    root.dataset.nearestPickupZ = nearest?.z.toFixed(3) ?? "";
    root.dataset.woodenEnemies = String(this.enemies.filter((enemy) => enemy.kind === "dummy" && !enemy.dead).length);
    root.dataset.fragments = String(this.collected);
    root.dataset.playerX = this.player.position.x.toFixed(3);
    root.dataset.playerZ = this.player.position.z.toFixed(3);
    root.dataset.dashCooldown = this.dashRemaining.toFixed(3);
  }

  private burst(position: Vector3, color: number, count: number): void {
    if (this.scene.burstAt) {
      this.scene.burstAt(position, color, count, 5.5, 0.6);
    } else if (color === VISUAL_COLORS.red) {
      this.scene.redBurst(position);
    } else {
      this.scene.goldBurst();
    }
  }

  private clearWaves(): void {
    for (const wave of this.waves) {
      wave.root.removeFromParent();
      for (const material of wave.materials) material.dispose();
    }
    this.waves.length = 0;
  }
}
