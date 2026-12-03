import {
  BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, Vector3,
} from "three";
import type { CombatEnemy, EquipmentSystem } from "../core/EquipmentSystem";
import type { GameScene } from "../scene/GameScene";
import type { ArenaBounds } from "../visual/EnvironmentRenderer";
import type { CompanionTarget } from "../entities/CompanionAI";
import type { MoveVector } from "../core/InputManager";

export type EnemyKind = "sand" | "puppet" | "guard" | "bug";

interface Enemy extends CombatEnemy, CompanionTarget {
  id: number;
  kind: EnemyKind;
  root: Group;
  body: Mesh;
  material: MeshStandardMaterial;
  weakPoint: Mesh;
  speed: number;
  phase: number;
  hitRemaining: number;
}

const SPEC = {
  sand: { color: 0xd07145, speed: 3.5, hp: 42, height: 1.3 },
  puppet: { color: 0xa46337, speed: 2.65, hp: 62, height: 1.65 },
  guard: { color: 0x826bb2, speed: 3.15, hp: 75, height: 1.7 },
  bug: { color: 0xb9447c, speed: 3.8, hp: 52, height: 1 },
} as const;

export class EnemyField {
  private readonly root = new Group();
  private readonly enemies: Enemy[] = [];
  private readonly defeated: Array<{ enemy: Enemy; age: number }> = [];
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly crystal = new OctahedronGeometry(1);
  private readonly eye = new MeshBasicMaterial({ color: 0xffbf87, toneMapped: false });
  private readonly weak = new MeshBasicMaterial({ color: 0xfff0ae, toneMapped: false });
  private readonly materials = Object.fromEntries(Object.entries(SPEC).map(([kind, spec]) => [
    kind, new MeshStandardMaterial({ color: spec.color, emissive: spec.color, emissiveIntensity: 0.35, roughness: 0.75 }),
  ])) as Record<EnemyKind, MeshStandardMaterial>;
  private readonly offset = new Vector3();
  private elapsed = 0;
  private nextId = 1;

  constructor(private readonly scene: GameScene, private readonly equipment: EquipmentSystem) {
    this.root.name = "enemy-field";
    scene.world.add(this.root);
  }

  spawn(kind: EnemyKind, x: number, z: number, phase: number): void {
    const spec = SPEC[kind];
    const root = new Group();
    root.position.set(x, 0, z);
    const material = this.materials[kind].clone();
    const body = new Mesh(kind === "sand" || kind === "bug" ? this.crystal : this.box, material);
    body.scale.set(kind === "guard" ? 1.3 : 1, spec.height, 0.88);
    body.position.y = spec.height * 0.72;
    root.add(body);
    for (const side of [-1, 1]) {
      const eye = new Mesh(this.box, this.eye);
      eye.scale.set(0.18, 0.12, 0.12);
      eye.position.set(side * 0.23, spec.height * 0.93, 0.39);
      const limb = new Mesh(this.box, material);
      limb.scale.set(0.28, 0.82, 0.34);
      limb.position.set(side * 0.66, spec.height * 0.52, 0);
      limb.rotation.z = side * 0.37;
      root.add(eye, limb);
    }
    const weakPoint = new Mesh(this.crystal, this.weak);
    weakPoint.scale.setScalar(0.19);
    weakPoint.position.y = spec.height * 1.48;
    weakPoint.visible = false;
    root.add(weakPoint);
    this.root.add(root);
    const enemy: Enemy = { id: this.nextId++, kind, root, position: root.position, body, material, weakPoint, phase, hp: spec.hp, speed: spec.speed,
      get x() { return root.position.x; }, get z() { return root.position.z; },
      knockback: new Vector3(), speedFactor: 1, revealed: false, hitRemaining: 0 };
    enemy.onHit = color => this.flashEnemy(enemy, color);
    this.enemies.push(enemy);
    this.scene.burstAt(new Vector3(x, 0.4, z), spec.color, 8, 2.8, 0.5);
  }

  punch(direction = this.scene.player.aimDirection, technique: "inherited" | "martial" = "inherited"): void {
    this.equipment.punch(this.enemies, direction, technique);
  }

  countNear(position: Vector3, radius: number): number {
    return this.enemies.filter(enemy => enemy.hp > 0 && enemy.position.distanceToSquared(position) < radius * radius).length;
  }

  nearest(position: Vector3): Vector3 | undefined {
    let nearest: Enemy | undefined;
    let distance = Infinity;
    for (const enemy of this.enemies) {
      const squared = enemy.position.distanceToSquared(position);
      if (enemy.hp <= 0 || squared >= distance) continue;
      nearest = enemy;
      distance = squared;
    }
    return nearest?.position;
  }

  getLivingPositions(): Vector3[] {
    return this.enemies.filter(enemy => enemy.hp > 0).map(enemy => enemy.position);
  }

  getLivingTargets(): CompanionTarget[] {
    return this.enemies.filter(enemy => enemy.hp > 0).map(enemy => ({ id: enemy.id, x: enemy.position.x, z: enemy.position.z, hp: enemy.hp }));
  }

  /** Borrowed read-only simulation view. hp=0 targets may await the next cleanup tick. */
  getCombatTargets(): readonly CompanionTarget[] { return this.enemies; }

  get livingCount(): number {
    let count = 0;
    for (const enemy of this.enemies) if (enemy.hp > 0) count++;
    return count;
  }

  hitTarget(id: number, damage: number, origin: Vector3, color: number): boolean {
    const enemy = this.enemies.find(target => target.id === id && target.hp > 0);
    if (!enemy) return false;
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.knockback.copy(enemy.position).sub(origin).setY(0).normalize().multiplyScalar(5);
    this.flashEnemy(enemy, color, origin);
    return true;
  }

  strikeLine(origin: Vector3, direction: MoveVector, length: number, halfWidth: number, damage: number): void {
    for (const enemy of this.enemies) {
      const x = enemy.position.x - origin.x, z = enemy.position.z - origin.z;
      const forward = x * direction.x + z * direction.y;
      const lateral = Math.abs(x * direction.y - z * direction.x);
      if (enemy.hp <= 0 || forward < 0 || forward > length || lateral > halfWidth) continue;
      this.hitTarget(enemy.id, damage, origin, 0x92ffb7);
    }
  }

  update(dt: number, target: (enemy: Vector3) => Vector3, range: number,
    onContact: (position: Vector3, dt: number) => void, onDeath: (position: Vector3) => void,
    bounds?: ArenaBounds): void {
    this.elapsed += dt;
    this.equipment.update(dt, this.enemies);
    for (let index = this.defeated.length - 1; index >= 0; index--) {
      const flight = this.defeated[index]!;
      flight.age += dt;
      if (flight.age >= 0.34) {
        flight.enemy.root.removeFromParent();
        flight.enemy.material.dispose();
        this.defeated.splice(index, 1);
        continue;
      }
      const progress = flight.age / 0.34;
      flight.enemy.position.addScaledVector(flight.enemy.knockback, dt * (1 - progress));
      flight.enemy.position.y = Math.sin(progress * Math.PI) * 1.1;
      flight.enemy.body.rotateZ(dt * 9);
      flight.enemy.root.scale.setScalar(1 - progress * 0.85);
      this.updateHitVisual(flight.enemy, dt);
    }
    for (let index = this.enemies.length - 1; index >= 0; index--) {
      const enemy = this.enemies[index]!;
      if (enemy.hp <= 0) {
        this.scene.burstAt(enemy.position, enemy.revealed ? 0xffcb69 : 0xf98b53, 11, 4.8, 0.5);
        onDeath(enemy.position);
        if (enemy.knockback.lengthSq() > 8) {
          enemy.weakPoint.visible = false;
          this.defeated.push({ enemy, age: 0 });
        } else {
          enemy.root.removeFromParent();
          enemy.material.dispose();
        }
        this.enemies.splice(index, 1);
        continue;
      }
      this.offset.copy(target(enemy.position)).sub(enemy.position).setY(0);
      const distance = this.offset.length();
      if (distance > range) {
        const step = Math.min(distance - range, dt * enemy.speed * enemy.speedFactor);
        enemy.position.addScaledVector(this.offset, step / distance);
      } else onContact(enemy.position, dt);
      enemy.position.addScaledVector(enemy.knockback, dt);
      enemy.position.x = Math.max(bounds?.minX ?? -22, Math.min(bounds?.maxX ?? 22, enemy.position.x));
      enemy.position.z = Math.max(bounds?.minZ ?? -22, Math.min(bounds?.maxZ ?? 22, enemy.position.z));
      enemy.knockback.multiplyScalar(Math.exp(-dt * 6.5));
      enemy.root.rotation.y = Math.atan2(this.offset.x, this.offset.z);
      this.updateHitVisual(enemy, dt);
      const recoil = enemy.hitRemaining > 0 ? -0.28 * (enemy.hitRemaining / 0.08) : 0;
      enemy.body.rotation.z = Math.sin(this.elapsed * 8 + enemy.phase) * 0.16 + recoil;
      enemy.weakPoint.visible = enemy.revealed;
      enemy.weakPoint.rotation.y += dt * 4;
    }
  }

  shatter(): void {
    for (const enemy of this.enemies) this.scene.burstAt(enemy.position, 0x9dff9a, 14, 6, 0.7);
    this.clear();
  }

  clear(): void {
    for (const enemy of this.enemies) enemy.material.dispose();
    for (const flight of this.defeated) flight.enemy.material.dispose();
    this.enemies.length = 0;
    this.defeated.length = 0;
    this.root.clear();
    this.elapsed = 0;
  }

  dispose(): void {
    this.clear();
    this.root.removeFromParent();
    this.box.dispose();
    this.crystal.dispose();
    this.eye.dispose();
    this.weak.dispose();
    for (const material of Object.values(this.materials)) material.dispose();
  }

  private flashEnemy(enemy: Enemy, color: number, origin = this.scene.player.position): void {
    enemy.hitRemaining = 0.08;
    enemy.material.color.setHex(0xffffff);
    enemy.material.emissiveIntensity = 2.2;
    const direction = this.offset.copy(enemy.position).sub(origin).setY(0);
    if (direction.lengthSq() > 0.001) enemy.knockback.addScaledVector(direction.normalize(), 1.5);
    this.scene.hitSparks(enemy.position, color, 5);
  }

  private updateHitVisual(enemy: Enemy, dt: number): void {
    enemy.hitRemaining = Math.max(0, enemy.hitRemaining - dt);
    if (enemy.hitRemaining > 0) {
      enemy.material.color.setHex(0xffffff);
      enemy.material.emissiveIntensity = 2.2;
    } else {
      enemy.material.color.setHex(SPEC[enemy.kind].color);
      enemy.material.emissiveIntensity = 0.35;
    }
  }

}
