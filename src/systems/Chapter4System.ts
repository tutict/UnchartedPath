import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  PlaneGeometry,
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

export const CHAPTER4_ALLY_TARGET = 4;
export const CHAPTER4_BOSS_MAX_HP = 150;
export const CHAPTER4_BOSS_MAX_SHIELD = 100;

const START_SIZE = 2.8;
const PLAYER_SPEED = 5.4;
const HIDDEN_SPEED_MULTIPLIER = 1.35;
const RESCUE_RADIUS = 2.5;
const CRIT_RADIUS = 5;
const CRIT_COOLDOWN = 1.8;
const SMOKE_DURATION = 4;
const SMOKE_COOLDOWN = 6;
const SMOKE_RADIUS = 3.4;
const SMOKE_COST = 20;
const STUN_DURATION = 4;
const CHARGE_DURATION = 3.5;
const WAVE_INTERVAL = 7;
const WAVE_WARNING = 1.05;
const WAVE_RADIUS = 9.5;
const ALLY_MAX_HP = 30;
const ALLY_START_HP = 18;
const ALLY_ATTACK_INTERVAL = 4;
const HIT_STOP_DURATION = 0.1;
const COMPLETION_DURATION = 0;
const RESCUE_DURATION = 3;
const ARENA_LIMIT = 15.5;
const UP = new Vector3(0, 1, 0);

const ALLY_POSITIONS: readonly (readonly [number, number])[] = [
  [-13, -11],
  [13, -11],
  [-13, 11],
  [13, 11],
];

export type Chapter4BossState = "patrol" | "charge" | "stunned";

export interface Chapter4Callbacks {
  onProgress: (rescued: number, target: number) => void;
  onEnergy: (energy: number, maxEnergy: number) => void;
  onHealth: (hp: number, maxHp: number) => void;
  onDashCooldown: (remaining: number, duration: number) => void;
  onDamage: () => void;
  onDash: () => void;
  onPulse: () => void;
  onMessage: (message: string) => void;
  onComplete: () => void;
  onDefeat: () => void;
  onBossHealth: (hp: number, max: number) => void;
  onBossShield: (shield: number, max: number) => void;
  onBossState: (state: Chapter4BossState) => void;
  onAllies: (rescued: number, total: number) => void;
  onSmoke: (remaining: number) => void;
  onCrit: (damage: number) => void;
  onHitStop: (seconds: number) => void;
  onAllyRescued: (count: number) => void;
}

interface Ally {
  root: Group;
  body: Group;
  home: Vector3;
  healthFill: Mesh<BoxGeometry, MeshBasicMaterial>;
  healthMaterial: MeshBasicMaterial;
  glowMaterial: MeshBasicMaterial;
  mist: Line<BufferGeometry, LineBasicMaterial>;
  mistPositions: Float32Array;
  hp: number;
  rescued: boolean;
  everRescued: boolean;
  rescueRing: Mesh<RingGeometry, MeshBasicMaterial>;
  attackTimer: number;
  phase: number;
}

interface GroundWave {
  root: Group;
  warning: Mesh<RingGeometry, MeshBasicMaterial>;
  ring: Mesh<RingGeometry, MeshBasicMaterial>;
  warningMaterial: MeshBasicMaterial;
  ringMaterial: MeshBasicMaterial;
  age: number;
  radius: number;
  detonated: boolean;
}

interface TimedEffect {
  root: Group;
  age: number;
  duration: number;
  update: () => void;
  dispose: () => void;
}

interface SmokePuff {
  mesh: Mesh<BoxGeometry, MeshBasicMaterial>;
  home: Vector3;
  phase: number;
}

/** 第四幕：在低雾像素战场上救援队友，并以烟雾隐匿打断混沌教条。 */
export class Chapter4System {
  private readonly scene: GameScene;
  private readonly player: Player;
  private readonly root = new Group();
  private readonly battlefieldLayer = new Group();
  private readonly bossLayer = new Group();
  private readonly allyLayer = new Group();
  private readonly effectLayer = new Group();
  private readonly smokeLayer = new Group();
  private readonly unitBox = new BoxGeometry(1, 1, 1);
  private readonly coreGeometry = new IcosahedronGeometry(1.65, 1);
  private readonly facetGeometry = new OctahedronGeometry(1, 0);
  private readonly shieldGeometry = new IcosahedronGeometry(4.25, 1);
  private readonly shieldRingGeometry = new TorusGeometry(4.05, 0.055, 4, 48);
  private readonly groundRingGeometry = new RingGeometry(0.88, 1, 48);
  private readonly planeGeometry = new PlaneGeometry(1, 1);
  private readonly beamGeometry = new CylinderGeometry(1, 1, 1, 5);
  private readonly instancedMeshes: InstancedMesh[] = [];
  private readonly bossRoot = new Group();
  private readonly bossCore = new Group();
  private readonly bossShield = new Group();
  private readonly bossWarning = new Group();
  private readonly bossStunMarks = new Group();
  private readonly bossHealthFill: Mesh<BoxGeometry, MeshBasicMaterial>;
  private readonly bossShieldFill: Mesh<BoxGeometry, MeshBasicMaterial>;
  private readonly smokeRoot = new Group();
  private readonly smokePuffs: SmokePuff[] = [];
  private readonly smokeRingMaterial = new MeshBasicMaterial({
    color: VISUAL_COLORS.teal,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    blending: AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly allies: Ally[] = [];
  private readonly groundWaves: GroundWave[] = [];
  private readonly effects: TimedEffect[] = [];
  private readonly bossMaterials: Array<{ material: MeshBasicMaterial; color: number }> = [];
  private readonly materials = {
    groundTile: new MeshBasicMaterial({ color: 0xffffff }),
    groundDark: new MeshBasicMaterial({ color: 0x101827 }),
    stone: new MeshBasicMaterial({ color: 0x334156 }),
    stoneLight: new MeshBasicMaterial({ color: 0x48566c }),
    bossDark: new MeshBasicMaterial({ color: 0x211425 }),
    bossRed: new MeshBasicMaterial({ color: 0x701b35 }),
    bossPurple: new MeshBasicMaterial({ color: 0x4b235f }),
    bossEye: new MeshBasicMaterial({ color: 0xff5a64, toneMapped: false }),
    shield: new MeshBasicMaterial({
      color: 0xa855f7,
      transparent: true,
      opacity: 0.2,
      wireframe: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    shieldRing: new MeshBasicMaterial({
      color: 0xd8b4fe,
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    warning: new MeshBasicMaterial({
      color: 0xff334f,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    }),
    teal: new MeshBasicMaterial({
      color: VISUAL_COLORS.teal,
      transparent: true,
      opacity: 0.86,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    white: new MeshBasicMaterial({ color: 0xf4fffd, toneMapped: false }),
    gold: new MeshBasicMaterial({
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    allyBody: new MeshBasicMaterial({ color: 0x3c6170 }),
    allyDark: new MeshBasicMaterial({ color: 0x172b38 }),
    allySkin: new MeshBasicMaterial({ color: 0xd7a66f }),
    healthBack: new MeshBasicMaterial({ color: 0x090d16 }),
    healthFill: new MeshBasicMaterial({ color: 0x64e6a6, toneMapped: false }),
    shieldFill: new MeshBasicMaterial({ color: 0xc084fc, toneMapped: false }),
    smoke: new MeshBasicMaterial({
      color: 0xd9fffb,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
    smokeCore: new MeshBasicMaterial({
      color: 0x76eadb,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }),
  };
  private readonly temp = new Vector3();
  private readonly temp2 = new Vector3();
  private readonly chargeDirection = new Vector3();
  private readonly transform = new Object3D();
  private rescued = 0;
  private phase: 1 | 2 = 1;
  private interrupted = false;
  private rescueTarget: Ally | null = null;
  private rescueProgress = 0;
  private bossHp = CHAPTER4_BOSS_MAX_HP;
  private bossShieldValue = CHAPTER4_BOSS_MAX_SHIELD;
  private bossState: Chapter4BossState = "patrol";
  private stateRemaining = 0;
  private waveTimer = 5.5;
  private chargeTimer = 9;
  private smokeRemaining = 0;
  private smokeCooldown = 0;
  private critCooldown = 0;
  private damageCooldown = 0;
  private bossFlashRemaining = 0;
  private elapsed = 0;
  private statsTimer = 0;
  private lastCritDamage = 0;
  private completionTimer = -1;
  private completed = false;
  private defeated = false;
  private disposed = false;

  constructor(
    scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter4Callbacks,
  ) {
    this.scene = scene;
    this.player = scene.player;
    this.scene.world.add(this.root);
    this.root.add(this.battlefieldLayer, this.bossLayer, this.allyLayer, this.effectLayer, this.smokeLayer);
    this.createBattlefield();
    this.createBoss();
    this.bossHealthFill = this.createHealthBar(this.bossRoot, 8.35, 4.2, this.materials.healthFill);
    this.bossShieldFill = this.createHealthBar(this.bossRoot, 8.02, 4.2, this.materials.shieldFill);
    this.createAllies();
    this.createSmoke();
    this.reset();
  }

  get fragmentCount(): number {
    return this.rescued;
  }

  get dashCooldown(): number {
    return this.smokeCooldown;
  }

  get isComplete(): boolean {
    return this.completionTimer >= 0;
  }

  getAllyPositions(): Vector3[] { return this.allies.map(ally => ally.root.position.clone()); }

  update(deltaTime: number): void {
    if (this.disposed || this.defeated) return;
    const dt = Math.min(Math.max(deltaTime, 0), 0.05);
    this.statsTimer += dt;
    this.elapsed += dt;
    this.smokeRemaining = Math.max(0, this.smokeRemaining - dt);
    this.smokeCooldown = Math.max(0, this.smokeCooldown - dt);
    this.critCooldown = Math.max(0, this.critCooldown - dt);
    this.damageCooldown = Math.max(0, this.damageCooldown - dt);
    this.bossFlashRemaining = Math.max(0, this.bossFlashRemaining - dt);
    const hidden = this.isHidden();
    this.player.setTacticalActive(hidden || this.bossState === "stunned");

    if (this.completionTimer >= 0) {
      this.updateCompletion(dt);
      this.updateEffects(dt);
      this.updateSmokeVisual(dt);
      this.publishHud();
      this.publishStatsIfReady();
      return;
    }

    this.player.move(this.input.getMoveVector(), dt, PLAYER_SPEED * (hidden ? HIDDEN_SPEED_MULTIPLIER : 1));
    if (!hidden) this.growth.restoreEnergy(dt * 4);
    this.player.position.x = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, this.player.position.x));
    this.player.position.z = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, this.player.position.z));
    this.updateBoss(dt, hidden);
    this.updateAllies(dt);
    this.updateGroundWaves(dt);
    this.updateEffects(dt);
    this.updateSmokeVisual(dt);
    this.updateBossVisual(dt);
    this.scene.setRevealRadius(hidden ? 4.2 : 7.4);
    this.publishHud();
    this.publishStatsIfReady();
  }

  primaryAction(): void {
    if (this.disposed || this.defeated || this.completionTimer >= 0) return;
    const ally = this.nearestDownedAlly(RESCUE_RADIUS);
    if (ally) {
      this.rescueTarget = ally;
      this.rescueProgress = 0;
      this.player.stop();
      this.callbacks.onMessage("除颤器充能中 · 留在青绿圆环内完成电击救援。");
      return;
    }
    if (this.canPoison()) {
      this.poisonBoss();
      return;
    }
    if (this.bossDistance() < CRIT_RADIUS && this.critCooldown > 0) {
      this.callbacks.onMessage("毒奶正在生效，稍等片刻再出手。");
    } else {
      this.callbacks.onMessage("A · 靠近倒地队友 2.5 米内电击救援；隐匿或眩晕时贴近 Boss 可过量毒奶。");
    }
  }

  secondaryAction(): void {
    if (this.disposed || this.defeated || this.completionTimer >= 0) return;
    if (this.isHidden()) {
      if (this.canPoison()) this.poisonBoss();
      else this.callbacks.onMessage("隐匿中贴近 Boss 再按 B，可注入过量毒奶。");
      return;
    }
    if (this.smokeCooldown > 0) {
      this.callbacks.onMessage(`烟雾尚未就绪，还需 ${this.smokeCooldown.toFixed(1)} 秒。`);
      return;
    }
    if (this.growth.value.energy < SMOKE_COST) {
      this.callbacks.onMessage("能量不足，无法展开烟雾。");
      return;
    }

    this.growth.spendEnergy(SMOKE_COST);
    this.smokeRemaining = SMOKE_DURATION;
    this.smokeCooldown = SMOKE_COOLDOWN;
    this.smokeRoot.position.set(this.player.position.x, 0, this.player.position.z);
    this.smokeRoot.visible = true;
    this.sound.playDash();
    this.sound.playPulse();
    this.callbacks.onDash();
    this.callbacks.onPulse();
    this.callbacks.onSmoke(SMOKE_DURATION);
    this.spawnRing(this.player.position, VISUAL_COLORS.teal, 0.55, 4.2, 0.09);
    if (this.bossState === "charge") {
      this.interrupted = this.bossShieldValue === 0;
      this.stunBoss();
      this.callbacks.onMessage("烟雾遮蔽了教条巨兽的感知，冲锋被打断！");
    } else {
      this.callbacks.onMessage("青白烟雾展开：隐匿加速 1.35 倍，Boss 丢失目标。");
    }
    this.publishHud();
    this.publishStats();
  }

  reset(): void {
    if (this.disposed) return;
    this.clearTransientResources();
    this.rescued = 0;
    this.phase = 1;
    this.interrupted = false;
    this.rescueTarget = null;
    this.rescueProgress = 0;
    this.bossHp = CHAPTER4_BOSS_MAX_HP;
    this.bossShieldValue = CHAPTER4_BOSS_MAX_SHIELD;
    this.bossState = "patrol";
    this.stateRemaining = 0;
    this.waveTimer = 5.5;
    this.chargeTimer = 9;
    this.smokeRemaining = 0;
    this.smokeCooldown = 0;
    this.critCooldown = 0;
    this.damageCooldown = 0;
    this.bossFlashRemaining = 0;
    this.elapsed = 0;
    this.statsTimer = 0;
    this.lastCritDamage = 0;
    this.completionTimer = -1;
    this.completed = false;
    this.defeated = false;
    this.chargeDirection.set(0, 0, -1);
    this.growth.setChapter(4, START_SIZE);
    this.growth.setSize(START_SIZE);
    this.growth.resetChapterResources();
    this.player.reset(START_SIZE);
    this.player.position.set(-5.5, 0, 12.5);
    this.player.setTargetScale(START_SIZE);
    this.player.setForm("medic");
    this.scene.setTheme("battle");
    this.scene.setRevealRadius(7.4);
    this.bossRoot.position.set(0, 0, -2);
    this.bossRoot.rotation.set(0, 0, 0);
    this.bossRoot.scale.setScalar(1);
    this.bossRoot.visible = true;
    this.bossShield.visible = true;
    this.bossWarning.visible = false;
    this.bossStunMarks.visible = false;
    this.setBarRatio(this.bossHealthFill, 1, 4);
    this.setBarRatio(this.bossShieldFill, 1, 4);
    for (const entry of this.bossMaterials) entry.material.color.setHex(entry.color);
    for (const [index, ally] of this.allies.entries()) {
      ally.hp = ALLY_START_HP;
      ally.rescued = false;
      ally.everRescued = false;
      ally.rescueRing.visible = true;
      ally.attackTimer = 1.2 + index * 0.45;
      ally.root.visible = true;
      ally.root.position.copy(ally.home);
      ally.body.position.set(0, 0.55, 0);
      ally.body.rotation.set(0, 0, -Math.PI / 2);
      ally.glowMaterial.opacity = 0;
      ally.mist.visible = true;
      this.setBarRatio(ally.healthFill, ally.hp / ALLY_MAX_HP, 1.45);
      this.scene.setRedFogZone(index, ally.home.x, ally.home.z, 3, 0.55);
    }
    this.smokeRoot.visible = false;
    this.smokeRoot.position.set(0, 0, 0);
    this.materials.smoke.opacity = 0;
    this.materials.smokeCore.opacity = 0;
    this.smokeRingMaterial.opacity = 0;
    this.callbacks.onProgress(0, CHAPTER4_ALLY_TARGET);
    this.callbacks.onBossHealth(this.bossHp, CHAPTER4_BOSS_MAX_HP);
    this.callbacks.onBossShield(this.bossShieldValue, CHAPTER4_BOSS_MAX_SHIELD);
    this.callbacks.onBossState(this.bossState);
    this.callbacks.onAllies(0, CHAPTER4_ALLY_TARGET);
    this.callbacks.onMessage("第四幕 · 混沌教条：先救四角队友，再用烟雾隐匿靠近巨兽。");
    this.publishHud();
    this.publishStats();
  }

  dispose(): void {
    if (this.disposed) return;
    this.clearTransientResources();
    this.root.removeFromParent();
    this.root.clear();
    for (const mesh of this.instancedMeshes) mesh.dispose();
    this.unitBox.dispose();
    this.coreGeometry.dispose();
    this.facetGeometry.dispose();
    this.shieldGeometry.dispose();
    this.shieldRingGeometry.dispose();
    this.groundRingGeometry.dispose();
    this.planeGeometry.dispose();
    this.beamGeometry.dispose();
    this.smokeRingMaterial.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
    for (const ally of this.allies) {
      ally.healthMaterial.dispose();
      ally.glowMaterial.dispose();
      ally.mist.geometry.dispose();
      ally.mist.material.dispose();
      ally.rescueRing.geometry.dispose();
      ally.rescueRing.material.dispose();
    }
    for (let index = 0; index < CHAPTER4_ALLY_TARGET; index += 1) {
      this.scene.setRedFogZone(index, 0, 0, 0, 0);
    }
    this.scene.setRedFogZone(4, 0, 0, 0, 0);
    this.scene.setRevealRadius(5.4);
    this.player.setTacticalActive(false);
    this.disposed = true;
  }

  private createBattlefield(): void {
    const debris = new InstancedMesh(this.unitBox, this.materials.stone, 32);
    for (let debrisIndex = 0; debrisIndex < 32; debrisIndex += 1) {
      const angle = debrisIndex * 2.399;
      const radius = 14.5 + (debrisIndex % 4) * 0.55;
      this.transform.position.set(Math.cos(angle) * radius, 0.18, Math.sin(angle) * radius);
      this.transform.rotation.set(0, angle, debrisIndex % 3 === 0 ? 0.25 : 0);
      this.transform.scale.set(0.45 + (debrisIndex % 3) * 0.22, 0.35 + (debrisIndex % 2) * 0.3, 0.55);
      this.transform.updateMatrix();
      debris.setMatrixAt(debrisIndex, this.transform.matrix);
    }
    debris.instanceMatrix.needsUpdate = true;
    this.battlefieldLayer.add(debris);
    this.instancedMeshes.push(debris);

    for (const [x, z] of [[-16, -13], [16, -13], [-16, 13], [16, 13], [-16, 0], [16, 0]] as const) {
      this.addBox(this.battlefieldLayer, this.materials.stone, x, 1.1, z, 1.1, 2.2, 1.1);
      this.addBox(this.battlefieldLayer, this.materials.stoneLight, x, 2.35, z, 1.5, 0.3, 1.5);
    }
    const arenaRing = new Mesh(this.groundRingGeometry, this.materials.bossRed);
    arenaRing.rotation.x = -Math.PI / 2;
    arenaRing.position.y = 0.04;
    arenaRing.scale.setScalar(16.5);
    this.battlefieldLayer.add(arenaRing);
  }

  private createBoss(): void {
    this.bossRoot.position.set(0, 0, -2);
    this.bossLayer.add(this.bossRoot);
    this.bossRoot.add(this.bossCore, this.bossShield, this.bossWarning, this.bossStunMarks);
    this.bossMaterials.push(
      { material: this.materials.bossDark, color: this.materials.bossDark.color.getHex() },
      { material: this.materials.bossRed, color: this.materials.bossRed.color.getHex() },
      { material: this.materials.bossPurple, color: this.materials.bossPurple.color.getHex() },
      { material: this.materials.bossEye, color: this.materials.bossEye.color.getHex() },
    );

    this.addBox(this.bossCore, this.materials.bossDark, -1.25, 0.75, 0, 1.15, 1.5, 1.3);
    this.addBox(this.bossCore, this.materials.bossDark, 1.25, 0.75, 0, 1.15, 1.5, 1.3);
    this.addBox(this.bossCore, this.materials.bossRed, -2.25, 2.35, 0, 1.1, 2.5, 1.15);
    this.addBox(this.bossCore, this.materials.bossRed, 2.25, 2.35, 0, 1.1, 2.5, 1.15);
    this.addBox(this.bossCore, this.materials.bossDark, 0, 2.25, 0, 3.6, 3.3, 2.4);
    const core = new Mesh(this.coreGeometry, this.materials.bossRed);
    core.position.y = 3.45;
    this.bossCore.add(core);
    const facet = new Mesh(this.facetGeometry, this.materials.bossPurple);
    facet.position.set(0.35, 3.7, 0.65);
    facet.scale.set(1.15, 1.35, 1.15);
    this.bossCore.add(facet);
    this.addBox(this.bossCore, this.materials.bossEye, -0.62, 4.25, 1.35, 0.48, 0.24, 0.16);
    this.addBox(this.bossCore, this.materials.bossEye, 0.62, 4.25, 1.35, 0.48, 0.24, 0.16);
    this.addBox(this.bossCore, this.materials.bossDark, -0.9, 5.35, 0, 0.5, 1.6, 0.5);
    this.addBox(this.bossCore, this.materials.bossDark, 0.9, 5.35, 0, 0.5, 1.6, 0.5);

    const shield = new Mesh(this.shieldGeometry, this.materials.shield);
    shield.position.y = 3.35;
    this.bossShield.add(shield);
    for (let index = 0; index < 2; index += 1) {
      const ring = new Mesh(this.shieldRingGeometry, this.materials.shieldRing);
      ring.position.y = 3.35;
      ring.rotation.set(index === 0 ? Math.PI / 2 : 0.4, index === 0 ? 0 : 0.8, 0);
      this.bossShield.add(ring);
    }

    this.addBox(this.bossWarning, this.materials.warning, 0, 6.55, 0, 0.38, 1.25, 0.28);
    this.addBox(this.bossWarning, this.materials.warning, 0, 5.55, 0, 0.42, 0.42, 0.3);
    this.bossWarning.visible = false;
    for (let index = 0; index < 5; index += 1) {
      const mark = new Mesh(this.facetGeometry, this.materials.teal);
      mark.scale.setScalar(0.2);
      this.bossStunMarks.add(mark);
    }
    this.bossStunMarks.visible = false;
  }

  private createAllies(): void {
    for (const [index, position] of ALLY_POSITIONS.entries()) {
      const root = new Group();
      const body = new Group();
      root.add(body);
      this.allyLayer.add(root);
      this.addBox(body, this.materials.allyDark, -0.25, 0.4, 0, 0.3, 0.8, 0.34);
      this.addBox(body, this.materials.allyDark, 0.25, 0.4, 0, 0.3, 0.8, 0.34);
      this.addBox(body, this.materials.allyBody, 0, 1.1, 0, 0.9, 0.9, 0.48);
      this.addBox(body, this.materials.allySkin, 0, 1.85, 0, 0.62, 0.62, 0.55);
      this.addBox(body, this.materials.allyDark, -0.58, 1.05, 0, 0.24, 0.8, 0.3);
      this.addBox(body, this.materials.allyDark, 0.58, 1.05, 0, 0.24, 0.8, 0.3);
      const glowMaterial = new MeshBasicMaterial({
        color: VISUAL_COLORS.goldCore,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      for (let glowIndex = 0; glowIndex < 4; glowIndex += 1) {
        const glow = new Mesh(this.unitBox, glowMaterial);
        glow.position.set((glowIndex % 2 === 0 ? -1 : 1) * 0.62, 0.7 + glowIndex * 0.38, 0.38);
        glow.scale.set(0.12, 0.12, 0.12);
        body.add(glow);
      }
      const healthMaterial = this.materials.healthFill.clone();
      const healthFill = this.createHealthBar(root, 2.75, 1.45, healthMaterial);
      const home = new Vector3(position[0], 0, position[1]);
      const rescueRing = new Mesh(new RingGeometry(RESCUE_RADIUS - 0.12, RESCUE_RADIUS, 48), new MeshBasicMaterial({
        color: 0x45f4d1, transparent: true, opacity: 0.55, side: DoubleSide, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
      }));
      rescueRing.rotation.x = -Math.PI / 2;
      rescueRing.position.y = 0.055;
      root.add(rescueRing);
      root.position.copy(home);
      const mistPositions = new Float32Array(9 * 3);
      const mistGeometry = new BufferGeometry();
      mistGeometry.setAttribute("position", new BufferAttribute(mistPositions, 3).setUsage(DynamicDrawUsage));
      const mist = new Line(mistGeometry, new LineBasicMaterial({
        color: VISUAL_COLORS.redMist,
        transparent: true,
        opacity: 0.55,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }));
      mist.frustumCulled = false;
      this.allyLayer.add(mist);
      this.allies.push({
        root,
        body,
        home,
        healthFill,
        healthMaterial,
        glowMaterial,
        mist,
        mistPositions,
        hp: ALLY_START_HP,
        rescued: false,
        everRescued: false,
        rescueRing,
        attackTimer: 1.2 + index * 0.45,
        phase: index * 1.7,
      });
    }
  }

  private createSmoke(): void {
    this.smokeLayer.add(this.smokeRoot);
    for (let index = 0; index < 14; index += 1) {
      const angle = index * 2.399;
      const radius = 0.45 + (index % 4) * 0.62;
      const home = new Vector3(Math.cos(angle) * radius, 0.55 + (index % 3) * 0.42, Math.sin(angle) * radius);
      const mesh = new Mesh(this.unitBox, index % 3 === 0 ? this.materials.smokeCore : this.materials.smoke);
      mesh.position.copy(home);
      mesh.scale.set(1.15 + (index % 3) * 0.25, 0.7 + (index % 2) * 0.25, 1.1);
      this.smokeRoot.add(mesh);
      this.smokePuffs.push({ mesh, home, phase: index * 0.9 });
    }
    const ring = new Mesh(this.groundRingGeometry, this.smokeRingMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.1;
    ring.scale.setScalar(SMOKE_RADIUS);
    this.smokeRoot.add(ring);
    this.smokeRoot.visible = false;
  }

  private updateBoss(dt: number, hidden: boolean): void {
    if (this.bossHp <= 0) return;
    if (this.bossState === "stunned") {
      this.stateRemaining = Math.max(0, this.stateRemaining - dt);
      if (this.stateRemaining <= 0) {
        this.bossState = "patrol";
        this.waveTimer = 4.5;
        this.chargeTimer = 8;
        this.callbacks.onBossState(this.bossState);
        this.callbacks.onMessage("巨兽恢复感知，护盾已碎。抓住眩晕或烟雾窗口反击。");
      }
      return;
    }

    if (this.bossState === "patrol") {
      this.waveTimer -= dt;
      this.chargeTimer -= dt;
      this.temp.copy(this.player.position).sub(this.bossRoot.position);
      this.temp.y = 0;
      const distance = this.temp.length();
      if (!hidden && distance > 4.2) {
        this.bossRoot.position.addScaledVector(this.temp.normalize(), dt * 1.05);
      } else if (hidden) {
        this.bossRoot.position.x += Math.sin(this.elapsed * 0.7) * dt * 0.25;
      }
      this.clampBossPosition();
      if (this.waveTimer <= 0) {
        this.waveTimer = WAVE_INTERVAL;
        this.spawnGroundWave();
      }
      if (this.chargeTimer <= 0 && !hidden) this.beginCharge();
    } else {
      this.stateRemaining = Math.max(0, this.stateRemaining - dt);
      if (!hidden) this.bossRoot.position.addScaledVector(this.chargeDirection, dt * 6.8);
      this.clampBossPosition();
      if (this.bossDistance() < 2.7) this.damagePlayer(7);
      if (this.stateRemaining <= 0) this.finishCharge(hidden);
    }
  }

  private updateBossVisual(dt: number): void {
    this.bossCore.position.y = Math.sin(this.elapsed * 2.1) * 0.12;
    this.bossCore.rotation.y += dt * (this.bossState === "stunned" ? 0.18 : 0.42);
    this.bossShield.rotation.y += dt * 0.24;
    const shieldPulse = 1 + Math.sin(this.elapsed * 2.8) * 0.025;
    this.bossShield.scale.setScalar(shieldPulse);
    this.bossWarning.visible = this.bossState === "charge";
    if (this.bossWarning.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 12) * 0.12;
      this.bossWarning.scale.setScalar(pulse);
    }
    this.bossStunMarks.visible = this.bossState === "stunned";
    if (this.bossStunMarks.visible) {
      for (const [index, mark] of this.bossStunMarks.children.entries()) {
        const angle = this.elapsed * 2.4 + index * Math.PI * 2 / this.bossStunMarks.children.length;
        mark.position.set(Math.cos(angle) * 2.2, 6.2 + Math.sin(angle * 2) * 0.25, Math.sin(angle) * 2.2);
        mark.rotation.y += dt * 2;
      }
    }
    this.bossHealthFill.parent?.quaternion.copy(this.scene.camera.quaternion);
    this.bossShieldFill.parent?.quaternion.copy(this.scene.camera.quaternion);
    for (const entry of this.bossMaterials) {
      entry.material.color.setHex(this.bossFlashRemaining > 0 ? 0xffffff : entry.color);
    }
    this.materials.shieldRing.opacity = this.bossShieldValue > 0 ? 0.55 + Math.sin(this.elapsed * 5) * 0.18 : 0;
  }

  private updateAllies(dt: number): void {
    if (this.rescueTarget) {
      if (this.groundDistanceSquared(this.rescueTarget.root.position, this.player.position) > RESCUE_RADIUS * RESCUE_RADIUS) {
        this.rescueTarget = null;
        this.rescueProgress = 0;
      } else {
        this.rescueProgress += dt;
        if (this.rescueProgress >= RESCUE_DURATION) {
          this.rescueAlly(this.rescueTarget);
          this.rescueTarget = null;
          this.rescueProgress = 0;
        }
      }
    }
    const missing = CHAPTER4_ALLY_TARGET - this.rescued;
    this.scene.setRedFogZone(4, this.bossRoot.position.x, this.bossRoot.position.z, 6, missing * 0.1);
    for (const [index, ally] of this.allies.entries()) {
      ally.healthFill.parent?.quaternion.copy(this.scene.camera.quaternion);
      if (!ally.rescued) {
        const near = this.groundDistanceSquared(ally.root.position, this.player.position) <= RESCUE_RADIUS * RESCUE_RADIUS;
        ally.rescueRing.material.opacity = near ? 0.75 + Math.sin(this.elapsed * 7) * 0.2 : 0.4;
        ally.rescueRing.material.color.setHex(this.rescueTarget === ally ? 0xfff1b8 : 0x45f4d1);
        ally.hp = Math.max(1, ally.hp - dt * 0.55);
        this.setBarRatio(ally.healthFill, ally.hp / ALLY_MAX_HP, 1.45);
        this.updateMist(ally, index);
        continue;
      }
      ally.mist.visible = false;
      this.scene.setRedFogZone(index, ally.home.x, ally.home.z, 3, 0);
      ally.body.position.y = Math.abs(Math.sin(this.elapsed * 3 + ally.phase)) * 0.08;
      ally.attackTimer -= dt;
      if (ally.attackTimer <= 0 && this.bossHp > 0 && this.completionTimer < 0) {
        ally.attackTimer = ALLY_ATTACK_INTERVAL;
        this.spawnBeam(ally.root.position, this.bossRoot.position);
        // Before the four-person volley, beams are suppressive visuals only; the shield must break on rescue #4.
        // Covering fire is visual; only two completed smoke/poison cycles can finish the core.
      }
    }
  }

  private updateMist(ally: Ally, index: number): void {
    const start = this.temp.set(this.bossRoot.position.x, 3.4, this.bossRoot.position.z);
    const end = this.temp2.set(ally.root.position.x, 0.9, ally.root.position.z);
    for (let point = 0; point < 9; point += 1) {
      const t = point / 8;
      const offset = point * 3;
      ally.mistPositions[offset] = start.x + (end.x - start.x) * t + Math.sin(this.elapsed * 3.2 + point * 1.8 + ally.phase) * 0.28 * Math.sin(t * Math.PI);
      ally.mistPositions[offset + 1] = start.y + (end.y - start.y) * t + Math.sin(this.elapsed * 4.1 + point) * 0.18;
      ally.mistPositions[offset + 2] = start.z + (end.z - start.z) * t + Math.cos(this.elapsed * 2.7 + point * 1.4) * 0.28 * Math.sin(t * Math.PI);
    }
    const attribute = ally.mist.geometry.getAttribute("position") as BufferAttribute;
    attribute.needsUpdate = true;
    ally.mist.material.opacity = 0.38 + Math.sin(this.elapsed * 3 + ally.phase) * 0.14;
    this.scene.setRedFogZone(index, ally.root.position.x, ally.root.position.z, 3, 0.45 + (CHAPTER4_ALLY_TARGET - this.rescued) * 0.08);
  }

  private updateSmokeVisual(dt: number): void {
    if (this.smokeRemaining <= 0) {
      this.smokeRoot.visible = false;
      this.materials.smoke.opacity = 0;
      this.materials.smokeCore.opacity = 0;
      this.smokeRingMaterial.opacity = 0;
      return;
    }
    this.smokeRoot.visible = true;
    this.smokeRoot.position.set(this.player.position.x, 0, this.player.position.z);
    const life = this.smokeRemaining / SMOKE_DURATION;
    const fade = Math.min(1, (1 - life) * 8, life * 4);
    this.materials.smoke.opacity = 0.24 * fade;
    this.materials.smokeCore.opacity = 0.16 * fade;
    this.smokeRingMaterial.opacity = 0.5 * fade;
    for (const puff of this.smokePuffs) {
      puff.mesh.position.x = puff.home.x + Math.sin(this.elapsed * 1.8 + puff.phase) * 0.24;
      puff.mesh.position.z = puff.home.z + Math.cos(this.elapsed * 1.5 + puff.phase) * 0.24;
      puff.mesh.position.y = puff.home.y + Math.sin(this.elapsed * 2.2 + puff.phase) * 0.16;
      puff.mesh.rotation.y += dt * 0.35;
    }
  }

  private beginCharge(): void {
    this.bossState = "charge";
    this.stateRemaining = CHARGE_DURATION;
    this.chargeDirection.copy(this.player.position).sub(this.bossRoot.position);
    this.chargeDirection.y = 0;
    if (this.chargeDirection.lengthSq() < 0.001) this.chargeDirection.set(0, 0, -1);
    this.chargeDirection.normalize();
    this.callbacks.onBossState(this.bossState);
    this.callbacks.onMessage("警告：巨兽锁定目标，3.5 秒后将释放全屏干扰波！");
    this.sound.playPulse();
  }

  private finishCharge(hidden: boolean): void {
    this.spawnInterference();
    this.sound.playDamage();
    this.scene.shake(0.5);
    if (!hidden) this.damagePlayer(12);
    this.bossState = "patrol";
    this.waveTimer = 5;
    this.chargeTimer = 10;
    this.callbacks.onBossState(this.bossState);
    this.callbacks.onMessage(hidden ? "干扰波落空，巨兽在烟雾中失去了方向。" : "全屏干扰波！贴近红圈前用 B 烟雾规避。");
  }

  private stunBoss(): void {
    if (this.bossHp <= 0) return;
    this.bossState = "stunned";
    this.stateRemaining = STUN_DURATION;
    this.bossWarning.visible = false;
    this.chargeDirection.set(0, 0, 0);
    this.callbacks.onBossState(this.bossState);
  }

  private spawnGroundWave(): void {
    const root = new Group();
    root.position.set(this.bossRoot.position.x, 0.09, this.bossRoot.position.z);
    const warningMaterial = new MeshBasicMaterial({
      color: 0xff2448,
      transparent: true,
      opacity: 0.24,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ringMaterial = new MeshBasicMaterial({
      color: 0xff647c,
      transparent: true,
      opacity: 0.9,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const warning = new Mesh(new RingGeometry(0.72, 1, 48), warningMaterial);
    const ring = new Mesh(new RingGeometry(0.88, 1, 48), ringMaterial);
    warning.rotation.x = -Math.PI / 2;
    ring.rotation.x = -Math.PI / 2;
    warning.scale.setScalar(WAVE_RADIUS);
    ring.visible = false;
    root.add(warning, ring);
    this.effectLayer.add(root);
    this.groundWaves.push({ root, warning, ring, warningMaterial, ringMaterial, age: 0, radius: WAVE_RADIUS, detonated: false });
    this.callbacks.onMessage("地面红预警：范围冲击波即将爆发！");
  }

  private updateGroundWaves(dt: number): void {
    for (let index = this.groundWaves.length - 1; index >= 0; index -= 1) {
      const wave = this.groundWaves[index];
      if (!wave) continue;
      wave.age += dt;
      if (wave.age < WAVE_WARNING) {
        const pulse = 0.18 + Math.sin(wave.age * 18) * 0.08;
        wave.warningMaterial.opacity = pulse;
        wave.warning.scale.setScalar(wave.radius * (0.96 + Math.sin(wave.age * 12) * 0.025));
      } else {
        if (!wave.detonated) {
          wave.detonated = true;
          wave.warning.visible = false;
          wave.ring.visible = true;
          this.scene.shake(0.18);
          this.scene.redBurst(new Vector3(wave.root.position.x, 0.8, wave.root.position.z));
          const dx = this.player.position.x - wave.root.position.x;
          const dz = this.player.position.z - wave.root.position.z;
          if (!this.isHidden() && Math.hypot(dx, dz) <= wave.radius) this.damagePlayer(10);
        }
        const progress = Math.min(1, (wave.age - WAVE_WARNING) / 0.65);
        wave.ring.scale.setScalar(0.2 + progress * wave.radius);
        wave.ringMaterial.opacity = (1 - progress) * 0.9;
      }
      if (wave.age >= WAVE_WARNING + 0.7) {
        wave.root.removeFromParent();
        wave.warning.geometry.dispose();
        wave.ring.geometry.dispose();
        wave.warningMaterial.dispose();
        wave.ringMaterial.dispose();
        this.groundWaves.splice(index, 1);
      }
    }
  }

  private rescueAlly(ally: Ally): void {
    if (ally.rescued) return;
    ally.rescued = true;
    ally.everRescued = true;
    ally.rescueRing.visible = false;
    ally.hp = ALLY_MAX_HP;
    this.rescued += 1;
    ally.body.position.set(0, 0, 0);
    ally.body.rotation.set(0, 0, 0);
    ally.glowMaterial.opacity = 0.85;
    this.setBarRatio(ally.healthFill, 1, 1.45);
    this.spawnChain(this.player.position, ally.root.position);
    this.spawnRing(ally.root.position, VISUAL_COLORS.teal, 0.6, 3.2, 0.08);
    this.scene.goldBurst();
    this.scene.burstAt(ally.root.position, VISUAL_COLORS.goldCore, 22, 5, 0.8);
    this.scene.burstAt(ally.root.position, VISUAL_COLORS.teal, 16, 4, 0.8);
    this.growth.restoreEnergy(6);
    this.sound.playFragment(this.rescued - 1);
    this.sound.playPulse();
    this.callbacks.onPulse();
    this.callbacks.onProgress(this.rescued, CHAPTER4_ALLY_TARGET);
    this.callbacks.onAllies(this.rescued, CHAPTER4_ALLY_TARGET);
    const uniqueRescued = this.allies.filter(item => item.everRescued).length;
    this.growth.recordAllySaved(uniqueRescued);
    this.callbacks.onAllyRescued(uniqueRescued);
    this.callbacks.onMessage(`队友 ${this.rescued}/4 已复苏，金色光束将自动攻击巨兽。`);
    if (this.rescued === CHAPTER4_ALLY_TARGET) this.breakShield();
    this.publishStats();
  }

  private breakShield(): void {
    if (this.bossShieldValue <= 0) return;
    this.bossShieldValue = 0;
    this.bossShield.visible = false;
    this.setBarRatio(this.bossShieldFill, 0, 4);
    this.callbacks.onBossShield(0, CHAPTER4_BOSS_MAX_SHIELD);
    this.scene.redBurst(this.bossRoot.position);
    this.scene.burstAt(this.bossRoot.position, VISUAL_COLORS.gold, 70, 8, 1.2);
    this.spawnRing(this.bossRoot.position, VISUAL_COLORS.gold, 0.8, 9, 0.14);
    this.scene.shake(0.36);
    this.sound.playBreakthrough();
    this.bossState = "patrol";
    this.chargeTimer = 1.1;
    this.interrupted = false;
    this.callbacks.onBossState(this.bossState);
    this.callbacks.onMessage("合击破盾！待巨兽蓄力时按 B 烟雾打断，再贴身注入过量毒奶。");
  }

  private damageBoss(amount: number): number {
    if (this.bossHp <= 0 || this.completionTimer >= 0) return 0;
    let dealt = 0;
    if (this.bossShieldValue > 0) {
      const minimumShield = this.rescued < CHAPTER4_ALLY_TARGET ? 1 : 0;
      dealt = Math.min(this.bossShieldValue - minimumShield, amount);
      this.bossShieldValue = Math.max(minimumShield, this.bossShieldValue - dealt);
      this.setBarRatio(this.bossShieldFill, this.bossShieldValue / CHAPTER4_BOSS_MAX_SHIELD, 4);
      this.callbacks.onBossShield(this.bossShieldValue, CHAPTER4_BOSS_MAX_SHIELD);
    } else {
      dealt = Math.min(this.bossHp, amount);
      this.bossHp = Math.max(0, this.bossHp - dealt);
      this.setBarRatio(this.bossHealthFill, this.bossHp / CHAPTER4_BOSS_MAX_HP, 4);
      this.callbacks.onBossHealth(this.bossHp, CHAPTER4_BOSS_MAX_HP);
      if (this.phase === 1 && this.bossHp <= CHAPTER4_BOSS_MAX_HP / 2 && this.bossHp > 0) this.beginSecondPhase();
      if (this.bossHp === 0) this.beginCompletion();
    }
    return dealt;
  }

  private canPoison(): boolean {
    return this.bossHp > 0
      && this.completionTimer < 0
      && this.critCooldown <= 0
      && this.bossShieldValue <= 0
      && this.interrupted
      && this.bossDistance() < CRIT_RADIUS
      && this.isHidden();
  }

  private beginSecondPhase(): void {
    this.phase = 2;
    this.bossShieldValue = CHAPTER4_BOSS_MAX_SHIELD;
    this.bossShield.visible = true;
    this.interrupted = false;
    this.smokeRemaining = 0;
    this.smokeCooldown = 0;
    this.rescueTarget = null;
    this.rescueProgress = 0;
    this.bossState = "patrol";
    this.chargeTimer = 8;
    this.waveTimer = 3;
    this.player.stop();
    this.temp.copy(this.player.position).sub(this.bossRoot.position).setY(0).normalize();
    this.player.position.addScaledVector(this.temp, 6);
    this.player.position.x = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, this.player.position.x));
    this.player.position.z = Math.min(ARENA_LIMIT, Math.max(-ARENA_LIMIT, this.player.position.z));
    for (const ally of this.allies.slice(0, 2)) {
      ally.rescued = false;
      ally.hp = ALLY_START_HP;
      ally.body.rotation.z = -Math.PI / 2;
      ally.body.position.y = 0.55;
      ally.glowMaterial.opacity = 0;
      ally.rescueRing.visible = true;
      ally.mist.visible = true;
    }
    this.rescued = 2;
    this.setBarRatio(this.bossShieldFill, 1, 4);
    this.callbacks.onBossShield(CHAPTER4_BOSS_MAX_SHIELD, CHAPTER4_BOSS_MAX_SHIELD);
    this.callbacks.onBossState(this.bossState);
    this.callbacks.onAllies(2, 4);
    this.callbacks.onProgress(2, 4);
    this.scene.shake(0.6);
    this.scene.burstAt(this.bossRoot.position, VISUAL_COLORS.red, 65, 8, 1.1);
    this.sound.playDamage();
    this.callbacks.onMessage("第二阶段 · 巨兽狂暴震退，北侧两名队友再度倒下！重新救援破盾。");
  }

  private poisonBoss(): void {
    const shielded = this.bossShieldValue > 0;
    const requestedDamage = shielded ? 0 : CHAPTER4_BOSS_MAX_HP / 2;
    const dealt = this.damageBoss(requestedDamage);
    if (dealt <= 0) return;
    this.critCooldown = CRIT_COOLDOWN;
    this.lastCritDamage = dealt;
    this.bossFlashRemaining = 0.12;
    this.updateBossVisual(0);
    if (this.bossHp > 0) this.callbacks.onHitStop(HIT_STOP_DURATION);
    this.callbacks.onCrit(dealt);
    this.scene.shake(0.46);
    this.scene.burstAt(this.bossRoot.position, VISUAL_COLORS.teal, 55, 9, 1);
    this.scene.burstAt(this.bossRoot.position, 0xf4fffd, 24, 6, 0.7);
    this.spawnRing(this.bossRoot.position, VISUAL_COLORS.teal, 0.62, 8, 0.16);
    this.sound.playPulse();
    if (this.bossHp === 0) this.callbacks.onMessage("第二发致命毒奶！混沌教条终于崩解。");
    this.publishStats();
  }

  private damagePlayer(amount: number): void {
    if (this.damageCooldown > 0 || this.player.isInvulnerable || this.isHidden() || this.defeated || this.completionTimer >= 0) return;
    this.damageCooldown = 0.9;
    this.growth.damage(amount);
    this.player.hit();
    this.scene.redBurst();
    this.scene.shake(0.14);
    this.sound.playDamage();
    this.callbacks.onDamage();
    this.callbacks.onMessage(`受到教条攻击，HP -${amount}。B 烟雾可隐匿并打断冲锋。`);
    if (this.growth.value.hp <= 0) {
      this.defeated = true;
      this.callbacks.onDefeat();
    }
    this.publishHud();
  }

  private beginCompletion(): void {
    if (this.completionTimer >= 0) return;
    this.completionTimer = 0;
    this.bossState = "stunned";
    this.bossWarning.visible = false;
    this.bossShield.visible = false;
    this.callbacks.onBossState(this.bossState);
    this.scene.clearFog();
    this.scene.shake(0.55);
    this.scene.redBurst(this.bossRoot.position);
    this.scene.burstAt(this.bossRoot.position, VISUAL_COLORS.goldCore, 110, 10, 1.6);
    this.spawnRing(this.bossRoot.position, VISUAL_COLORS.gold, 1.1, 13, 0.18);
    this.sound.playBreakthrough();
    this.callbacks.onMessage("混沌教条崩解。被救回的战友，与你一同走出了迷雾。");
  }

  private updateCompletion(dt: number): void {
    this.completionTimer += dt;
    const progress = Math.min(1, this.completionTimer / COMPLETION_DURATION);
    this.bossRoot.position.y = -progress * 2.2;
    this.bossRoot.rotation.z = progress * 0.32;
    this.bossRoot.scale.setScalar(1 - progress * 0.18);
    this.bossCore.rotation.y += dt * 1.8;
    for (const ally of this.allies) {
      if (ally.rescued) ally.body.position.y = Math.abs(Math.sin(this.elapsed * 5 + ally.phase)) * 0.18;
    }
    if (this.completionTimer >= COMPLETION_DURATION && !this.completed) {
      this.completed = true;
      this.bossRoot.visible = false;
      this.callbacks.onComplete();
    }
  }

  private nearestDownedAlly(radius: number): Ally | null {
    let nearest: Ally | null = null;
    let nearestDistance = radius * radius;
    for (const ally of this.allies) {
      if (ally.rescued) continue;
      const distance = this.groundDistanceSquared(ally.root.position, this.player.position);
      if (distance <= nearestDistance) {
        nearest = ally;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private bossDistance(): number {
    return Math.sqrt(this.groundDistanceSquared(this.bossRoot.position, this.player.position));
  }

  private groundDistanceSquared(a: Vector3, b: Vector3): number {
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    return dx * dx + dz * dz;
  }

  private isHidden(): boolean {
    return this.smokeRemaining > 0
      && this.groundDistanceSquared(this.smokeRoot.position, this.player.position) <= SMOKE_RADIUS * SMOKE_RADIUS;
  }

  private clampBossPosition(): void {
    this.bossRoot.position.x = Math.min(11.5, Math.max(-11.5, this.bossRoot.position.x));
    this.bossRoot.position.z = Math.min(10.5, Math.max(-10.5, this.bossRoot.position.z));
  }

  private spawnRing(position: Vector3, color: number, duration: number, maxScale: number, width: number): void {
    const root = new Group();
    root.position.set(position.x, 0.13, position.z);
    const material = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new Mesh(new RingGeometry(0.86, 0.86 + width, 48), material);
    mesh.rotation.x = -Math.PI / 2;
    root.add(mesh);
    this.effectLayer.add(root);
    const effect: TimedEffect = {
      root,
      age: 0,
      duration,
      update: () => {
        const progress = Math.min(1, effect.age / effect.duration);
        const scale = 1 + (1 - Math.pow(1 - progress, 2)) * maxScale;
        mesh.scale.setScalar(scale);
        material.opacity = (1 - progress) * 0.9;
      },
      dispose: () => {
        root.removeFromParent();
        mesh.geometry.dispose();
        material.dispose();
      },
    };
    this.effects.push(effect);
  }

  private spawnBeam(from: Vector3, to: Vector3): void {
    const root = new Group();
    const material = new MeshBasicMaterial({
      color: VISUAL_COLORS.goldCore,
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const beam = new Mesh(this.beamGeometry, material);
    const start = new Vector3(from.x, 1.35, from.z);
    const end = new Vector3(to.x, 3.3, to.z);
    const direction = end.clone().sub(start);
    const length = direction.length();
    beam.position.copy(start).add(end).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(UP, direction.normalize());
    beam.scale.set(0.075, length, 0.075);
    root.add(beam);
    this.effectLayer.add(root);
    const effect: TimedEffect = {
      root,
      age: 0,
      duration: 0.32,
      update: () => {
        material.opacity = Math.max(0, 1 - effect.age / effect.duration);
        beam.scale.x = 0.075 + effect.age * 0.18;
        beam.scale.z = beam.scale.x;
      },
      dispose: () => {
        root.removeFromParent();
        material.dispose();
      },
    };
    this.effects.push(effect);
  }

  private spawnChain(from: Vector3, to: Vector3): void {
    const root = new Group();
    const positions = new Float32Array(9 * 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3).setUsage(DynamicDrawUsage));
    const material = new LineBasicMaterial({
      color: 0x8dffe8,
      transparent: true,
      opacity: 1,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const line = new Line(geometry, material);
    line.frustumCulled = false;
    root.add(line);
    this.effectLayer.add(root);
    const start = new Vector3(from.x, 1.1, from.z);
    const end = new Vector3(to.x, 1, to.z);
    const effect: TimedEffect = {
      root,
      age: 0,
      duration: 0.55,
      update: () => {
        const progress = Math.min(1, effect.age / effect.duration);
        const visiblePoints = Math.max(2, Math.ceil(progress * 9));
        for (let point = 0; point < 9; point += 1) {
          const t = point / 8;
          const offset = point * 3;
          const jump = Math.sin(t * Math.PI) * 1.4;
          positions[offset] = start.x + (end.x - start.x) * t + (point % 2 === 0 ? 0.2 : -0.2);
          positions[offset + 1] = start.y + (end.y - start.y) * t + jump;
          positions[offset + 2] = start.z + (end.z - start.z) * t;
        }
        geometry.setDrawRange(0, visiblePoints);
        (geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
        material.opacity = 1 - progress * 0.35;
      },
      dispose: () => {
        root.removeFromParent();
        geometry.dispose();
        material.dispose();
      },
    };
    this.effects.push(effect);
  }

  private spawnInterference(): void {
    const root = new Group();
    root.position.set(this.bossRoot.position.x, 0, this.bossRoot.position.z);
    const materials: MeshBasicMaterial[] = [];
    for (let index = 0; index < 11; index += 1) {
      const material = new MeshBasicMaterial({
        color: index % 3 === 0 ? 0xffd7de : 0xff2448,
        transparent: true,
        opacity: 0.5,
        side: DoubleSide,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const strip = new Mesh(this.planeGeometry, material);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.16 + index * 0.16, (index - 5) * 3.4);
      strip.scale.set(44, 0.16 + (index % 3) * 0.1, 1);
      root.add(strip);
      materials.push(material);
    }
    this.effectLayer.add(root);
    const effect: TimedEffect = {
      root,
      age: 0,
      duration: 0.9,
      update: () => {
        const flicker = 0.35 + Math.sin(effect.age * 55) * 0.25;
        for (const material of materials) material.opacity = Math.max(0, flicker * (1 - effect.age / effect.duration));
        root.rotation.y = Math.sin(effect.age * 30) * 0.015;
      },
      dispose: () => {
        root.removeFromParent();
        for (const material of materials) material.dispose();
      },
    };
    this.effects.push(effect);
  }

  private updateEffects(dt: number): void {
    for (let index = this.effects.length - 1; index >= 0; index -= 1) {
      const effect = this.effects[index];
      if (!effect) continue;
      effect.age += dt;
      effect.update();
      if (effect.age >= effect.duration) {
        effect.dispose();
        this.effects.splice(index, 1);
      }
    }
  }

  private createHealthBar(parent: Group, y: number, width: number, material: MeshBasicMaterial): Mesh<BoxGeometry, MeshBasicMaterial> {
    const group = new Group();
    group.position.y = y;
    group.name = "health-bar";
    parent.add(group);
    this.addBox(group, this.materials.healthBack, 0, 0, 0, width + 0.16, 0.24, 0.08);
    const fill = this.addBox(group, material, 0, 0, 0.05, width, 0.14, 0.08);
    return fill;
  }

  private setBarRatio(fill: Mesh<BoxGeometry, MeshBasicMaterial>, ratio: number, width: number): void {
    const clamped = Math.min(1, Math.max(0, ratio));
    fill.scale.x = Math.max(0.001, width * clamped);
    fill.position.x = -(width * (1 - clamped)) / 2;
    fill.visible = clamped > 0;
  }

  private addBox(parent: Group, material: MeshBasicMaterial, x: number, y: number, z: number, sx: number, sy: number, sz: number): Mesh<BoxGeometry, MeshBasicMaterial> {
    const mesh = new Mesh(this.unitBox, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  }

  private publishHud(): void {
    const state = this.growth.value;
    this.callbacks.onEnergy(state.energy, state.maxEnergy);
    this.callbacks.onHealth(state.hp, state.maxHp);
    this.callbacks.onDashCooldown(this.smokeCooldown, SMOKE_COOLDOWN);
    this.callbacks.onSmoke(this.smokeRemaining);
  }

  private publishStatsIfReady(): void {
    if (this.statsTimer < 0.1) return;
    this.statsTimer = 0;
    this.publishStats();
  }

  private publishStats(): void {
    const root = this.scene.canvas.closest<HTMLElement>("[data-gameRoot], [data-game-root]");
    if (!root) return;
    let nearest: Ally | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const ally of this.allies) {
      if (ally.rescued) continue;
      const distance = this.groundDistanceSquared(ally.root.position, this.player.position);
      if (distance < nearestDistance) {
        nearest = ally;
        nearestDistance = distance;
      }
    }
    root.dataset.chapter = "4";
    root.dataset.size = this.player.root.scale.x.toFixed(3);
    root.dataset.bossHp = String(this.bossHp);
    root.dataset.bossShield = String(this.bossShieldValue);
    root.dataset.bossState = this.bossState;
    root.dataset.rescued = String(this.rescued);
    root.dataset.bossPhase = String(this.phase);
    root.dataset.rescueProgress = (this.rescueProgress / RESCUE_DURATION).toFixed(3);
    root.dataset.poisonReady = String(this.canPoison());
    root.dataset.smoke = this.smokeRemaining.toFixed(3);
    root.dataset.playerX = this.player.position.x.toFixed(3);
    root.dataset.playerZ = this.player.position.z.toFixed(3);
    root.dataset.bossX = this.bossRoot.position.x.toFixed(3);
    root.dataset.bossZ = this.bossRoot.position.z.toFixed(3);
    root.dataset.nearestAllyX = nearest?.root.position.x.toFixed(3) ?? "";
    root.dataset.nearestAllyZ = nearest?.root.position.z.toFixed(3) ?? "";
    root.dataset.hidden = String(this.isHidden());
    root.dataset.crit = String(this.lastCritDamage);
    root.dataset.critCooldown = this.critCooldown.toFixed(3);
    root.dataset.smokeCooldown = this.smokeCooldown.toFixed(3);
  }

  private clearTransientResources(): void {
    for (const effect of this.effects) effect.dispose();
    this.effects.length = 0;
    for (const wave of this.groundWaves) {
      wave.root.removeFromParent();
      wave.warning.geometry.dispose();
      wave.ring.geometry.dispose();
      wave.warningMaterial.dispose();
      wave.ringMaterial.dispose();
    }
    this.groundWaves.length = 0;
  }
}
