import {
  AdditiveBlending, BoxGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, PointLight,
  RingGeometry, Vector3, type BufferGeometry,
} from "three";
import type { GameScene } from "../scene/GameScene";
import { disposeGroup } from "../visual/disposeGroup";
import type { MoveVector } from "./InputManager";

export const RELICS = [
  { id: "lantern", name: "破雾提灯", detail: "持续灼烧、减速 20%，照出弱点", color: "#ffd378", pixels: "....##../...#..#./..######/..#++++#/..#+##+#/..#++++#/..######/...####." },
  { id: "gauntlet", name: "十级野球拳套", detail: "A 释放金红扇形重击并击退", color: "#ff8865", pixels: "....#.../..#####./.#######/.##++###/.#+++###/..####../..++++../..####.." },
  { id: "roots", name: "不屈根系护甲", detail: "B 留下荆棘，获得 2 秒减伤", color: "#92ec99", pixels: "##....##/.######./.#+##+#./.#++++#./..####../..#++#../...##.../..#..#.." },
  { id: "defibrillator", name: "战地除颤箱", detail: "A 电击救援/毒奶注射，B 战术烟雾", color: "#8af9e8", pixels: "..####../..#..#../########/##+##+##/###++###/##+##+##/########/.######." },
] as const;

export type Relic = (typeof RELICS)[number];
export type RelicId = Relic["id"];

export interface CombatEnemy {
  position: Vector3;
  knockback: Vector3;
  hp: number;
  speedFactor: number;
  revealed: boolean;
  onHit?: (color: number) => void;
}

interface Effect {
  group: Group;
  age: number;
  duration: number;
  update: (progress: number) => void;
}

const LANTERN_RADIUS = 4.5;
const TRAIL_RADIUS = 1.3;

function glow(color: number, opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color, opacity, transparent: true, depthWrite: false, side: DoubleSide,
    blending: AdditiveBlending, toneMapped: false,
  });
}

export class EquipmentSystem {
  readonly unlocked = new Set<RelicId>();
  private readonly root = new Group();
  private readonly aura = new Group();
  private readonly auraRing = new Mesh(new RingGeometry(4.26, LANTERN_RADIUS, 72), glow(0xffb44e, 0.55));
  private readonly auraFill = new Mesh(new RingGeometry(0, LANTERN_RADIUS, 72), glow(0xff971c, 0.11));
  private readonly auraLight = new PointLight(0xffa52e, 13, 10, 1.8);
  private readonly shieldRing = new Mesh(new RingGeometry(0.98, 1.12, 32), glow(0x85ffc4, 0.8));
  private readonly effects: Effect[] = [];
  private readonly roots: Group[] = [];
  private readonly hitFeedbackCooldowns = new Map<CombatEnemy, number>();
  private readonly lastRoot = new Vector3();
  private shieldRemaining = 0;
  private trailActive = false;
  private elapsed = 0;

  constructor(private readonly scene: GameScene) {
    this.root.name = "inherited-relic-effects";
    for (const ring of [this.auraRing, this.auraFill, this.shieldRing]) ring.rotation.x = -Math.PI / 2;
    this.auraFill.position.y = -0.01;
    this.shieldRing.position.y = 0.14;
    this.auraLight.position.y = 1.7;
    this.aura.add(this.auraFill, this.auraRing, this.auraLight);
    this.root.add(this.aura, this.shieldRing);
    this.scene.world.add(this.root);
    this.clearTransient();
  }

  unlock(index: number): Relic | undefined {
    const relic = RELICS[index];
    if (!relic || this.unlocked.has(relic.id)) return;
    this.unlocked.add(relic.id);
    return relic;
  }

  reset(): void {
    this.unlocked.clear();
    this.clearTransient();
  }

  clearTransient(): void {
    for (const effect of this.effects) {
      effect.group.removeFromParent();
      disposeGroup(effect.group);
    }
    this.effects.length = 0;
    this.roots.length = 0;
    this.hitFeedbackCooldowns.clear();
    this.trailActive = false;
    this.shieldRemaining = 0;
    this.aura.visible = false;
    this.shieldRing.visible = false;
  }

  dispose(): void {
    this.clearTransient();
    this.root.removeFromParent();
    disposeGroup(this.root);
  }

  punch(enemies: readonly CombatEnemy[], direction: MoveVector, technique: "inherited" | "martial" = "inherited"): void {
    const powered = technique === "martial" || this.unlocked.has("gauntlet");
    const origin = this.scene.player.position;
    const radius = powered ? 8.8 : 5.2;
    const halfAngle = powered ? Math.PI * 0.36 : Math.PI * 0.4;
    const angle = Math.atan2(-direction.y, direction.x);
    const alignment = Math.cos(halfAngle);
    for (const enemy of enemies) {
      const x = enemy.position.x - origin.x;
      const z = enemy.position.z - origin.z;
      const distance = Math.hypot(x, z);
      if (enemy.hp <= 0 || distance > radius || (distance > 1.5 && x * direction.x + z * direction.y < distance * alignment)) continue;
      enemy.hp -= powered ? (enemy.revealed ? 105 : 88) : (enemy.revealed ? 46 : 36);
      enemy.knockback.set(x, 0, z).normalize().multiplyScalar(powered ? 19 : 9);
      enemy.onHit?.(powered ? 0xff672e : 0xffc56b);
    }

    const group = new Group();
    group.position.copy(origin).setY(0.15);
    const layers = powered
      ? [[0xff591e, 0.75, 0.69, 1], [0xffb14a, 0.95, 0.83, 0.97], [0xfff1b8, 1, 0.94, 0.98]] as const
      : [[0xffc56b, 0.8, 0.75, 1], [0xfff1b8, 0.9, 0.92, 0.97]] as const;
    const arcs = layers.map(([color, opacity, inner, outer]) => {
      const material = glow(color, opacity);
      const mesh = new Mesh(new RingGeometry(inner, outer, 40, 1, angle - halfAngle, halfAngle * 2), material);
      mesh.rotation.x = -Math.PI / 2;
      group.add(mesh);
      return { material, opacity };
    });
    this.addEffect(group, powered ? 0.46 : 0.28, (progress) => {
      group.scale.setScalar(radius * (0.24 + progress * 0.76));
      for (const arc of arcs) arc.material.opacity = arc.opacity * (1 - progress);
    });
    if (powered) this.scene.shake(0.15, 0.12);
  }

  startRootDash(): void {
    if (!this.unlocked.has("roots")) return;
    this.trailActive = true;
    this.lastRoot.copy(this.scene.player.position);
    this.spawnRoot(this.lastRoot);
  }

  reduceDamage(amount: number): number {
    return this.shieldRemaining > 0 ? Math.ceil(amount * 0.45) : amount;
  }

  update(dt: number, enemies: readonly CombatEnemy[]): void {
    this.elapsed += dt;
    const activeEnemies = new Set(enemies);
    for (const [enemy, remaining] of this.hitFeedbackCooldowns) {
      if (!activeEnemies.has(enemy) || remaining <= dt) this.hitFeedbackCooldowns.delete(enemy);
      else this.hitFeedbackCooldowns.set(enemy, remaining - dt);
    }
    const player = this.scene.player;
    const position = player.position;
    this.aura.visible = this.unlocked.has("lantern");
    this.aura.position.copy(position).setY(0.09);
    this.auraRing.material.opacity = 0.54 + Math.sin(this.elapsed * 4) * 0.12;
    this.shieldRemaining = Math.max(0, this.shieldRemaining - dt);
    if (this.trailActive) {
      if (this.lastRoot.distanceToSquared(position) > 0.64) {
        this.lastRoot.copy(position);
        this.spawnRoot(position);
      }
      if (!player.isDashing) {
        this.trailActive = false;
        this.shieldRemaining = 2;
      }
    }
    this.shieldRing.visible = this.shieldRemaining > 0;
    this.shieldRing.position.set(position.x, 0.15, position.z);
    this.shieldRing.material.opacity = Math.min(0.82, this.shieldRemaining * 2);
    for (const enemy of enemies) {
      enemy.revealed = this.aura.visible && enemy.position.distanceToSquared(position) <= LANTERN_RADIUS ** 2;
      enemy.speedFactor = enemy.revealed ? 0.8 : 1;
      if (enemy.revealed) {
        enemy.hp -= dt * 19;
        this.signalHit(enemy, 0xffb44e);
      }
      if (this.roots.some(root => root.position.distanceToSquared(enemy.position) <= TRAIL_RADIUS ** 2)) {
        enemy.hp -= dt * 24;
        this.signalHit(enemy, 0x78ec75);
      }
    }
    for (let index = this.effects.length - 1; index >= 0; index--) {
      const effect = this.effects[index]!;
      effect.age += dt;
      effect.update(Math.min(1, effect.age / effect.duration));
      if (effect.age < effect.duration) continue;
      const rootIndex = this.roots.indexOf(effect.group);
      if (rootIndex !== -1) this.roots.splice(rootIndex, 1);
      effect.group.removeFromParent();
      disposeGroup(effect.group);
      this.effects.splice(index, 1);
    }
  }

  private spawnRoot(position: Vector3): void {
    const group = new Group();
    group.position.copy(position).setY(0.13);
    const geometry: BufferGeometry = new BoxGeometry(1, 1, 1);
    const material = new MeshBasicMaterial({ color: 0x78ec75, transparent: true, depthWrite: false });
    for (let index = 0; index < 5; index++) {
      const vine = new Mesh(geometry, material);
      vine.position.set((index - 2) * 0.33, 0.12, Math.sin(index * 2) * 0.45);
      vine.scale.set(0.65, 0.12 + (index % 2) * 0.24, 0.16);
      vine.rotation.set(index * 0.35, index * 1.4, index % 2 ? 0.68 : -0.51);
      group.add(vine);
    }
    this.roots.push(group);
    this.addEffect(group, 3.6, progress => { material.opacity = Math.min(1, (1 - progress) * 4); });
  }

  private addEffect(group: Group, duration: number, update: (progress: number) => void): void {
    this.root.add(group);
    this.effects.push({ group, duration, age: 0, update });
    update(0);
  }

  private signalHit(enemy: CombatEnemy, color: number): void {
    if ((this.hitFeedbackCooldowns.get(enemy) ?? 0) > 0) return;
    this.hitFeedbackCooldowns.set(enemy, 0.12);
    enemy.onHit?.(color);
  }
}
