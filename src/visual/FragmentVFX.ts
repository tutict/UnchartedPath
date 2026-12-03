import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  OctahedronGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
} from "three";
import { FRAGMENT_GLOW_LIMIT, VISUAL_COLORS } from "./VisualConfig";

function createGlowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the fragment glow texture.");
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, "rgba(255, 246, 196, 0.95)");
  gradient.addColorStop(0.2, "rgba(255, 211, 91, 0.62)");
  gradient.addColorStop(0.55, "rgba(251, 191, 36, 0.18)");
  gradient.addColorStop(1, "rgba(251, 191, 36, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

/** Logic-only anchor. Rendering is batched by FragmentVFX. */
export class FragmentVisual {
  readonly root = new Group();
  attracting = false;

  constructor(
    readonly index: number,
    position: Vector3,
    readonly phase: number,
  ) {
    this.root.position.copy(position);
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

/** All 25 fragments render in three draw calls: crystal, ground ring and glow points. */
export class FragmentVFX {
  private readonly visuals: FragmentVisual[] = [];
  private readonly coreGeometry = new OctahedronGeometry(0.3, 0);
  private readonly coreMaterial = new MeshStandardMaterial({
    color: VISUAL_COLORS.gold,
    emissive: VISUAL_COLORS.goldDeep,
    emissiveIntensity: 1.65,
    roughness: 0.22,
    metalness: 0.25,
  });
  private readonly ringGeometry = new TorusGeometry(0.43, 0.018, 6, 28);
  private readonly ringMaterial = new MeshBasicMaterial({
    color: VISUAL_COLORS.gold,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  private readonly glowTexture = createGlowTexture();
  private readonly glowGeometry = new BufferGeometry();
  private readonly glowMaterial: PointsMaterial;
  private readonly glowPositions = new Float32Array(FRAGMENT_GLOW_LIMIT * 3);
  private readonly cores: InstancedMesh;
  private readonly rings: InstancedMesh;
  private readonly glows: Points;
  private readonly matrix = new Matrix4();
  private readonly quaternion = new Quaternion();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly euler = new Euler();

  constructor(scene: Object3D) {
    this.cores = new InstancedMesh(this.coreGeometry, this.coreMaterial, FRAGMENT_GLOW_LIMIT);
    this.rings = new InstancedMesh(this.ringGeometry, this.ringMaterial, FRAGMENT_GLOW_LIMIT);
    this.cores.instanceMatrix.setUsage(DynamicDrawUsage);
    this.rings.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cores.frustumCulled = false;
    this.rings.frustumCulled = false;
    this.glowGeometry.setAttribute("position", new BufferAttribute(this.glowPositions, 3));
    this.glowMaterial = new PointsMaterial({
      map: this.glowTexture,
      color: VISUAL_COLORS.goldCore,
      size: 1.65,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.glows = new Points(this.glowGeometry, this.glowMaterial);
    this.glows.frustumCulled = false;
    this.glows.renderOrder = 5;
    scene.add(this.cores, this.rings, this.glows);
    this.update(0);
  }

  create(position: Vector3, phase: number): FragmentVisual {
    const visual = new FragmentVisual(this.visuals.length, position, phase);
    this.visuals.push(visual);
    return visual;
  }

  update(elapsed: number): void {
    for (const visual of this.visuals) {
      const rootScale = visual.root.visible ? visual.root.scale.x : 0;
      const float = Math.sin(elapsed * 2.2 + visual.phase) * 0.13;
      this.position.set(visual.root.position.x, 0.78 + float, visual.root.position.z);
      this.euler.set(0, elapsed * (visual.attracting ? 5 : 1.25) + visual.phase, Math.sin(elapsed * 0.7 + visual.phase) * 0.08);
      this.quaternion.setFromEuler(this.euler);
      this.scale.set(0.82 * rootScale, 1.45 * rootScale, 0.82 * rootScale);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.cores.setMatrixAt(visual.index, this.matrix);

      this.position.y = 0.07;
      this.euler.set(-Math.PI / 2, 0, elapsed * 0.45 + visual.phase);
      this.quaternion.setFromEuler(this.euler);
      const ringScale = rootScale * (1 + Math.sin(elapsed * 1.8 + visual.phase) * 0.1);
      this.scale.setScalar(ringScale);
      this.matrix.compose(this.position, this.quaternion, this.scale);
      this.rings.setMatrixAt(visual.index, this.matrix);

      const offset = visual.index * 3;
      this.glowPositions[offset] = visual.root.position.x;
      this.glowPositions[offset + 1] = visual.root.visible ? 0.78 + float : -999;
      this.glowPositions[offset + 2] = visual.root.position.z;
    }
    this.cores.instanceMatrix.needsUpdate = true;
    this.rings.instanceMatrix.needsUpdate = true;
    this.glowGeometry.attributes.position!.needsUpdate = true;
  }

  dispose(): void {
    this.cores.removeFromParent();
    this.rings.removeFromParent();
    this.cores.dispose();
    this.rings.dispose();
    this.glows.removeFromParent();
    this.coreGeometry.dispose();
    this.coreMaterial.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
    this.glowGeometry.dispose();
    this.glowMaterial.dispose();
    this.glowTexture.dispose();
  }
}
