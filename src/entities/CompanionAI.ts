import type { AllyRole } from "../utils/PixelArtGenerator";

export type CompanionState = "DOWNED" | "COMBAT_MOB" | "FOCUS_BOSS" | "CELEBRATE";
export interface GroundPoint { x: number; z: number }
export interface CompanionTarget extends GroundPoint { id: number; hp: number }
export interface DangerCircle extends GroundPoint { radius: number; seconds: number }
export interface CompanionContext {
  enemies: readonly CompanionTarget[];
  player: GroundPoint;
  boss: GroundPoint & { hp: number; shield: number };
  hazards: readonly DangerCircle[];
  allRescued: boolean;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  formationScale?: number;
}
export type CompanionAction =
  | { kind: "mob"; targetId: number; damage: number }
  | { kind: "boss"; damage: number; heal?: number; speedBoost?: number }
  | { kind: "support"; targetId?: number; damage: number; heal: number; speedBoost: number };

export const COMPANION_MAX_HP = 30;
const JOBS = {
  swordsman: { range: 2.1, speed: 4.5, damage: 29, cooldown: 0.8, shield: 8 },
  hunter: { range: 7.1, speed: 3.9, damage: 25, cooldown: 1.05, shield: 7 },
  scholar: { range: 7.8, speed: 3.5, damage: 34, cooldown: 1.3, shield: 10 },
  dancer: { range: 6.3, speed: 4, damage: 10, cooldown: 1.2, shield: 5 },
} as const;

/** Pure combat decisions. The chapter applies emitted attacks to its own targets. */
export class CompanionAI {
  state: CompanionState = "DOWNED";
  x: number;
  z: number;
  hp = 18;
  moving = false;
  evading = false;
  facing: 1 | -1 = 1;
  private cooldown = 0;
  private attackRemaining = 0;
  private boostRemaining = 0;
  private speedMultiplier = 1;
  private readonly destination: GroundPoint = { x: 0, z: 0 };

  constructor(readonly role: AllyRole, readonly index: number, position: GroundPoint) {
    this.x = position.x;
    this.z = position.z;
  }

  get attacking(): boolean { return this.attackRemaining > 0; }

  revive(): void {
    this.hp = COMPANION_MAX_HP;
    this.state = "COMBAT_MOB";
    this.cooldown = 0;
  }

  down(): void {
    this.hp = 0;
    this.state = "DOWNED";
    this.moving = this.evading = false;
    this.attackRemaining = 0;
  }

  damage(amount: number): void {
    if (this.state === "DOWNED" || this.state === "CELEBRATE") return;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp === 0) this.down();
  }

  heal(amount: number): void {
    if (this.state !== "DOWNED") this.hp = Math.min(COMPANION_MAX_HP, this.hp + amount);
  }

  boost(seconds: number, multiplier: number): void {
    this.boostRemaining = Math.max(seconds, this.boostRemaining);
    this.speedMultiplier = multiplier;
  }

  celebrate(): void {
    this.state = "CELEBRATE";
    this.attackRemaining = 0;
    this.evading = false;
  }

  reset(position: GroundPoint): void {
    this.x = position.x;
    this.z = position.z;
    this.hp = 18;
    this.state = "DOWNED";
    this.cooldown = this.attackRemaining = this.boostRemaining = 0;
    this.speedMultiplier = 1;
    this.moving = this.evading = false;
    this.facing = 1;
  }

  update(dt: number, context: CompanionContext): CompanionAction | undefined {
    this.moving = this.evading = false;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.attackRemaining = Math.max(0, this.attackRemaining - dt);
    this.boostRemaining = Math.max(0, this.boostRemaining - dt);
    if (this.state === "DOWNED") return;
    const scale = context.formationScale ?? 1;
    if (context.boss.hp <= 0) this.celebrate();
    if (this.state === "CELEBRATE") {
      this.moveTo(this.formation(context, 2.8 * scale), 7 * scale, dt, context);
      return;
    }

    const nearest = this.nearestMob(context.enemies);
    this.state = nearest && !context.allRescued ? "COMBAT_MOB" : "FOCUS_BOSS";
    const danger = context.hazards.find(circle => circle.seconds > 0 && Math.hypot(this.x - circle.x, this.z - circle.z) < circle.radius + 0.65);
    if (danger) {
      this.evading = true;
      this.moveTo(this.escapePoint(danger, context), 15, dt, context);
      return;
    }

    const job = JOBS[this.role];
    const speed = job.speed * (this.boostRemaining > 0 ? this.speedMultiplier : 1);
    if (this.state === "COMBAT_MOB" && nearest) {
      const dx = nearest.x - this.x, dz = nearest.z - this.z;
      const distance = Math.hypot(dx, dz);
      const desired = job.range * 0.88;
      if (distance > desired + 0.2) {
        this.destination.x = nearest.x - dx / distance * desired;
        this.destination.z = nearest.z - dz / distance * desired;
        this.moveTo(this.destination, speed, dt, context);
      } else if (this.role !== "swordsman" && distance < job.range * 0.48) {
        const length = Math.max(distance, 0.01);
        this.destination.x = this.x - (dx || 1) / length * 2;
        this.destination.z = this.z - dz / length * 2;
        this.moveTo(this.destination, speed, dt, context);
      }
      if (Math.abs(dx) > 0.05) this.facing = dx > 0 ? 1 : -1;
      if (Math.hypot(nearest.x - this.x, nearest.z - this.z) > job.range || this.cooldown > 0) return;
      this.cooldown = job.cooldown;
      this.attackRemaining = 0.25;
      return this.role === "dancer"
        ? { kind: "support", targetId: nearest.id, damage: job.damage, heal: 6, speedBoost: 1.25 }
        : { kind: "mob", targetId: nearest.id, damage: job.damage };
    }

    const point = this.moveTo(this.formation(context, 4.2 * scale), speed * 1.2, dt, context);
    if (Math.abs(context.boss.x - this.x) > 0.05) this.facing = context.boss.x > this.x ? 1 : -1;
    if (Math.hypot(point.x - this.x, point.z - this.z) > 1.5 || this.cooldown > 0) return;
    this.cooldown = 0.65;
    this.attackRemaining = 0.25;
    return this.role === "dancer" ? { kind: "boss", damage: job.shield, heal: 6, speedBoost: 1.25 } : { kind: "boss", damage: job.shield };
  }

  private nearestMob(enemies: readonly CompanionTarget[]): CompanionTarget | undefined {
    let nearest: CompanionTarget | undefined;
    let distance = Infinity;
    for (const enemy of enemies) {
      const squared = (enemy.x - this.x) ** 2 + (enemy.z - this.z) ** 2;
      if (enemy.hp <= 0 || squared >= distance) continue;
      nearest = enemy;
      distance = squared;
    }
    return nearest;
  }

  private formation(context: CompanionContext, radius: number): GroundPoint {
    const forward = Math.atan2(context.boss.z - context.player.z, context.boss.x - context.player.x);
    const angle = forward - Math.PI / 2 + this.index * Math.PI / 3;
    this.destination.x = context.player.x + Math.cos(angle) * radius;
    this.destination.z = context.player.z + Math.sin(angle) * radius;
    return this.destination;
  }

  private escapePoint(danger: DangerCircle, context: CompanionContext): GroundPoint {
    const { bounds } = context;
    let bestX = this.x, bestZ = this.z, score = Infinity;
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12 + this.index * Math.PI / 2;
      const x = danger.x + Math.cos(angle) * (danger.radius + 1.15), z = danger.z + Math.sin(angle) * (danger.radius + 1.15);
      if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) continue;
      let clearance = Infinity;
      for (const circle of context.hazards) clearance = Math.min(clearance, Math.hypot(x - circle.x, z - circle.z) - circle.radius);
      const cost = Math.hypot(x - this.x, z - this.z) + Math.max(0, 0.65 - clearance) * 100;
      if (cost < score) { score = cost; bestX = x; bestZ = z; }
    }
    this.destination.x = bestX;
    this.destination.z = bestZ;
    return this.destination;
  }

  private moveTo(point: GroundPoint, speed: number, dt: number, context: CompanionContext): GroundPoint {
    const { bounds } = context;
    const x = Math.max(bounds.minX, Math.min(bounds.maxX, point.x));
    const z = Math.max(bounds.minZ, Math.min(bounds.maxZ, point.z));
    this.destination.x = x;
    this.destination.z = z;
    const dx = x - this.x, dz = z - this.z, length = Math.hypot(dx, dz);
    if (length < 0.08) return this.destination;
    const step = Math.min(length, speed * dt);
    this.x += dx / length * step;
    this.z += dz / length * step;
    this.moving = step > 0;
    if (Math.abs(dx) > 0.05) this.facing = dx > 0 ? 1 : -1;
    return this.destination;
  }
}
