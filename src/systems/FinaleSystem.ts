import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Texture,
  Vector3,
} from "three";
import type { GameScene } from "../scene/GameScene";
import type { SoundManager } from "../core/SoundManager";
import { VISUAL_COLORS, VISUAL_TUNING } from "../visual/VisualConfig";

const DURATION = 5.8;
const TREE_COUNT = 18;
const AMBIENT_COUNT = 80;
const FIST_COUNT = 72;
const GATHER_COUNT = 84;

/** The parent GameScene will add "finale" to its public theme union. */
interface FinaleScene {
  readonly camera: PerspectiveCamera;
  readonly world: Group;
  readonly player: GameScene["player"];
  setTheme(theme: "ruins" | "dojo" | "desert" | "finale"): void;
  clearFog(): void;
  burstAt(position: Vector3, color: number, count: number, speed: number, life: number): void;
}

interface Teammate {
  readonly sprite: Sprite;
  readonly halo: Sprite;
  readonly angle: number;
  readonly phase: number;
  readonly start: Vector3;
}

interface TreeSeed {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly delay: number;
  readonly rotation: number;
}

const CHEER_A = [
  "................", "......kkkk......", ".....kddddk.....", ".....kffffk.....",
  "......kkkk......", "..c...bbbb...c..", ".ccc.bbbbbb.ccc.", ".ccccbbbbbbcccc.",
  "..cc.bbbbbb.cc..", ".....bbbbbb.....", ".....bb..bb.....", "....bbb..bbb....",
  "....kk....kk....", "...kkk....kkk...", "................", "................",
];

const CHEER_B = [
  "................", "......kkkk......", ".....kddddk.....", ".....kffffk.....",
  "......kkkk......", ".c...bbbbbb...c.", "ccc.bbbbbbbb.ccc", "ccccbbbbbbbbcccc",
  ".cc.bbbbbbbb.cc.", ".....bbbbbb.....", "....bbb..bbb....", "...bbb....bbb...",
  "...kk......kk...", "..kkk......kkk..", "................", "................",
];

const PIXEL_PALETTE: Readonly<Record<string, string>> = {
  k: "#18222d",
  d: "#e8b77a",
  f: "#fff1bd",
  b: "#2dd4bf",
  c: "#fbbf24",
};

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

function seeded(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

export class FinaleSystem {
  private readonly scene: FinaleScene;
  private readonly root = new Group();
  private readonly geometries = new Set<BufferGeometry>();
  private readonly materials = new Set<Material>();
  private readonly textures = new Set<Texture>();
  private readonly center = new Vector3();
  private readonly initialCameraPosition = new Vector3();
  private readonly initialCameraQuaternion = new Quaternion();
  private readonly targetCameraPosition = new Vector3();
  private readonly initialCameraLook = new Vector3();
  private readonly targetCameraLook = new Vector3();
  private readonly cameraLook = new Vector3();
  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private readonly teammates: Teammate[] = [];
  private readonly treeSeeds: TreeSeed[] = [];
  private readonly cheerTextures: CanvasTexture[] = [];
  private readonly ambientPositions = new Float32Array(AMBIENT_COUNT * 3);
  private readonly ambientSeeds = new Float32Array(AMBIENT_COUNT * 4);
  private readonly ambientColors = new Float32Array(AMBIENT_COUNT * 3);
  private readonly fistPositions = new Float32Array(FIST_COUNT * 3);
  private readonly fistColors = new Float32Array(FIST_COUNT * 3);
  private readonly gatherPositions = new Float32Array(GATHER_COUNT * 3);
  private readonly gatherSeeds = new Float32Array(GATHER_COUNT * 4);
  private readonly gatherColors = new Float32Array(GATHER_COUNT * 3);
  private readonly ambientGeometry = this.trackGeometry(new BufferGeometry());
  private readonly fistGeometry = this.trackGeometry(new BufferGeometry());
  private readonly gatherGeometry = this.trackGeometry(new BufferGeometry());
  private readonly ambientMaterial: PointsMaterial;
  private readonly fistMaterial: PointsMaterial;
  private readonly gatherMaterial: PointsMaterial;
  private readonly ambientPoints: Points<BufferGeometry, PointsMaterial>;
  private readonly fistPoints: Points<BufferGeometry, PointsMaterial>;
  private readonly gatherPoints: Points<BufferGeometry, PointsMaterial>;
  private readonly boundaryMaterial: MeshBasicMaterial;
  private readonly boundary: InstancedMesh<RingGeometry, MeshBasicMaterial>;
  private readonly trunkMaterial: MeshStandardMaterial;
  private readonly leafMaterial: MeshStandardMaterial;
  private readonly trunks: InstancedMesh<CylinderGeometry, MeshStandardMaterial>;
  private readonly leaves: InstancedMesh<IcosahedronGeometry, MeshStandardMaterial>;
  private readonly roadMaterial: MeshBasicMaterial;
  private readonly road: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly haloMaterial: SpriteMaterial;
  private onComplete: (() => void) | null;
  private onProgress: ((seconds: number) => void) | null;
  private elapsed = 0;
  private playerScale = 1;
  private completed = false;
  private disposed = false;
  private locksPlayed = 0;
  private worldRevealed = false;

  constructor(scene: GameScene, onComplete: () => void, onProgress: (seconds: number) => void,
    private readonly sound: SoundManager, private readonly allyPositions: readonly Vector3[]) {
    this.scene = scene as unknown as FinaleScene;
    this.onComplete = onComplete;
    this.onProgress = onProgress;
    this.scene.player.root.getWorldPosition(this.center);
    this.center.y = 0;
    this.playerScale = Math.min(2, Math.max(1, this.scene.player.root.scale.x));
    this.initialCameraPosition.copy(this.scene.camera.position);
    this.initialCameraQuaternion.copy(this.scene.camera.quaternion);
    this.targetCameraPosition.set(this.center.x, 23 * this.playerScale, this.center.z + 27 * this.playerScale);
    this.targetCameraLook.set(this.center.x, 0, this.center.z - 7 * this.playerScale);
    this.initialCameraLook.copy(this.center);
    this.initialCameraLook.y = 0.8 * this.playerScale;
    this.cameraLook.copy(this.initialCameraLook);
    this.root.name = "finale";
    this.scene.world.add(this.root);

    this.sound.playFinaleResonance();
    this.scene.burstAt(this.center, VISUAL_COLORS.goldCore, 44, 4.2, 1.3);
    this.scene.burstAt(this.center, VISUAL_COLORS.teal, 32, 3.1, 1.1);

    this.boundaryMaterial = this.trackMaterial(new MeshBasicMaterial({
      color: 0x8ce8dc,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.boundary = new InstancedMesh(
      this.trackGeometry(new RingGeometry(0.92, 1, 12, 1, 0, Math.PI * 2 / 48 * 0.7)),
      this.boundaryMaterial,
      48,
    );
    this.boundary.name = "finale-fog-boundary";
    this.buildBoundary();
    this.root.add(this.boundary);

    this.trunkMaterial = this.trackMaterial(new MeshStandardMaterial({
      color: 0x8c6543,
      emissive: 0x5b351c,
      emissiveIntensity: 0.45,
      roughness: 1,
    }));
    this.leafMaterial = this.trackMaterial(new MeshStandardMaterial({
      color: 0x54c77b,
      emissive: 0x1d8b63,
      emissiveIntensity: 0.7,
      roughness: 0.85,
      flatShading: true,
    }));
    this.trunks = new InstancedMesh(
      this.trackGeometry(new CylinderGeometry(0.09, 0.14, 0.9, 5)),
      this.trunkMaterial,
      TREE_COUNT,
    );
    this.leaves = new InstancedMesh(
      this.trackGeometry(new IcosahedronGeometry(0.78, 0)),
      this.leafMaterial,
      TREE_COUNT,
    );
    this.trunks.name = "finale-saplings-trunks";
    this.leaves.name = "finale-saplings-leaves";
    this.buildTrees();
    this.root.add(this.trunks, this.leaves);

    const haloTexture = this.createHaloTexture();
    this.haloMaterial = this.trackMaterial(new SpriteMaterial({
      map: haloTexture,
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.buildTeammates();

    const roadTexture = this.createRoadTexture();
    this.roadMaterial = this.trackMaterial(new MeshBasicMaterial({
      map: roadTexture,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.road = new Mesh(this.trackGeometry(new PlaneGeometry(7, 34)), this.roadMaterial);
    this.road.name = "finale-road";
    this.road.rotation.x = -Math.PI / 2;
    this.road.renderOrder = 2;
    this.root.add(this.road);

    this.ambientMaterial = this.trackMaterial(new PointsMaterial({
      size: 0.8,
      map: this.createFeatherTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.fistMaterial = this.trackMaterial(new PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.gatherMaterial = this.trackMaterial(new PointsMaterial({
      size: 0.18,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.ambientPoints = new Points(this.ambientGeometry, this.ambientMaterial);
    this.fistPoints = new Points(this.fistGeometry, this.fistMaterial);
    this.gatherPoints = new Points(this.gatherGeometry, this.gatherMaterial);
    this.ambientPoints.name = "finale-light-feathers";
    this.fistPoints.name = "finale-golden-intent";
    this.gatherPoints.name = "finale-converging-light";
    for (const points of [this.ambientPoints, this.fistPoints, this.gatherPoints]) {
      points.frustumCulled = false;
      points.renderOrder = 4;
      this.root.add(points);
    }
    this.seedParticles();
    this.updateVisuals(0);
    this.onProgress?.(0);
  }

  update(deltaTime: number): void {
    if (this.disposed || this.completed) return;
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) return;
    this.elapsed = Math.min(DURATION, this.elapsed + deltaTime);
    while (this.locksPlayed < 3 && this.elapsed >= [1.2, 1.8, 2.4][this.locksPlayed]!) {
      this.sound.playMemoryLock(this.locksPlayed++);
    }
    if (this.elapsed >= 2.6 && !this.worldRevealed) {
      this.worldRevealed = true;
      this.scene.setTheme("finale");
      this.scene.clearFog();
    }
    this.updateVisuals(this.elapsed);
    this.onProgress?.(this.elapsed);
    if (this.elapsed < DURATION) return;

    this.completed = true;
    const callback = this.onComplete;
    this.onComplete = null;
    this.onProgress = null;
    callback?.();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onComplete = null;
    this.onProgress = null;
    this.root.removeFromParent();
    this.root.clear();
    this.boundary.dispose();
    this.trunks.dispose();
    this.leaves.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
    this.teammates.length = 0;
    this.treeSeeds.length = 0;
    this.cheerTextures.length = 0;
    this.scene.camera.position.copy(this.initialCameraPosition);
    this.scene.camera.quaternion.copy(this.initialCameraQuaternion);
  }

  private updateVisuals(time: number): void {
    this.root.visible = time >= 2.6;
    const sceneTime = Math.max(0, time - 2.6);
    const playerPosition = this.scene.player.root.getWorldPosition(this.center);
    this.center.y = 0;
    const reveal = smoothstep(sceneTime / 0.65);
    const roadReveal = smoothstep(sceneTime / 1.5);
    const cheerReveal = smoothstep(sceneTime / 0.25);
    this.boundaryMaterial.opacity = reveal * (0.48 + Math.sin(time * 2.4) * 0.08);
    this.boundary.scale.setScalar(0.97 + reveal * 0.03);
    this.updateTrees(sceneTime);
    this.updateTeammates(sceneTime, cheerReveal);
    this.updateAmbient(sceneTime, reveal);
    this.updateFistIntent(sceneTime, reveal);
    this.updateGather(sceneTime, roadReveal);
    this.roadMaterial.opacity = roadReveal * 0.82;
    this.road.scale.y = Math.max(0.001, roadReveal);
    this.road.position.set(playerPosition.x, 0.035, playerPosition.z - 17 * roadReveal);
    this.haloMaterial.opacity = cheerReveal * (0.28 + Math.sin(time * 5) * 0.05);

    const cameraProgress = smoothstep(sceneTime / 2);
    this.scene.camera.position.lerpVectors(this.initialCameraPosition, this.targetCameraPosition, cameraProgress);
    this.cameraLook.lerpVectors(this.initialCameraLook, this.targetCameraLook, cameraProgress);
    this.scene.camera.lookAt(this.cameraLook);
  }

  private buildBoundary(): void {
    for (let index = 0; index < 48; index += 1) {
      const angle = index / 48 * Math.PI * 2;
      const radius = VISUAL_TUNING.arenaRadius + 0.7 + seeded(index + 9) * 0.8;
      this.dummy.position.set(this.center.x + Math.cos(angle) * radius, 0.045, this.center.z + Math.sin(angle) * radius);
      this.dummy.rotation.set(-Math.PI / 2, 0, angle);
      this.dummy.scale.set(1.4 + seeded(index + 41) * 0.5, 0.22 + seeded(index + 71) * 0.13, 1);
      this.dummy.updateMatrix();
      this.boundary.setMatrixAt(index, this.dummy.matrix);
    }
    this.boundary.instanceMatrix.needsUpdate = true;
  }

  private buildTrees(): void {
    for (let index = 0; index < TREE_COUNT; index += 1) {
      const angle = index * 2.39996 + seeded(index + 3) * 0.45;
      const radius = 6.5 + Math.sqrt(seeded(index + 17)) * 11.5;
      this.treeSeeds.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        scale: 0.75 + seeded(index + 29) * 0.65,
        delay: 0.35 + seeded(index + 47) * 1.15,
        rotation: seeded(index + 61) * Math.PI * 2,
      });
      this.color.setHex(index % 3 === 0 ? 0x83e39a : index % 3 === 1 ? 0x3fcf87 : 0x65d9a1);
      this.leaves.setColorAt(index, this.color);
    }
    if (this.leaves.instanceColor) this.leaves.instanceColor.needsUpdate = true;
  }

  private updateTrees(time: number): void {
    for (let index = 0; index < TREE_COUNT; index += 1) {
      const seed = this.treeSeeds[index];
      if (!seed) continue;
      const growth = smoothstep((time - seed.delay) / 1.05);
      const overshoot = 1 + Math.sin(growth * Math.PI) * 0.12;
      const size = Math.max(0.001, growth * overshoot) * seed.scale * this.playerScale;
      this.dummy.position.set(this.center.x + seed.x, 0.45 * size, this.center.z + seed.z);
      this.dummy.rotation.set(0, seed.rotation, 0);
      this.dummy.scale.set(size, size, size);
      this.dummy.updateMatrix();
      this.trunks.setMatrixAt(index, this.dummy.matrix);
      this.dummy.position.y = (1.18 + Math.sin(time * 2.2 + index) * 0.035) * size;
      this.dummy.rotation.set(0, seed.rotation + time * 0.08, 0);
      this.dummy.scale.set(size, size * 1.08, size);
      this.dummy.updateMatrix();
      this.leaves.setMatrixAt(index, this.dummy.matrix);
    }
    this.trunks.instanceMatrix.needsUpdate = true;
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  private buildTeammates(): void {
    this.cheerTextures.push(this.createPixelTexture(CHEER_A), this.createPixelTexture(CHEER_B));
    for (let index = 0; index < 4; index += 1) {
      const material = this.trackMaterial(new SpriteMaterial({
        map: this.cheerTextures[index % 2] ?? null,
        color: index % 2 === 0 ? 0xfff0ae : 0xa8ffe6,
        transparent: true,
        opacity: 0,
        alphaTest: 0.05,
        depthWrite: false,
        toneMapped: false,
      }));
      const sprite = new Sprite(material);
      const halo = new Sprite(this.haloMaterial);
      halo.scale.set(4.4 * this.playerScale, 4.4 * this.playerScale, 1);
      sprite.scale.set(3.2 * this.playerScale, 3.2 * this.playerScale, 1);
      this.root.add(halo, sprite);
      this.teammates.push({
        sprite,
        halo,
        angle: Math.PI / 4 + index * Math.PI / 2,
        phase: index * 1.7,
        start: this.allyPositions[index]!.clone(),
      });
    }
  }

  private updateTeammates(time: number, reveal: number): void {
    const frame = Math.floor(time * 7) % 2;
    for (let index = 0; index < this.teammates.length; index += 1) {
      const mate = this.teammates[index];
      if (!mate) continue;
      const bounce = Math.abs(Math.sin(time * 6.5 + mate.phase)) * 0.42 * reveal;
      const radius = 3.35 * this.playerScale;
      const gather = smoothstep(time / 1.8);
      const x = mate.start.x + (this.center.x + Math.cos(mate.angle) * radius - mate.start.x) * gather;
      const z = mate.start.z + (this.center.z + Math.sin(mate.angle) * radius - mate.start.z) * gather;
      mate.sprite.position.set(x, (1.65 + bounce) * this.playerScale, z);
      mate.sprite.material.opacity = reveal;
      mate.sprite.material.map = this.cheerTextures[frame] ?? this.cheerTextures[0] ?? null;
      mate.sprite.material.rotation = Math.sin(time * 4 + mate.phase) * 0.08;
      mate.halo.position.set(x, 1.3 * this.playerScale, z);
    }
  }

  private seedParticles(): void {
    for (let index = 0; index < AMBIENT_COUNT; index += 1) {
      const offset = index * 4;
      this.ambientSeeds[offset] = seeded(index + 101);
      this.ambientSeeds[offset + 1] = seeded(index + 203) * Math.PI * 2;
      this.ambientSeeds[offset + 2] = seeded(index + 307);
      this.ambientSeeds[offset + 3] = 0.25 + seeded(index + 409) * 0.6;
      this.writeColor(this.ambientColors, index, index % 3 === 0 ? 0xc4fff0 : index % 3 === 1 ? 0xfff1b8 : 0xffffff, 0.9);
    }
    for (let index = 0; index < FIST_COUNT; index += 1) {
      this.writeColor(this.fistColors, index, index % 4 === 0 ? VISUAL_COLORS.goldCore : VISUAL_COLORS.gold, 0.7 + seeded(index + 601) * 0.3);
    }
    for (let index = 0; index < GATHER_COUNT; index += 1) {
      this.gatherSeeds[index * 4] = seeded(index + 701);
      this.gatherSeeds[index * 4 + 1] = seeded(index + 809) * Math.PI * 2;
      this.gatherSeeds[index * 4 + 2] = 4 + seeded(index + 907) * 15;
      this.gatherSeeds[index * 4 + 3] = (seeded(index + 1009) - 0.5) * 5.6;
      this.writeColor(this.gatherColors, index, index % 2 === 0 ? VISUAL_COLORS.goldCore : VISUAL_COLORS.teal, 0.75 + seeded(index + 1103) * 0.25);
    }
    this.ambientGeometry.setAttribute("position", new BufferAttribute(this.ambientPositions, 3));
    this.ambientGeometry.setAttribute("color", new BufferAttribute(this.ambientColors, 3));
    this.fistGeometry.setAttribute("position", new BufferAttribute(this.fistPositions, 3));
    this.fistGeometry.setAttribute("color", new BufferAttribute(this.fistColors, 3));
    this.gatherGeometry.setAttribute("position", new BufferAttribute(this.gatherPositions, 3));
    this.gatherGeometry.setAttribute("color", new BufferAttribute(this.gatherColors, 3));
  }

  private updateAmbient(time: number, reveal: number): void {
    this.ambientMaterial.opacity = reveal * 0.9;
    for (let index = 0; index < AMBIENT_COUNT; index += 1) {
      const seedOffset = index * 4;
      const offset = index * 3;
      const radius = Math.sqrt(this.ambientSeeds[seedOffset] ?? 0) * 20;
      const angle = (this.ambientSeeds[seedOffset + 1] ?? 0) + time * 0.055;
      const speed = this.ambientSeeds[seedOffset + 3] ?? 0.4;
      const y = 1 + ((this.ambientSeeds[seedOffset + 2] ?? 0) * 12 - time * speed * 2 + 12) % 12;
      this.ambientPositions[offset] = this.center.x + Math.cos(angle) * radius + Math.sin(time * 0.7 + index) * 0.22;
      this.ambientPositions[offset + 1] = y;
      this.ambientPositions[offset + 2] = this.center.z + Math.sin(angle) * radius;
    }
    this.ambientGeometry.attributes.position!.needsUpdate = true;
  }

  private updateFistIntent(time: number, reveal: number): void {
    this.fistMaterial.opacity = reveal * 0.95;
    for (let index = 0; index < FIST_COUNT; index += 1) {
      const offset = index * 3;
      const radius = 3 + Math.sqrt(seeded(index + 1201)) * 15;
      const angle = seeded(index + 1301) * Math.PI * 2 + time * (0.28 + seeded(index + 1401) * 0.3);
      const pulse = 0.75 + Math.sin(time * 3.2 + index * 0.8) * 0.25;
      this.fistPositions[offset] = this.center.x + Math.cos(angle) * radius;
      this.fistPositions[offset + 1] = 0.4 + seeded(index + 1501) * 3.4 + Math.sin(time * 1.8 + index) * 0.25;
      this.fistPositions[offset + 2] = this.center.z + Math.sin(angle) * radius;
      this.writeColor(this.fistColors, index, index % 4 === 0 ? VISUAL_COLORS.goldCore : VISUAL_COLORS.gold, pulse);
    }
    this.fistGeometry.attributes.position!.needsUpdate = true;
    this.fistGeometry.attributes.color!.needsUpdate = true;
  }

  private updateGather(time: number, reveal: number): void {
    this.gatherMaterial.opacity = reveal * 0.9;
    for (let index = 0; index < GATHER_COUNT; index += 1) {
      const seedOffset = index * 4;
      const offset = index * 3;
      const progress = ((this.gatherSeeds[seedOffset] ?? 0) + time * 0.34) % 1;
      const angle = this.gatherSeeds[seedOffset + 1] ?? 0;
      const sourceRadius = this.gatherSeeds[seedOffset + 2] ?? 8;
      const lane = this.gatherSeeds[seedOffset + 3] ?? 0;
      const radius = (1 - progress) * (1 - progress) * sourceRadius;
      this.gatherPositions[offset] = this.center.x + Math.cos(angle) * radius + lane * (1 - progress);
      this.gatherPositions[offset + 1] = 0.16 + Math.sin(progress * Math.PI) * (1.1 + sourceRadius * 0.06);
      this.gatherPositions[offset + 2] = this.center.z - progress * 32;
    }
    this.gatherGeometry.attributes.position!.needsUpdate = true;
  }

  private writeColor(target: Float32Array, index: number, hex: number, brightness: number): void {
    this.color.setHex(hex);
    const offset = index * 3;
    target[offset] = this.color.r * brightness;
    target[offset + 1] = this.color.g * brightness;
    target[offset + 2] = this.color.b * brightness;
  }

  private createPixelTexture(frame: readonly string[]): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the finale teammate texture.");
    context.imageSmoothingEnabled = false;
    for (const [y, row] of frame.entries()) {
      for (const [x, pixel] of [...row].entries()) {
        const color = PIXEL_PALETTE[pixel];
        if (!color) continue;
        context.fillStyle = color;
        context.fillRect(x, y, 1, 1);
      }
    }
    return this.trackTexture(this.configureTexture(canvas));
  }

  private createFeatherTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot draw light feathers.");
    ctx.fillStyle = "#ffffff";
    for (let y = 3; y < 26; y++) {
      const x = 11 + Math.floor(y * 0.27), width = Math.max(1, Math.floor(Math.sin((y - 3) / 23 * Math.PI) * 7));
      ctx.fillRect(x - width, y, width * 2 + 1, 1);
    }
    ctx.fillStyle = "#c7fff0"; ctx.fillRect(17, 13, 1, 15);
    return this.trackTexture(this.configureTexture(canvas));
  }

  private createHaloTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the finale halo texture.");
    const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
    gradient.addColorStop(0, "rgba(255, 239, 164, 0.8)");
    gradient.addColorStop(0.35, "rgba(251, 191, 36, 0.35)");
    gradient.addColorStop(1, "rgba(45, 212, 191, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    return this.trackTexture(this.configureTexture(canvas));
  }

  private createRoadTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the finale road texture.");
    const across = context.createLinearGradient(0, 0, 128, 0);
    across.addColorStop(0, "rgba(45, 212, 191, 0)");
    across.addColorStop(0.18, "rgba(45, 212, 191, 0.35)");
    across.addColorStop(0.5, "rgba(255, 241, 184, 0.95)");
    across.addColorStop(0.82, "rgba(45, 212, 191, 0.35)");
    across.addColorStop(1, "rgba(45, 212, 191, 0)");
    context.fillStyle = across;
    context.fillRect(0, 0, 128, 512);
    const along = context.createLinearGradient(0, 0, 0, 512);
    along.addColorStop(0, "rgba(251, 191, 36, 0.9)");
    along.addColorStop(0.35, "rgba(255, 241, 184, 0.7)");
    along.addColorStop(1, "rgba(45, 212, 191, 0)");
    context.globalCompositeOperation = "destination-in";
    context.fillStyle = along;
    context.fillRect(0, 0, 128, 512);
    context.globalCompositeOperation = "source-over";
    for (let y = 18; y < 430; y += 52) {
      const glow = context.createLinearGradient(56, 0, 72, 0);
      glow.addColorStop(0, "rgba(255, 241, 184, 0)");
      glow.addColorStop(0.5, "rgba(255, 255, 235, 0.8)");
      glow.addColorStop(1, "rgba(255, 241, 184, 0)");
      context.fillStyle = glow;
      context.fillRect(56, y, 16, 24);
    }
    return this.trackTexture(this.configureTexture(canvas));
  }

  private configureTexture(canvas: HTMLCanvasElement): CanvasTexture {
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  private trackGeometry<T extends BufferGeometry>(geometry: T): T {
    this.geometries.add(geometry);
    return geometry;
  }

  private trackMaterial<T extends Material>(material: T): T {
    this.materials.add(material);
    return material;
  }

  private trackTexture<T extends Texture>(texture: T): T {
    this.textures.add(texture);
    return texture;
  }
}
