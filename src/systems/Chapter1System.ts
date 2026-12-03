import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Vector3,
} from "three";
import { CHAPTER1_FRAGMENT_TARGET } from "../core/ChapterConfig";
import type { InputManager } from "../core/InputManager";
import type { PlayerGrowth } from "../core/PlayerGrowth";
import type { SoundManager } from "../core/SoundManager";
import type { GameScene } from "../scene/GameScene";
import { FragmentVFX, type FragmentVisual } from "../visual/FragmentVFX";
import { GhostVFX, type GhostVisual } from "../visual/GhostVFX";
import { VISUAL_COLORS } from "../visual/VisualConfig";


const PULSE_COST = 12;
const DASH_COOLDOWN = 2.6;
const ARENA_LIMIT = 19;
const WAYPOINT_FRAGMENT_LIMIT = 8;

function createFragmentArrow() {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([
    0, 0, 0.39, -0.25, 0, -0.21, 0.25, 0, -0.21,
  ], 3));
  return new Mesh(geometry, new MeshBasicMaterial({
    color: 0xffcf70,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  }));
}

interface Fragment {
  visual: FragmentVisual;
  home: Vector3;
  phase: number;
  availableAt: number;
  state: "idle" | "attracting" | "collected";
}

interface Ghost {
  visual: GhostVisual;
  home: Vector3;
  phase: number;
  stun: number;
  knockback: Vector3;
}

interface Wave {
  mesh: Mesh<RingGeometry, MeshBasicMaterial>;
  age: number;
  duration: number;
  maxScale: number;
}

export interface Chapter1Callbacks {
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
  onRecoveryDrop?: (position: Vector3) => void;
}

const FRAGMENT_POSITIONS: readonly (readonly [number, number])[] = [
  [0,-3], [3,-2], [-3,-2], [1,3],
  [-7,2], [-10,4], [-11,0], [-8,-3],
  [-9,-10], [-5,-12], [-2,-10], [-6,-7],
  [6,-10], [10,-12], [12,-8], [8,-5],
  [11,7], [7,8], [3,12], [0,7],
];

const GHOST_POSITIONS: readonly (readonly [number, number])[] = [
  [5, -4], [-6, -3], [6, 6], [-7, 7], [0, -11],
];

/** Chapter I owns gameplay rules; visual modules own appearance and animation only. */
export class Chapter1System {
  private readonly fragments: Fragment[] = [];
  private readonly ghosts: Ghost[] = [];
  private readonly waves: Wave[] = [];
  private readonly waypoint = new Group();
  private readonly waypointArrow = createFragmentArrow();
  private readonly waypointHalo = new Mesh(new RingGeometry(2.37, 2.45, 64), new MeshBasicMaterial({
    color: 0xffc46a,
    transparent: true,
    opacity: 0.19,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  }));
  private readonly fragmentVfx: FragmentVFX;
  private readonly ghostVfx = new GhostVFX();
  private readonly offset = new Vector3();
  private readonly toPlayer = new Vector3();
  private readonly fragmentDirection = new Vector3();
  private readonly orbitTarget = new Vector3();
  private collected = 0;
  private dashRemaining = 0;
  private damageCooldown = 0;
  private damageRevealTimer = 0;
  private elapsed = 0;
  private statsTimer = 0;
  private completionTimer = -1;
  private finished = false;
  private defeatNotified = false;

  constructor(
    private readonly scene: GameScene,
    private readonly growth: PlayerGrowth,
    private readonly sound: SoundManager,
    private readonly input: InputManager,
    private readonly callbacks: Chapter1Callbacks,
  ) {
    this.waypointArrow.name = "fragment-waypoint";
    this.waypointArrow.renderOrder = 6;
    this.waypointHalo.rotation.x = -Math.PI / 2;
    this.waypointHalo.renderOrder = 6;
    this.waypoint.add(this.waypointArrow, this.waypointHalo);
    this.setWaypointVisible(false);
    this.scene.world.add(this.waypoint);
    this.fragmentVfx = new FragmentVFX(scene.world);
    this.createFragments();
    this.createGhosts();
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

  update(deltaTime: number): void {
    this.elapsed += deltaTime;
    this.dashRemaining = Math.max(0, this.dashRemaining - deltaTime);
    this.damageCooldown = Math.max(0, this.damageCooldown - deltaTime);
    this.damageRevealTimer = Math.max(0, this.damageRevealTimer - deltaTime);
    this.callbacks.onDashCooldown(this.dashRemaining, DASH_COOLDOWN);

    if (this.completionTimer >= 0) {
      this.completionTimer += deltaTime;
      this.updateWaves(deltaTime);
      this.updateEntityVisuals();
      if (this.completionTimer >= 2.6 && !this.finished) {
        this.finished = true;
        this.callbacks.onComplete();
      }
      return;
    }

    const axis = this.input.getMoveVector();
    this.scene.player.move(axis, deltaTime);
    this.updateFragments(deltaTime);
    this.updateFragmentWaypoint();
    this.updateGhosts(deltaTime);
    this.updateWaves(deltaTime);
    this.updateEntityVisuals();

    const baseRadius = 4.2 + this.collected * 0.19;
    this.scene.setRevealRadius(this.damageRevealTimer > 0 ? baseRadius * 0.68 : baseRadius);
    this.callbacks.onEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.callbacks.onHealth(this.growth.value.hp, this.growth.value.maxHp);
    this.statsTimer += deltaTime;
    if (this.statsTimer >= 0.1) {
      this.statsTimer = 0;
      this.publishStats();
    }
  }

  primaryAction(): void {
    if (this.completionTimer >= 0 || !this.growth.spendEnergy(PULSE_COST)) {
      if (this.growth.value.energy < PULSE_COST) this.callbacks.onMessage("能量不足，先靠近金色碎片恢复。");
      return;
    }

    this.sound.playPulse();
    this.scene.playAttack();
    this.callbacks.onPulse();
    this.spawnWave(VISUAL_COLORS.gold, 0.65, 7.5, 0.12);
    for (const fragment of this.fragments) {
      if (fragment.state === "idle" && fragment.visual.root.visible && fragment.visual.root.position.distanceTo(this.scene.player.position) <= 4.8) {
        fragment.state = "attracting";
      }
    }
    for (const ghost of this.ghosts) {
      this.offset.copy(ghost.visual.root.position).sub(this.scene.player.position);
      const distance = this.offset.length();
      if (distance <= 6.2) {
        ghost.stun = 2.2;
        if (distance > 0.01) ghost.knockback.copy(this.offset.normalize()).multiplyScalar(8);
        ghost.visual.hit(this.elapsed);
        this.scene.hitSparks(ghost.visual.root.position, 0xff547a, 5);
        this.scene.redBurst(ghost.visual.root.position);
      }
    }
  }

  secondaryAction(): void {
    if (this.completionTimer >= 0 || this.dashRemaining > 0) return;
    this.dashRemaining = DASH_COOLDOWN;
    this.sound.playDash();
    this.callbacks.onDash();
    this.scene.player.dash(this.input.getMoveVector());
    this.scene.shake(0.12);
    this.spawnWave(VISUAL_COLORS.teal, 0.35, 3.4, 0.2);
    for (const ghost of this.ghosts) {
      this.offset.copy(ghost.visual.root.position).sub(this.scene.player.position);
      if (this.offset.length() <= 3) {
        ghost.stun = 1.8;
        ghost.knockback.copy(this.offset.normalize()).multiplyScalar(11);
        ghost.visual.hit(this.elapsed);
        this.scene.hitSparks(ghost.visual.root.position, 0xff547a, 5);
        this.scene.redBurst(ghost.visual.root.position);
      }
    }
  }

  reset(): void {
    this.collected = 0;
    this.dashRemaining = 0;
    this.damageCooldown = 0;
    this.damageRevealTimer = 0;
    this.elapsed = 0;
    this.statsTimer = 0;
    this.completionTimer = -1;
    this.finished = false;
    this.defeatNotified = false;
    this.setWaypointVisible(false);
    for (const fragment of this.fragments) {
      fragment.state = "idle";
      fragment.visual.root.visible = fragment.availableAt === 0;
      fragment.visual.root.position.copy(fragment.home);
      fragment.visual.root.scale.setScalar(1);
    }
    for (const [index, ghost] of this.ghosts.entries()) {
      ghost.stun = 0;
      ghost.knockback.set(0, 0, 0);
      ghost.visual.root.position.copy(ghost.home);
      this.scene.setRedFogZone(index, ghost.home.x, ghost.home.z, 3.5, 1);
    }
    for (const wave of this.waves) {
      wave.mesh.removeFromParent();
      wave.mesh.geometry.dispose();
      wave.mesh.material.dispose();
    }
    this.waves.length = 0;
    this.callbacks.onProgress(0, CHAPTER1_FRAGMENT_TARGET);
    this.callbacks.onEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.callbacks.onHealth(this.growth.value.hp, this.growth.value.maxHp);
    this.callbacks.onDashCooldown(0, DASH_COOLDOWN);
    this.publishStats();
  }

  dispose(): void {
    for (const fragment of this.fragments) fragment.visual.dispose();
    for (const ghost of this.ghosts) ghost.visual.dispose();
    for (const wave of this.waves) {
      wave.mesh.removeFromParent();
      wave.mesh.geometry.dispose();
      wave.mesh.material.dispose();
    }
    this.waves.length = 0;
    this.fragmentVfx.dispose();
    this.ghostVfx.dispose();
    this.waypoint.removeFromParent();
    this.waypointArrow.geometry.dispose();
    this.waypointArrow.material.dispose();
    this.waypointHalo.geometry.dispose();
    this.waypointHalo.material.dispose();
  }

  private createFragments(): void {
    for (const [index, position] of FRAGMENT_POSITIONS.entries()) {
      const home = this.scene.legalSpawn(position[0], position[1], new Vector3());
      const visual = this.fragmentVfx.create(home, index * 0.71);
      this.fragments.push({
        visual,
        home: visual.root.position.clone(),
        phase: index * 0.71,
        availableAt: Math.floor(index / 4) * 10,
        state: "idle",
      });
      visual.root.visible = index < 4;
    }
  }

  private createGhosts(): void {
    for (const [index, position] of GHOST_POSITIONS.entries()) {
      const visual = this.ghostVfx.create(new Vector3(position[0], 0, position[1]), index * 1.37);
      this.scene.world.add(visual.root);
      this.ghosts.push({
        visual,
        home: visual.root.position.clone(),
        phase: index * 1.37,
        stun: 0,
        knockback: new Vector3(),
      });
      this.scene.setRedFogZone(index, position[0], position[1], 3.5, 1);
    }
  }

  private updateFragments(deltaTime: number): void {
    for (const fragment of this.fragments) {
      if (fragment.state === "collected") continue;
      if (this.elapsed < fragment.availableAt) continue;
      if (!fragment.visual.root.visible) {
        fragment.visual.root.visible = true;
        this.scene.burstAt(fragment.home, VISUAL_COLORS.gold, 6, 2, 0.5);
      }
      const distance = fragment.visual.root.position.distanceTo(this.scene.player.position);
      if (fragment.state === "idle" && distance <= 1.55) fragment.state = "attracting";
      if (fragment.state === "attracting") {
        this.fragmentDirection.copy(this.scene.player.position).sub(fragment.visual.root.position);
        const speed = Math.min(14, 4.5 + Math.max(0, 5 - distance) * 3);
        fragment.visual.root.position.addScaledVector(this.fragmentDirection.normalize(), speed * deltaTime);
        fragment.visual.root.scale.multiplyScalar(1 - deltaTime * 1.6);
        if (distance < 0.45) this.collectFragment(fragment);
      }
    }
  }

  private updateFragmentWaypoint(): void {
    if (CHAPTER1_FRAGMENT_TARGET - this.collected > WAYPOINT_FRAGMENT_LIMIT) {
      this.setWaypointVisible(false);
      return;
    }

    const nearest = this.nearestAvailableFragment();
    if (!nearest) {
      this.setWaypointVisible(false);
      return;
    }

    this.fragmentDirection.copy(nearest.visual.root.position).sub(this.scene.player.position).setY(0).normalize();
    const radius = 2.47 + Math.sin(this.elapsed * 3.8) * 0.06;
    this.waypointHalo.position.copy(this.scene.player.position).setY(0.13);
    this.waypointArrow.position.set(
      this.scene.player.position.x + this.fragmentDirection.x * radius,
      0.16,
      this.scene.player.position.z + this.fragmentDirection.z * radius,
    );
    this.waypointArrow.rotation.y = Math.atan2(this.fragmentDirection.x, this.fragmentDirection.z);
    this.waypointArrow.material.opacity = 0.48 + Math.sin(this.elapsed * 3.8) * 0.08;
    this.setWaypointVisible(true);
  }

  private setWaypointVisible(visible: boolean): void {
    this.waypoint.visible = visible;
    this.waypointArrow.visible = visible;
  }

  private collectFragment(fragment: Fragment): void {
    fragment.state = "collected";
    fragment.visual.root.visible = false;
    this.collected += 1;
    const total = this.growth.collectFragment();
    this.scene.player.setTargetScale(this.growth.value.size);
    this.scene.player.setLanternFragments(total);
    this.scene.player.flash();
    this.scene.goldBurst();
    this.sound.playFragment(this.collected - 1);
    this.spawnWave(VISUAL_COLORS.gold, 0.35, 2.8, 0.22);
    this.callbacks.onProgress(this.collected, CHAPTER1_FRAGMENT_TARGET);
    if (this.collected < CHAPTER1_FRAGMENT_TARGET) this.callbacks.onRecoveryDrop?.(fragment.home);
    this.publishStats();

    if (this.collected === CHAPTER1_FRAGMENT_TARGET) {
      this.scene.clearFog();
      this.sound.playBreakthrough();
      this.callbacks.onMessage("迷雾散去时，我才发现不必活在别人的视线里");
      this.completionTimer = 0;
      this.setWaypointVisible(false);
      this.scene.player.stop();
    } else if (this.collected === 3 || this.collected === 8) {
      this.callbacks.onMessage(this.collected === 3 ? "A · 心智净化脉冲：消耗能量，驱散红雾并吸附碎片。" : "B · 觉醒冲刺：短暂无敌，冲开追踪你的幽灵。");
    }
  }

  private updateGhosts(deltaTime: number): void {
    for (const [index, ghost] of this.ghosts.entries()) {
      ghost.stun = Math.max(0, ghost.stun - deltaTime);
      this.toPlayer.copy(this.scene.player.position).sub(ghost.visual.root.position);
      const distance = this.toPlayer.length();
      if (ghost.stun > 0) {
        ghost.visual.root.position.addScaledVector(ghost.knockback, deltaTime);
        ghost.knockback.multiplyScalar(Math.exp(-deltaTime * 5));
      } else if (distance < 10) {
        ghost.visual.root.position.addScaledVector(this.toPlayer.normalize(), deltaTime * 1.2);
      } else {
        const orbit = this.elapsed * 0.22 + ghost.phase;
        this.orbitTarget.copy(ghost.home);
        this.orbitTarget.x += Math.cos(orbit) * 1.8;
        this.orbitTarget.z += Math.sin(orbit) * 1.8;
        ghost.visual.root.position.lerp(this.orbitTarget, 1 - Math.exp(-deltaTime));
      }
      ghost.visual.root.position.x = Math.min(Math.max(ghost.visual.root.position.x, -ARENA_LIMIT), ARENA_LIMIT);
      ghost.visual.root.position.z = Math.min(Math.max(ghost.visual.root.position.z, -ARENA_LIMIT), ARENA_LIMIT);
      const threatRadius = 3.5 + Math.max(0, 5 - distance) * 0.16;
      this.scene.setRedFogZone(index, ghost.visual.root.position.x, ghost.visual.root.position.z, threatRadius, ghost.stun > 0 ? 0.25 : 1);

      if (distance < 1.25 && this.damageCooldown <= 0 && !this.scene.player.isDashing) {
        this.applyDamage();
      }
    }
  }

  private applyDamage(): void {
    this.damageCooldown = 1.15;
    this.damageRevealTimer = 1.8;
    this.growth.damage(4);
    this.growth.spendEnergy(12);
    this.scene.player.hit();
    this.scene.redBurst();
    this.scene.shake(0.08);
    this.sound.playDamage();
    this.callbacks.onDamage();
    this.callbacks.onMessage("那些评价试图重新把你吞没。用 A 驱散，或用 B 冲出去。");
    if (this.growth.value.hp <= 0 && !this.defeatNotified) {
      this.defeatNotified = true;
      this.setWaypointVisible(false);
      this.callbacks.onDefeat();
    }
  }

  private updateEntityVisuals(): void {
    for (const fragment of this.fragments) {
      fragment.visual.attracting = fragment.state === "attracting";
    }
    this.fragmentVfx.update(this.elapsed);
    for (const ghost of this.ghosts) {
      this.toPlayer.copy(this.scene.player.position).sub(ghost.visual.root.position);
      ghost.visual.update(this.elapsed, ghost.stun > 0, this.toPlayer.length(), this.toPlayer.x);
    }
  }

  private spawnWave(color: number, duration: number, maxScale: number, width: number): void {
    const mesh = new Mesh(
      new RingGeometry(0.82, 0.82 + width, 64),
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.85,
        side: 2,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(this.scene.player.position);
    mesh.position.y = 0.12;
    this.scene.world.add(mesh);
    this.waves.push({ mesh, age: 0, duration, maxScale });
  }

  private updateWaves(deltaTime: number): void {
    for (let index = this.waves.length - 1; index >= 0; index -= 1) {
      const wave = this.waves[index];
      if (!wave) continue;
      wave.age += deltaTime;
      const progress = wave.age / wave.duration;
      wave.mesh.scale.setScalar(1 + progress * wave.maxScale);
      wave.mesh.material.opacity = Math.max(0, (1 - progress) * 0.85);
      if (progress >= 1) {
        wave.mesh.removeFromParent();
        wave.mesh.geometry.dispose();
        wave.mesh.material.dispose();
        this.waves.splice(index, 1);
      }
    }
  }

  private nearestAvailableFragment(): Fragment | null {
    let nearest: Fragment | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const fragment of this.fragments) {
      if (fragment.state === "collected" || this.elapsed < fragment.availableAt) continue;
      const distance = fragment.visual.root.position.distanceToSquared(this.scene.player.position);
      if (distance < nearestDistance) {
        nearest = fragment;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  private publishStats(): void {
    const nearest = this.nearestAvailableFragment();
    const root = this.scene.canvas.closest<HTMLElement>("[data-game-root]");
    if (!root) return;
    root.dataset.chapter = "1";
    root.dataset.size = this.scene.player.root.scale.x.toFixed(3);
    root.dataset.nearestPickupX = "";
    root.dataset.nearestPickupZ = "";
    root.dataset.nutrients = "0";
    root.dataset.charge = "0";
    root.dataset.wallCracked = "false";
    root.dataset.rooted = "false";
    root.dataset.fragments = String(this.collected);
    root.dataset.playerX = this.scene.player.position.x.toFixed(3);
    root.dataset.playerZ = this.scene.player.position.z.toFixed(3);
    root.dataset.dashCooldown = this.dashRemaining.toFixed(3);
    root.dataset.nearestFragmentX = nearest?.visual.root.position.x.toFixed(3) ?? "";
    root.dataset.nearestFragmentZ = nearest?.visual.root.position.z.toFixed(3) ?? "";
  }
}
