import { IcosahedronGeometry, Mesh, MeshBasicMaterial, Vector3 } from "three";
import type { PlayerGrowth } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { GameScene } from "../scene/GameScene";

interface TreeRecovery {
  health: () => number;
  restore: (amount: number) => void;
}

const CRITICAL_THRESHOLD = 25;
const DROP_LIFETIME = 7;
const EMERGENCY_DELAY = 1.25;
const RECOVERY_COOLDOWN = 9;
const PICKUP_RADIUS = 1.1;

export class RecoverySystem {
  private readonly orb = new Mesh(new IcosahedronGeometry(0.37, 1), new MeshBasicMaterial({
    color: 0x9bffda, toneMapped: false,
  }));
  private readonly travel = new Vector3();
  private tree: TreeRecovery | undefined;
  private age = 0;
  private cooldown = 0;
  private criticalTime = 0;
  private homing = false;

  constructor(
    private readonly scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly onPickup: (health: number, energy: number, tree: number) => void,
  ) {
    this.orb.name = "recovery-orb";
    this.orb.visible = false;
    scene.world.add(this.orb);
  }

  reset(tree?: TreeRecovery): void {
    this.tree = tree;
    this.orb.visible = false;
    this.cooldown = 0;
    this.criticalTime = 0;
  }

  tryDrop(position: Vector3): void {
    if (this.cooldown > 0 || this.orb.visible) return;
    const need = this.lowestResource();
    if (need > 65 || Math.random() >= (need <= CRITICAL_THRESHOLD ? 0.6 : 0.12)) return;
    const player = this.scene.player.position;
    const close = position.distanceToSquared(player) < 36;
    this.spawn(close ? position.x : player.x, close ? position.z : player.z, need <= CRITICAL_THRESHOLD);
  }

  update(dt: number): void {
    this.cooldown = Math.max(0, this.cooldown - dt);
    const critical = this.lowestResource() <= CRITICAL_THRESHOLD;
    this.criticalTime = critical ? this.criticalTime + dt : 0;
    const player = this.scene.player.position;
    if (!this.orb.visible) {
      if (this.cooldown === 0 && this.criticalTime >= EMERGENCY_DELAY) this.spawn(player.x, player.z, true);
      else return;
    }

    this.age += dt;
    const position = this.orb.position;
    this.orb.rotation.y += dt * 3;
    position.y = 0.9 + Math.sin(this.age * 6) * 0.16;
    this.travel.copy(player).sub(position).setY(0);
    const distance = this.travel.length();
    if (distance <= PICKUP_RADIUS || (this.homing && distance <= 12 * dt)) {
      this.collect();
    } else if (this.homing) {
      position.addScaledVector(this.travel, 12 * dt / distance);
    } else if (this.age >= DROP_LIFETIME || this.criticalTime >= EMERGENCY_DELAY) {
      this.orb.visible = false;
    }
  }

  dispose(): void {
    this.orb.removeFromParent();
    this.orb.geometry.dispose();
    this.orb.material.dispose();
  }

  private lowestResource(): number {
    const { hp, maxHp, energy, maxEnergy } = this.growth.value;
    return Math.min(100 * hp / maxHp, 100 * energy / maxEnergy, this.tree?.health() ?? 100);
  }

  private spawn(x: number, z: number, homing: boolean): void {
    this.scene.legalSpawn(x, z, this.orb.position);
    this.orb.position.y = 0.9;
    this.orb.visible = true;
    this.age = 0;
    this.homing = homing;
    this.criticalTime = 0;
    this.scene.burstAt(this.orb.position, 0x9bffda, 6, 1.5, 0.5);
  }

  private collect(): void {
    const { hp, energy } = this.growth.value;
    const treeBefore = this.tree?.health() ?? 0;
    this.growth.heal(22);
    this.growth.restoreEnergy(28);
    this.tree?.restore(18);
    const after = this.growth.value;
    this.orb.visible = false;
    this.cooldown = RECOVERY_COOLDOWN;
    this.criticalTime = 0;
    this.sound.playPickup();
    this.scene.burstAt(this.orb.position, 0x9bffda, 10, 2.7, 0.55);
    this.onPickup(after.hp - hp, after.energy - energy, (this.tree?.health() ?? 0) - treeBefore);
  }
}
