import {
  AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, OctahedronGeometry, RingGeometry, Vector3,
} from "three";
import type { EquipmentSystem } from "../core/EquipmentSystem";
import type { InputManager } from "../core/InputManager";
import type { PlayerGrowth } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { GameScene } from "../scene/GameScene";
import { disposeGroup } from "../visual/disposeGroup";
import { TREE_GRASS_LIMIT } from "../visual/VisualConfig";
import type { Chapter1Callbacks } from "./Chapter1System";
import { EnemyField } from "./EnemyField";
import { TREE_SOUL_TARGET } from "../core/ChapterConfig";
export { TREE_SOUL_TARGET } from "../core/ChapterConfig";

export interface Chapter2Callbacks extends Chapter1Callbacks {
  onTree: (growth: number, health: number, wave: number) => void;
}

const TREE_HEALTH = 100;
const DASH_COOLDOWN = 2;
const WAVE_SCHEDULE = [
  { start: 0.9, count: 5, interval: 2.5 },
  { start: 16, count: 5, interval: 2.4 },
  { start: 31, count: 8, interval: 2 },
] as const;

interface Soul {
  mesh: Mesh;
  origin: Vector3;
  age: number;
}

export class Chapter2System {
  private readonly root = new Group();
  private readonly tree = new Group();
  private readonly healthBillboard = new Group();
  private readonly trunk = new Mesh(new CylinderGeometry(0.11, 0.28, 2.4, 7),
    new MeshStandardMaterial({ color: 0x755139, emissive: 0x7c592f, emissiveIntensity: 0.25 }));
  private readonly healthFill = new Mesh(new BoxGeometry(1, 0.13, 0.02), new MeshBasicMaterial({ color: 0x91fb9d, depthTest: false }));
  private readonly pulse = new Mesh(new RingGeometry(0.9, 1, 48), new MeshBasicMaterial({
    color: 0xafff8c, transparent: true, opacity: 0, side: DoubleSide, blending: AdditiveBlending, depthWrite: false,
  }));
  private readonly grass = new InstancedMesh(new BoxGeometry(0.09, 0.47, 0.13),
    new MeshStandardMaterial({ color: 0xffffff, emissive: 0x2c5127, emissiveIntensity: 0.5 }), TREE_GRASS_LIMIT);
  private readonly foliageMaterials: MeshStandardMaterial[] = [];
  private readonly branches: Group[] = [];
  private readonly soulLayer = new Group();
  private readonly soulGeometry = new OctahedronGeometry(0.22);
  private readonly soulMaterial = new MeshBasicMaterial({ color: 0xacff8d, toneMapped: false });
  private readonly souls: Soul[] = Array.from({ length: TREE_SOUL_TARGET }, () => ({
    mesh: new Mesh(this.soulGeometry, this.soulMaterial), origin: new Vector3(), age: 0,
  }));
  private readonly center = new Vector3();
  private readonly spawnPoint = new Vector3();
  private readonly field: EnemyField;
  private absorbed = 0;
  private health = TREE_HEALTH;
  private elapsed = 0;
  private dashRemaining = 0;
  private attackRemaining = 0;
  private wave = 0;
  private spawned = 0;
  private pulseRemaining = 0;
  private finishRemaining = -1;
  private settled = false;

  constructor(
    private readonly scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter2Callbacks,
    private readonly equipment: EquipmentSystem,
  ) {
    this.field = new EnemyField(scene, equipment);
    for (const soul of this.souls) {
      soul.mesh.visible = false;
      this.soulLayer.add(soul.mesh);
    }
    this.root.name = "wish-tree-arena";
    this.buildTree();
    this.scene.world.add(this.root);
  }

  get fragmentCount(): number { return this.absorbed; }
  get isComplete(): boolean { return this.finishRemaining >= 0; }

  get treeHealth(): number { return this.health; }

  restoreTreeHealth(amount: number): void {
    if (!this.settled && !this.isComplete) this.health = Math.min(TREE_HEALTH, this.health + amount);
  }

  getThreatPositions(): Vector3[] {
    return this.isComplete || this.settled ? [] : this.field.getLivingPositions();
  }

  reset(): void {
    this.scene.setRevealRadius(11);
    this.field.clear();
    this.clearSouls();
    this.absorbed = 0;
    this.health = TREE_HEALTH;
    this.elapsed = 0;
    this.dashRemaining = 0;
    this.attackRemaining = 0;
    this.wave = 0;
    this.spawned = 0;
    this.pulseRemaining = 0;
    this.finishRemaining = -1;
    this.settled = false;
    this.scene.player.position.set(0, 0, 3.8);
    this.updateTree(0, true);
    this.publish();
  }

  update(dt: number): void {
    if (this.settled) return;
    this.elapsed += dt;
    this.dashRemaining = Math.max(0, this.dashRemaining - dt);
    this.attackRemaining = Math.max(0, this.attackRemaining - dt);
    this.pulseRemaining = Math.max(0, this.pulseRemaining - dt);
    this.scene.player.move(this.input.getMoveVector(), dt, 6.4);
    if (!this.isComplete) {
      this.spawnWaves();
      this.field.update(dt, () => this.center, 1.35,
        (_position, contactTime) => { this.health = Math.max(0, this.health - contactTime * 1.65); },
        position => {
          this.sendSoul(position);
          this.callbacks.onRecoveryDrop?.(position);
        }, this.scene.player.movementBounds);
      this.absorbSouls(dt);
      if (this.health <= 0 && !this.isComplete) {
        this.settled = true;
        this.callbacks.onDefeat();
      }
    } else {
      this.equipment.update(dt, []);
      this.finishRemaining = Math.max(0, this.finishRemaining - dt);
      if (this.finishRemaining === 0) {
        this.settled = true;
        this.callbacks.onComplete();
        return;
      }
    }
    this.updateTree(dt);
    this.publish();
  }

  primaryAction(): void {
    if (this.attackRemaining > 0 || this.isComplete || this.settled) return;
    this.attackRemaining = 0.62;
    this.scene.playAttack();
    this.field.punch(this.scene.player.aimDirection, "martial");
    this.sound.playHit();
  }

  secondaryAction(): void {
    if (this.dashRemaining > 0 || this.isComplete || this.settled) return;
    this.dashRemaining = DASH_COOLDOWN;
    this.scene.player.dash(this.input.getMoveVector());
    this.sound.playDash();
    this.callbacks.onDash();
  }

  dispose(): void {
    this.field.dispose();
    this.clearSouls();
    this.root.removeFromParent();
    disposeGroup(this.root);
  }

  private spawnWaves(): void {
    let previousCount = 0;
    for (const [waveIndex, schedule] of WAVE_SCHEDULE.entries()) {
      const index = this.spawned - previousCount;
      if (index < schedule.count) {
        if (this.elapsed < schedule.start + index * schedule.interval) return;
        const wave = waveIndex + 1;
        if (wave !== this.wave) {
          this.wave = wave;
          this.callbacks.onMessage(["", "第一波 · 否定风沙怪来袭", "第二波 · 套路木偶兵加入围攻", "第三波 · 守住树苗，迎接最后一轮攻势"][wave]!);
        }
        const direction = (this.spawned % 4) * Math.PI / 2;
        const spread = Math.sin(this.spawned * 2.31) * 6;
        const point = this.scene.legalSpawn(
          Math.round(Math.cos(direction)) * 17 + Math.round(Math.sin(direction)) * spread,
          Math.round(Math.sin(direction)) * 17 + Math.round(Math.cos(direction)) * spread, this.spawnPoint, 0.9);
        this.field.spawn(index % 3 === 1 || (wave === 3 && index % 2 === 0) ? "puppet" : "sand", point.x, point.z, this.spawned);
        this.spawned++;
        return;
      }
      previousCount += schedule.count;
    }
  }

  private sendSoul(position: Vector3): void {
    const soul = this.souls.find(entry => !entry.mesh.visible);
    if (!soul) return;
    soul.origin.copy(position).setY(0.9);
    soul.mesh.position.copy(soul.origin);
    soul.mesh.visible = true;
    soul.age = 0;
  }

  private absorbSouls(dt: number): void {
    for (const soul of this.souls) {
      if (!soul.mesh.visible) continue;
      soul.age += dt;
      const t = Math.min(1, soul.age / 0.72);
      soul.mesh.position.copy(soul.origin).lerp(this.center, t);
      soul.mesh.position.y = 0.9 + Math.sin(t * Math.PI) * 3.1 + t * this.tree.scale.y;
      soul.mesh.rotation.y += dt * 9;
      if (t < 1) continue;
      soul.mesh.visible = false;
      this.absorbed++;
      this.pulseRemaining = 0.66;
      this.sound.playFragment(this.absorbed - 1);
      this.scene.burstAt(new Vector3(0, this.tree.scale.y, 0), 0x9eff85, this.absorbed === TREE_SOUL_TARGET ? 85 : 13, 4.5, 0.72);
      this.callbacks.onProgress(this.absorbed, TREE_SOUL_TARGET);
      if (this.absorbed === TREE_SOUL_TARGET) {
        this.finishRemaining = 1.85;
        this.clearSouls();
        this.field.shatter();
        this.scene.zoomOutPulse();
        this.sound.playBreakthrough();
        this.callbacks.onMessage("愿望树已长成，又一片荒野有了庇护。");
        return;
      }
    }
  }

  private clearSouls(): void {
    for (const soul of this.souls) soul.mesh.visible = false;
  }

  private buildTree(): void {
    this.trunk.position.y = 1.2;
    this.tree.add(this.trunk);
    const foliage = new IcosahedronGeometry(1, 1);
    const leaves = [0xcaff8e, 0x7fe75f, 0x388f48].map(color =>
      new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.42, roughness: 0.8 }));
    this.foliageMaterials.push(...leaves);
    const branchGeometry = new CylinderGeometry(0.045, 0.13, 1, 6);
    for (let index = 0; index < 13; index++) {
      const cluster = new Group();
      const angle = index * 2.39996;
      const height = index === 0 ? 2.2 : 1 + (index % 5) * 0.3;
      const reach = index === 0 ? 0 : 0.54 + (index % 4) * 0.26;
      const tip = new Vector3(Math.cos(angle) * reach, height + 0.36, Math.sin(angle) * reach);
      if (index !== 0) {
        const branch = new Mesh(branchGeometry, this.trunk.material);
        const base = new Vector3(0, height - 0.3, 0);
        const direction = tip.clone().sub(base);
        branch.position.copy(base).lerp(tip, 0.5);
        branch.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.clone().normalize());
        branch.scale.y = direction.length();
        cluster.add(branch);
      }
      for (let leaf = 0; leaf < 3; leaf++) {
        const mesh = new Mesh(foliage, leaves[(index + leaf) % leaves.length]!);
        mesh.position.copy(tip).add(new Vector3((leaf - 1) * 0.32, leaf * 0.12, Math.sin(leaf * 2) * 0.3));
        mesh.scale.set(0.52 + leaf * 0.1, 0.4 + leaf * 0.06, 0.51);
        cluster.add(mesh);
      }
      this.tree.add(cluster);
      this.branches.push(cluster);
    }
    const transform = new Object3D();
    const tuftColors = [new Color(0xcaff8e), new Color(0x7fe75f), new Color(0x388f48)];
    for (let i = 0; i < TREE_GRASS_LIMIT; i++) {
      const angle = i * 2.39996;
      const radius = 0.55 + Math.sqrt(i / TREE_GRASS_LIMIT) * 4.3;
      transform.position.set(Math.cos(angle) * radius, 0.18, Math.sin(angle) * radius);
      transform.rotation.set(Math.cos(i) * 0.32, angle, Math.sin(i) * 0.45);
      transform.updateMatrix();
      this.grass.setMatrixAt(i, transform.matrix);
      this.grass.setColorAt(i, tuftColors[i % tuftColors.length]!);
    }
    this.grass.count = 5;
    this.grass.name = "wish-tree-grass";
    this.grass.frustumCulled = false;
    this.root.add(this.grass);
    const back = new Mesh(new BoxGeometry(1.95, 0.21, 0.02), new MeshBasicMaterial({ color: 0x153b25, depthTest: false }));
    back.renderOrder = 4;
    this.healthFill.position.z = 0.03;
    this.healthFill.renderOrder = 5;
    this.healthBillboard.add(back, this.healthFill);
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.position.y = 0.1;
    this.root.add(this.tree, this.healthBillboard, this.soulLayer, this.pulse);
  }

  private updateTree(dt: number, immediate = false): void {
    const progress = this.absorbed / TREE_SOUL_TARGET;
    const targetScale = 0.47 + progress * 2.5;
    this.tree.scale.setScalar(immediate ? targetScale : this.tree.scale.x + (targetScale - this.tree.scale.x) * (1 - Math.exp(-dt * 5.5)));
    for (const [i, branch] of this.branches.entries()) branch.visible = i <= Math.floor(progress * 12);
    this.grass.count = 5 + Math.floor(progress * (TREE_GRASS_LIMIT - 5));
    this.healthBillboard.position.y = this.tree.scale.y * 2.95 + 0.34;
    this.healthBillboard.quaternion.copy(this.scene.camera.quaternion);
    const width = 1.86 * this.health / TREE_HEALTH;
    this.healthFill.scale.x = width;
    this.healthFill.position.x = (width - 1.86) / 2;
    this.pulse.material.opacity = this.pulseRemaining * 1.15;
    this.pulse.scale.setScalar(0.55 + (0.66 - this.pulseRemaining) * (this.isComplete ? 19 : 8));
    this.trunk.material.emissiveIntensity = this.isComplete ? 1.85 : 0.23 + progress * 0.62;
    for (const leaves of this.foliageMaterials) leaves.emissiveIntensity = 0.4 + progress * 0.18 + (this.isComplete ? 0.44 : 0) + this.pulseRemaining * 0.55;
  }

  private publish(): void {
    this.callbacks.onTree(this.absorbed / TREE_SOUL_TARGET, this.health, this.wave);
    this.callbacks.onDashCooldown(this.dashRemaining, DASH_COOLDOWN);
    this.callbacks.onEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.callbacks.onHealth(this.growth.value.hp, this.growth.value.maxHp);
    const root = this.scene.canvas.closest<HTMLElement>("[data-game-root]");
    if (!root) return;
    const { x, z } = this.scene.player.position;
    const nearest = this.field.nearest(this.scene.player.position);
    root.dataset.playerX = x.toFixed(2);
    root.dataset.playerZ = z.toFixed(2);
    root.dataset.nearestEnemyX = nearest?.x.toFixed(2) ?? "";
    root.dataset.nearestEnemyZ = nearest?.z.toFixed(2) ?? "";
  }
}
