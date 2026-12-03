import {
  BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, Vector3,
} from "three";
import type { EquipmentSystem } from "../core/EquipmentSystem";
import type { InputManager } from "../core/InputManager";
import type { PlayerGrowth } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { GameScene } from "../scene/GameScene";
import { disposeGroup } from "../visual/disposeGroup";
import { FrontierTrail } from "../visual/FrontierTrail";
import type { Chapter1Callbacks } from "./Chapter1System";
import { EnemyField } from "./EnemyField";
import { WallGuide } from "../visual/WallGuide";
import { CHAPTER3_ENEMY_LIMIT, WALL_ENERGY_TARGET } from "../core/ChapterConfig";
export { WALL_ENERGY_TARGET } from "../core/ChapterConfig";

export interface Chapter3Callbacks extends Chapter1Callbacks {
  onHitStop: (seconds: number) => void;
  onWall: (hits: number) => void;
}

const WALL_DEPTHS = [-12, -14.15, -16.3] as const;
const DASH_COOLDOWN = 2.3;
const NUTRIENT_HOVER_TIME = 1;
const NUTRIENT_SPEED = 19;

export class Chapter3System {
  private readonly root = new Group();
  private readonly trail = new FrontierTrail(this.root);
  private readonly wallGuide = new WallGuide(this.root);
  private readonly wallTarget = new Vector3();
  private readonly nutrientGeometry = new OctahedronGeometry(0.26);
  private readonly nutrientMaterial = new MeshBasicMaterial({ color: 0xbbff83, toneMapped: false });
  private readonly nutrients = Array.from({ length: WALL_ENERGY_TARGET }, () => ({
    mesh: new Mesh(this.nutrientGeometry, this.nutrientMaterial), age: 0,
  }));
  private readonly spawnPoint = new Vector3();
  private pendingNutrients = 0;
  private readonly walls: Group[] = [];
  private readonly field: EnemyField;
  private energy = 0;
  private wallHits = 0;
  private elapsed = 0;
  private nextPatrol = 0.6;
  private patrol = 0;
  private dashRemaining = 0;
  private attackRemaining = 0;
  private damageRemaining = 0;
  private finishRemaining = -1;
  private settled = false;

  constructor(
    private readonly scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter3Callbacks,
    private readonly equipment: EquipmentSystem,
  ) {
    this.field = new EnemyField(scene, equipment);
    for (const orb of this.nutrients) {
      orb.mesh.visible = false;
      this.root.add(orb.mesh);
    }
    this.root.name = "reality-wall";
    this.buildWall();
    scene.world.add(this.root);
  }

  get fragmentCount(): number { return this.energy; }
  get isComplete(): boolean { return this.wallHits === WALL_DEPTHS.length; }

  reset(): void {
    this.field.clear();
    this.wallGuide.hide();
    this.energy = 0;
    this.pendingNutrients = 0;
    for (const orb of this.nutrients) orb.mesh.visible = false;
    this.wallHits = 0;
    this.elapsed = 0;
    this.nextPatrol = 0.6;
    this.patrol = 0;
    this.dashRemaining = 0;
    this.attackRemaining = 0;
    this.damageRemaining = 0;
    this.finishRemaining = -1;
    this.settled = false;
    this.scene.player.position.set(0, 0, 7);
    this.trail.reset(this.scene.player.position);
    this.scene.player.setMovementBounds(WALL_DEPTHS[0] + 1.4, 19);
    for (const wall of this.walls) wall.visible = true;
    this.callbacks.onProgress(0, WALL_ENERGY_TARGET);
    this.callbacks.onWall(0);
    this.scene.setRevealRadius(11);
    this.publish();
  }

  update(dt: number): void {
    if (this.settled) return;
    this.elapsed += dt;
    this.dashRemaining = Math.max(0, this.dashRemaining - dt);
    this.attackRemaining = Math.max(0, this.attackRemaining - dt);
    this.damageRemaining = Math.max(0, this.damageRemaining - dt);
    if (this.isComplete) {
      this.equipment.update(dt, []);
      this.trail.update(dt, this.scene.player.position, false);
      this.finishRemaining -= dt;
      if (this.finishRemaining <= 0) {
        this.settled = true;
        this.callbacks.onComplete();
      }
      return;
    }
    const player = this.scene.player;
    const wind = 0.9 + Math.sin(this.elapsed * 2) * 0.5;
    player.move(this.input.getMoveVector(), dt, 6.35);
    if (!player.isDashing) player.position.z = Math.min(19, player.position.z + dt * wind);
    if (this.energy < WALL_ENERGY_TARGET && this.elapsed >= this.nextPatrol && this.field.livingCount < CHAPTER3_ENEMY_LIMIT) this.spawnPatrol();
    this.field.update(dt, () => player.position, 0.8, () => this.damagePlayer(), position => {
      this.dropNutrient(position);
      this.callbacks.onRecoveryDrop?.(position);
    }, player.movementBounds);
    this.updateNutrients(dt);
    this.trail.update(dt, player.position);
    this.wallGuide.update(player.position, this.scene.camera, this.elapsed);
    this.publish();
  }

  primaryAction(): void {
    if (this.attackRemaining > 0 || this.settled || this.isComplete) return;
    this.attackRemaining = 0.66;
    const player = this.scene.player;
    const wall = WALL_DEPTHS[this.wallHits]!;
    const nearWall = Math.abs(player.position.x) < 15.3 && player.position.z - wall <= 4.15;
    const direction = nearWall && this.energy >= WALL_ENERGY_TARGET ? { x: 0, y: -1 } : player.aimDirection;
    this.scene.playAttack("primary", direction);
    this.field.punch(direction);
    this.field.strikeLine(player.position, direction, 9.5, 0.85, 28);
    this.scene.shake(0.1, 0.1);
    this.sound.playHit();
    if (nearWall && this.energy >= WALL_ENERGY_TARGET) this.breakWall();
  }

  secondaryAction(): void {
    if (this.dashRemaining > 0 || this.settled || this.isComplete) return;
    this.dashRemaining = DASH_COOLDOWN;
    this.scene.player.dash(this.input.getMoveVector());
    this.sound.playDash();
    this.callbacks.onDash();
  }

  dispose(): void {
    this.field.dispose();
    this.wallGuide.dispose();
    this.root.removeFromParent();
    disposeGroup(this.root);
    this.scene.player.setMovementBounds(-19, 19);
  }

  private spawnPatrol(): void {
    const placements = [[0, -11], [17, -5], [-17, -3], [5, 17], [-7, -10], [-17, 9]] as const;
    const [x, z] = placements[this.patrol % placements.length]!;
    const count = Math.min(2, CHAPTER3_ENEMY_LIMIT - this.field.livingCount);
    for (let i = 0; i < count; i++) {
      const offset = i === 0 ? -1 : 1;
      const point = this.scene.legalSpawn(x + offset * 1.4, z, this.spawnPoint, 0.85);
      this.field.spawn("guard", point.x, point.z, this.patrol + offset);
    }
    this.patrol++;
    this.nextPatrol = this.elapsed + (this.patrol < 12 ? 4.15 : 4.5);
  }

  private dropNutrient(position: Vector3): void {
    if (this.energy + this.pendingNutrients >= WALL_ENERGY_TARGET) return;
    const orb = this.nutrients.find(orb => !orb.mesh.visible)!;
    this.scene.legalSpawn(position.x, position.z, orb.mesh.position);
    orb.mesh.position.y = 0.85;
    orb.mesh.visible = true;
    orb.age = 0;
    this.pendingNutrients++;
  }

  private updateNutrients(dt: number): void {
    if (this.pendingNutrients === 0) return;
    const player = this.scene.player.position;
    for (const orb of this.nutrients) {
      if (!orb.mesh.visible) continue;
      orb.age += dt;
      orb.mesh.rotation.y += dt * 5;
      const position = orb.mesh.position;
      position.y = 0.85 + Math.sin(orb.age * 7) * 0.13;
      const dx = player.x - position.x, dz = player.z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 3.5 && orb.age < NUTRIENT_HOVER_TIME) continue;
      const travel = NUTRIENT_SPEED * dt;
      if (distance <= travel + 0.7) {
        orb.mesh.visible = false;
        this.pendingNutrients--;
        this.chargeWall(position);
      } else {
        position.x += dx * travel / distance;
        position.z += dz * travel / distance;
      }
    }
  }

  private chargeWall(position: Vector3): void {
    if (this.energy === WALL_ENERGY_TARGET) return;
    this.energy++;
    this.callbacks.onProgress(this.energy, WALL_ENERGY_TARGET);
    this.scene.burstAt(position, 0xffd888, 8, 3, 0.4);
    if (this.energy === WALL_ENERGY_TARGET) {
      this.field.shatter();
      this.showWallGuide();
      this.sound.playStageUp();
      this.callbacks.onMessage("破壁能量已满！沿金色箭头前往北侧光圈：右键/B 冲刺靠近，左键/A 重击破壁。");
    }
  }

  private breakWall(): void {
    const wall = this.walls[this.wallHits]!;
    wall.visible = false;
    for (const stone of wall.children) {
      this.scene.burstAt(stone.position.clone().add(wall.position), 0xcf91ff, 5, 8.5, 1.1);
    }
    this.wallHits++;
    this.callbacks.onWall(this.wallHits);
    this.callbacks.onHitStop(0.1);
    this.sound.playBreakthrough();
    this.scene.shake(0.45, 0.3);
    this.scene.player.flash();
    this.scene.player.setMovementBounds((WALL_DEPTHS[this.wallHits] ?? -20.4) + 1.4, 19);
    this.showWallGuide();
    if (this.isComplete) {
      this.finishRemaining = 1.45;
      this.field.shatter();
      this.callbacks.onMessage("现实高墙已破 · 路从这里向前延伸。");
    } else this.callbacks.onMessage(`高墙碎裂 ${this.wallHits}/3 · 跟随金色箭头前往下一处破壁点，左键/A 重击。`);
  }

  private showWallGuide(): void {
    if (this.isComplete) { this.wallGuide.hide(); return; }
    this.wallGuide.show(this.wallHits, this.wallTarget.set(0, 0.09, WALL_DEPTHS[this.wallHits]! + 2.4));
    this.wallGuide.update(this.scene.player.position, this.scene.camera, this.elapsed);
  }

  private damagePlayer(): void {
    if (this.damageRemaining > 0 || this.scene.player.isInvulnerable || this.settled) return;
    this.damageRemaining = 1.35;
    this.growth.damage(5);
    this.scene.player.hit();
    this.sound.playDamage();
    this.callbacks.onDamage();
    if (this.growth.value.hp <= 0) {
      this.settled = true;
      this.callbacks.onDefeat();
    }
  }

  private buildWall(): void {
    const stoneGeometry = new BoxGeometry(1, 1, 1);
    const crystalGeometry = new OctahedronGeometry(1);
    const stone = new MeshStandardMaterial({ color: 0x4e465f, roughness: 0.88, metalness: 0.12 });
    const seam = new MeshBasicMaterial({ color: 0xe1a3fc, toneMapped: false });
    for (const [layer, depth] of WALL_DEPTHS.entries()) {
      const group = new Group();
      group.position.z = depth;
      for (let row = 0; row < 3; row++) for (let column = -5; column <= 5; column++) {
        const x = column * 2.85 + Math.sin(row * 1.57) * 0.32;
        const y = 0.62 + row * 1.28;
        const block = new Mesh(stoneGeometry, stone);
        block.position.set(x, y, Math.sin(column * 4) * 0.19);
        block.scale.set(2.68, 1.19, 1.12);
        block.rotation.z = Math.sin(column + row * 3) * 0.042;
        group.add(block);
        if ((column + row) % 2 === 0) {
          const rune = new Mesh(crystalGeometry, seam);
          rune.position.set(x, y, 0.61 + block.position.z);
          rune.scale.set(0.13 + row * 0.04, 0.37, 0.1);
          rune.rotation.z = Math.PI / 5;
          group.add(rune);
        }
      }
      group.scale.y = 1 + layer * 0.12;
      this.root.add(group);
      this.walls.push(group);
    }
  }

  private publish(): void {
    this.callbacks.onHealth(this.growth.value.hp, this.growth.value.maxHp);
    this.callbacks.onEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.callbacks.onDashCooldown(this.dashRemaining, DASH_COOLDOWN);
    const root = this.scene.canvas.closest<HTMLElement>("[data-game-root]");
    if (!root) return;
    const { x, z } = this.scene.player.position;
    const nearest = this.field.nearest(this.scene.player.position);
    root.dataset.playerX = x.toFixed(2);
    root.dataset.playerZ = z.toFixed(2);
    root.dataset.wallEnergy = String(this.energy);
    root.dataset.wallHits = String(this.wallHits);
    root.dataset.wallZ = String(WALL_DEPTHS[this.wallHits] ?? "");
    root.dataset.nearestEnemyX = nearest?.x.toFixed(2) ?? "";
    root.dataset.nearestEnemyZ = nearest?.z.toFixed(2) ?? "";
  }
}
