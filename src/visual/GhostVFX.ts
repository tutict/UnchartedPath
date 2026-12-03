import {
  AdditiveBlending,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { VISUAL_COLORS } from "./VisualConfig";

function createGhostTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 20;
  canvas.height = 28;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the ghost texture.");

  const block = (x: number, y: number, w: number, h: number, color: string): void => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };
  block(7, 2, 7, 2, "#491427");
  block(5, 4, 11, 7, "#491427");
  block(7, 4, 7, 6, "#a92d48");
  block(6, 6, 2, 2, "#ef6b82");
  block(13, 6, 2, 2, "#ef6b82");
  block(8, 9, 5, 2, "#66172e");
  block(5, 11, 11, 3, "#491427");
  block(7, 11, 7, 9, "#9d2943");
  block(4, 13, 3, 7, "#6f1a34");
  block(14, 12, 3, 8, "#6f1a34");
  block(7, 20, 3, 5, "#7d1d38");
  block(11, 20, 3, 6, "#7d1d38");
  block(6, 24, 2, 3, "#491427");
  block(13, 25, 2, 2, "#491427");
  context.clearRect(9, 14, 2, 2);
  context.clearRect(7, 18, 2, 1);
  context.clearRect(12, 17, 2, 2);
  context.clearRect(10, 23, 1, 2);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createShadowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the ghost shadow texture.");
  const gradient = context.createRadialGradient(16, 16, 1, 16, 16, 15);
  gradient.addColorStop(0, "rgba(90, 8, 28, 0.62)");
  gradient.addColorStop(1, "rgba(40, 0, 12, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 32, 32);
  return new CanvasTexture(canvas);
}

export class GhostVisual {
  readonly root = new Group();
  private readonly body: Sprite;
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly shards: Mesh<PlaneGeometry, MeshBasicMaterial>[];
  private readonly material: SpriteMaterial;
  private hitUntil = -1;

  constructor(assets: GhostVFX, position: Vector3, private readonly phase: number) {
    this.material = assets.bodyMaterial.clone();
    this.body = new Sprite(this.material);
    this.body.position.y = 1.45;
    this.body.scale.set(1.85, 2.6, 1);
    this.shadow = new Mesh(assets.shadowGeometry, assets.shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.045;
    this.shadow.scale.set(1.7, 1.25, 1);
    this.shards = [];
    for (let index = 0; index < 3; index += 1) {
      const shard = new Mesh(assets.shardGeometry, assets.shardMaterial);
      shard.scale.setScalar(0.65 + index * 0.18);
      this.shards.push(shard);
    }
    this.root.add(this.shadow, this.body, ...this.shards);
    this.root.position.copy(position);
  }

  update(elapsed: number, stunned: boolean, distance: number, facing: number): void {
    const float = Math.sin(elapsed * 1.9 + this.phase) * 0.15;
    this.body.position.y = 1.45 + float;
    this.body.position.x = stunned ? Math.sin(elapsed * 18 + this.phase) * 0.12 : 0;
    this.body.scale.x = 1.85 * (facing < 0 ? -1 : 1);
    this.body.scale.y = 2.6 + (stunned ? Math.sin(elapsed * 14) * 0.12 : 0);
    this.body.material.rotation = stunned ? Math.sin(elapsed * 9 + this.phase) * 0.12 : Math.sin(elapsed * 1.2 + this.phase) * 0.025;
    this.material.opacity = stunned ? 0.26 + Math.sin(elapsed * 16 + this.phase) * 0.08 : 0.82;
    this.material.color.setHex(elapsed < this.hitUntil ? 0xffffff : stunned ? 0xd96a83 : 0xffffff);

    const windingUp = !stunned && distance < 2.3;
    if (windingUp) {
      const pulse = 1 + Math.sin(elapsed * 10 + this.phase) * 0.055;
      this.body.scale.multiplyScalar(pulse);
    }
    for (const [index, shard] of this.shards.entries()) {
      const angle = elapsed * (stunned ? 3.8 : 0.7) + this.phase + index * 2.094;
      const radius = stunned ? 1.15 : 0.78;
      shard.position.set(Math.cos(angle) * radius, 1.3 + Math.sin(angle * 1.7) * 0.55, Math.sin(angle) * 0.3);
      shard.rotation.z = angle;
      shard.visible = !stunned || Math.sin(elapsed * 12 + index) > -0.2;
    }
  }

  hit(elapsed: number): void {
    this.hitUntil = elapsed + 0.08;
    this.material.color.setHex(0xffffff);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.material.dispose();
  }
}

export class GhostVFX {
  readonly bodyMaterial = new SpriteMaterial({
    map: createGhostTexture(),
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  readonly shadowGeometry = new PlaneGeometry(1.5, 1.1);
  readonly shadowMaterial = new MeshBasicMaterial({
    map: createShadowTexture(),
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  readonly shardGeometry = new PlaneGeometry(0.18, 0.18);
  readonly shardMaterial = new MeshBasicMaterial({
    color: VISUAL_COLORS.red,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: AdditiveBlending,
    side: 2,
  });

  create(position: Vector3, phase: number): GhostVisual {
    return new GhostVisual(this, position, phase);
  }

  dispose(): void {
    this.bodyMaterial.map?.dispose();
    this.bodyMaterial.dispose();
    this.shadowGeometry.dispose();
    this.shadowMaterial.map?.dispose();
    this.shadowMaterial.dispose();
    this.shardGeometry.dispose();
    this.shardMaterial.dispose();
  }
}
