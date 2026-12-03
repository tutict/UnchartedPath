import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Points,
  PointsMaterial,
  Scene,
  Vector3,
} from "three";
import { VISUAL_COLORS, VISUAL_TUNING } from "./VisualConfig";

/** Fixed-size pooled particles: one draw call, no per-frame object allocation. */
export class ParticleSystem {
  private readonly max = VISUAL_TUNING.maxParticles;
  private readonly positions = new Float32Array(this.max * 3);
  private readonly colors = new Float32Array(this.max * 3);
  private readonly baseColors = new Float32Array(this.max * 3);
  private readonly velocities = new Float32Array(this.max * 3);
  private readonly life = new Float32Array(this.max);
  private readonly geometry = new BufferGeometry();
  private readonly material: PointsMaterial;
  private readonly points: Points;
  private readonly color = new Color();
  private cursor = 0;
  private highWaterMark = 0;
  private capacity: number = this.max;

  constructor(scene: Scene) {
    for (let index = 0; index < this.max; index += 1) this.positions[index * 3 + 1] = -999;
    this.geometry.setAttribute("position", new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage));
    this.geometry.setAttribute("color", new BufferAttribute(this.colors, 3).setUsage(DynamicDrawUsage));
    this.material = new PointsMaterial({
      size: 0.11,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    scene.add(this.points);
    this.reset();
  }

  reset(): void {
    this.capacity = this.max;
    this.clear();
    for (let index = 0; index < 54; index += 1) {
      const angle = index * 2.399;
      const radius = 4 + (index % 17) * 1.05;
      this.spawn(
        Math.cos(angle) * radius,
        0.35 + (index % 7) * 0.22,
        Math.sin(angle) * radius,
        VISUAL_COLORS.gold,
        1,
        0.08,
        80 + (index % 20),
      );
    }
    this.flush();
  }

  setCapacity(capacity: number): void {
    const next = Math.max(1, Math.min(this.max, capacity));
    if (next === this.capacity) return;
    this.capacity = next;
    this.clear();
  }

  private clear(): void {
    this.cursor = 0;
    this.highWaterMark = 0;
    this.geometry.setDrawRange(0, 0);
    this.life.fill(0);
    for (let index = 0; index < this.max; index += 1) this.positions[index * 3 + 1] = -999;
    this.geometry.attributes.position!.needsUpdate = true;
  }

  goldBurst(position: Vector3, count = 18): void {
    this.burst(position, VISUAL_COLORS.goldCore, count, 2.8, 0.62);
  }

  burstAt(position: Vector3, color: number, count: number, speed: number, life: number): void {
    this.burst(position, color, count, speed, life);
  }

  hitSparks(position: Vector3, color: number, count = 5): void {
    for (let index = 0; index < count; index += 1) {
      const angle = count > 1 ? index * Math.PI / (count - 1) : Math.PI / 2;
      const radius = 0.9 + (index % 2) * 0.12;
      this.spawn(
        position.x + Math.cos(angle) * radius,
        position.y,
        position.z + Math.sin(angle) * radius,
        color,
        1,
        4.4,
        0.36,
        4,
      );
    }
    this.flush();
  }

  redBurst(position: Vector3, count = 12): void {
    this.burst(position, VISUAL_COLORS.red, count, 2.1, 0.7);
  }

  dashTrail(position: Vector3): void {
    for (let index = 0; index < 3; index += 1) {
      this.spawn(
        position.x + (Math.random() - 0.5) * 0.7,
        0.5 + Math.random() * 1.1,
        position.z + (Math.random() - 0.5) * 0.7,
        index === 0 ? VISUAL_COLORS.gold : VISUAL_COLORS.teal,
        1,
        0.45,
        0.38,
      );
    }
    this.flush();
  }

  update(deltaTime: number): void {
    if (this.highWaterMark === 0) return;
    const damping = Math.exp(-deltaTime * 1.4);
    for (let index = 0; index < this.highWaterMark; index += 1) {
      if (this.life[index]! <= 0) continue;
      this.life[index] = Math.max(0, this.life[index]! - deltaTime);
      const offset = index * 3;
      this.positions[offset] = this.positions[offset]! + this.velocities[offset]! * deltaTime;
      this.positions[offset + 1] = this.positions[offset + 1]! + this.velocities[offset + 1]! * deltaTime;
      this.positions[offset + 2] = this.positions[offset + 2]! + this.velocities[offset + 2]! * deltaTime;
      this.velocities[offset] = this.velocities[offset]! * damping;
      this.velocities[offset + 2] = this.velocities[offset + 2]! * damping;
      const fade = Math.min(1, this.life[index]! / 0.28);
      this.colors[offset] = this.baseColors[offset]! * fade;
      this.colors[offset + 1] = this.baseColors[offset + 1]! * fade;
      this.colors[offset + 2] = this.baseColors[offset + 2]! * fade;
      if (this.life[index] === 0) this.positions[offset + 1] = -999;
    }
    while (this.highWaterMark > 0 && this.life[this.highWaterMark - 1]! <= 0) this.highWaterMark -= 1;
    if (this.highWaterMark === 0) this.cursor = 0;
    this.flush();
  }

  dispose(): void {
    this.points.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }

  private burst(position: Vector3, color: number, count: number, speed: number, life: number): void {
    for (let index = 0; index < Math.min(count, this.capacity); index += 1) {
      const horizontal = speed * (0.35 + Math.random() * 0.65);
      this.spawn(
        position.x,
        position.y + 0.8,
        position.z,
        color,
        1,
        horizontal,
        life * (0.7 + Math.random() * 0.5),
        (Math.random() - 0.25) * speed,
      );
    }
    this.flush();
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    color: number,
    count: number,
    speed: number,
    life: number,
    lift = 0.4,
  ): void {
    this.color.setHex(color);
    for (let n = 0; n < count; n += 1) {
      const index = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      this.highWaterMark = Math.max(this.highWaterMark, index + 1);
      const offset = index * 3;
      const angle = Math.random() * Math.PI * 2;
      this.positions[offset] = x;
      this.positions[offset + 1] = y;
      this.positions[offset + 2] = z;
      this.velocities[offset] = Math.cos(angle) * speed * (0.25 + Math.random() * 0.75);
      this.velocities[offset + 1] = lift + Math.random() * speed * 0.25;
      this.velocities[offset + 2] = Math.sin(angle) * speed * (0.25 + Math.random() * 0.75);
      this.life[index] = life;
      this.baseColors[offset] = this.color.r;
      this.baseColors[offset + 1] = this.color.g;
      this.baseColors[offset + 2] = this.color.b;
      this.colors[offset] = this.color.r;
      this.colors[offset + 1] = this.color.g;
      this.colors[offset + 2] = this.color.b;
    }
  }

  private flush(): void {
    this.geometry.setDrawRange(0, this.highWaterMark);
    this.geometry.attributes.position!.needsUpdate = true;
    this.geometry.attributes.color!.needsUpdate = true;
  }
}
