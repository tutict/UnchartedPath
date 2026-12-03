import {
  AdditiveBlending, BufferGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  Group, InstancedMesh, MeshBasicMaterial, Object3D, Vector3,
} from "three";
import { FRONTIER_GRASS_LIMIT } from "./VisualConfig";

const PATCH_LIFETIME = 4.5;
const PATCH_SPACING = 0.75;

export class FrontierTrail {
  private readonly blades = new BufferGeometry();
  private readonly glow = new MeshBasicMaterial({
    color: 0x8cfba5, side: DoubleSide, transparent: true, opacity: 0.56,
    blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  private readonly mesh = new InstancedMesh(this.blades, this.glow, FRONTIER_GRASS_LIMIT);
  private readonly patches = Array.from({ length: FRONTIER_GRASS_LIMIT }, () => ({ x: 0, z: 0, life: 0 }));
  private readonly transform = new Object3D();
  private readonly lastPatch = new Vector3();
  private cursor = 0;

  constructor(parent: Group) {
    this.blades.setAttribute("position", new Float32BufferAttribute([
      -0.28, 0, 0.06, -0.16, 0, 0.06, -0.31, 0.27, 0.02,
      -0.08, 0, -0.08, 0.04, 0, -0.08, 0, 0.39, -0.13,
      0.12, 0, 0.04, 0.25, 0, 0.04, 0.31, 0.24, -0.03,
    ], 3));
    this.mesh.name = "frontier-grass-trail";
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    parent.add(this.mesh);
  }

  reset(position: Vector3): void {
    this.lastPatch.copy(position);
    for (const patch of this.patches) patch.life = 0;
    this.mesh.count = 0;
    this.cursor = 0;
  }

  update(dt: number, position: Vector3, growing = true): void {
    if (growing && this.lastPatch.distanceToSquared(position) >= PATCH_SPACING ** 2) {
      this.lastPatch.copy(position);
      const patch = this.patches[this.cursor]!;
      patch.x = position.x;
      patch.z = position.z;
      patch.life = PATCH_LIFETIME;
      this.cursor = (this.cursor + 1) % this.patches.length;
    }
    let count = 0;
    for (const [index, patch] of this.patches.entries()) {
      if (patch.life <= 0) continue;
      patch.life -= dt;
      if (patch.life <= 0) continue;
      this.transform.position.set(patch.x, 0.04, patch.z);
      this.transform.rotation.y = index * 2.4;
      this.transform.scale.setScalar(Math.min(1, (PATCH_LIFETIME - patch.life) * 8, patch.life * 1.6));
      this.transform.updateMatrix();
      this.mesh.setMatrixAt(count++, this.transform.matrix);
    }
    this.mesh.count = count;
    if (count > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
