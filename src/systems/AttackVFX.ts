import {
  AdditiveBlending, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide,
  Group, InstancedMesh, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, Object3D, OctahedronGeometry, RingGeometry,
  Sprite, SpriteMaterial, Vector3, type Material,
} from "three";
import type { MoveVector } from "../core/InputManager";
import type { AttackMode } from "../entities/Player";
import { createWeaponTexture, type AllyRole, type HeroStyle } from "../utils/PixelArtGenerator";

export const COMPANION_COLORS = { swordsman: 0xffd686, hunter: 0x92f5a5, scholar: 0xff875b, dancer: 0xeab5ff } as const;
interface Effect { root: Group; age: number; duration: number; animate: (progress: number) => void; dynamicGeometry: readonly BufferGeometry[] }
const UP = new Vector3(0, 1, 0);

function glow(color: number, opacity = 0.9): MeshBasicMaterial {
  return new MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, toneMapped: false });
}

/** Short-lived render effects; damage and target selection stay in chapter systems. */
export class AttackVFX {
  private readonly root = new Group();
  private readonly effects: Effect[] = [];
  private readonly transform = new Object3D();
  private readonly textures = {
    gauntlet: createWeaponTexture("gauntlet"), arrow: createWeaponTexture("arrow"),
    fireball: createWeaponTexture("fireball"), note: createWeaponTexture("note"),
  };
  private readonly shapes = {
    starRing: new RingGeometry(0.86, 1, 64), star: new OctahedronGeometry(0.1),
    fists: [0.62, 0.83, 0.95].map(inner => new RingGeometry(inner, 1, 48, 1, -1.1, 2.2)),
    thorn: new ConeGeometry(0.4, 1.7, 4), vineRing: new RingGeometry(0.75, 1, 48),
    burst: new OctahedronGeometry(0.4), electricRing: new RingGeometry(0.82, 1, 48),
    focus: new CylinderGeometry(0.035, 0.055, 1, 5), blade: new RingGeometry(0.65, 1, 24, 1, -1.1, 2.2),
    noteRing: new RingGeometry(0.8, 1, 48),
  };

  constructor(world: Group) {
    this.root.name = "attack-effects";
    world.add(this.root);
  }

  play(form: HeroStyle, origin: Vector3, direction: MoveVector, mode: AttackMode = "primary", target?: Vector3): void {
    const root = new Group();
    root.name = `${form}-${mode}-attack`;
    root.position.copy(origin).setY(0.12);
    if (form === "traveler") this.starlight(root);
    else if (form === "fighter") this.fists(root, direction);
    else if (form === "frontier") this.vines(root, direction);
    else this.electric(root, direction, mode, target?.clone().sub(origin));
  }

  companionShot(role: AllyRole, origin: Vector3, target: Vector3, focus: boolean): void {
    const root = new Group();
    root.name = `${role}-${focus ? "focus-beam" : "attack"}`;
    root.position.copy(origin).setY(0);
    const color = COMPANION_COLORS[role];
    const end = target.clone().sub(origin).setY(focus ? 3.3 : 1.2);
    const start = new Vector3(0, 1.4, 0);
    if (focus) {
      const direction = end.clone().sub(start);
      const material = glow(color, 0.8);
      const beam = new Mesh(this.shapes.focus, material);
      beam.position.copy(start).add(end).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(UP, direction.clone().normalize());
      beam.scale.y = direction.length();
      root.add(beam);
      this.add(root, 0.75, progress => { material.opacity = 0.55 * (1 - progress) + Math.sin(progress * Math.PI) * 0.4; });
      return;
    }
    if (role === "swordsman") {
      const angle = Math.atan2(-end.z, end.x);
      const blade = new Mesh(this.shapes.blade, glow(color));
      blade.rotation.x = -Math.PI / 2;
      blade.rotation.z = angle;
      blade.position.y = 0.9;
      root.add(blade);
      this.add(root, 0.28, progress => { blade.scale.setScalar(1.8 + progress * 1.4); blade.material.opacity = 1 - progress; });
      return;
    }
    const texture = role === "hunter" ? this.textures.arrow : role === "scholar" ? this.textures.fireball : this.textures.note;
    const material = new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false });
    const shot = new Sprite(material);
    shot.scale.setScalar(role === "hunter" ? 1.2 : 1.5);
    shot.position.copy(start);
    shot.material.rotation = role === "hunter" ? Math.atan2(end.x, -end.z) - Math.PI / 4 : 0;
    root.add(shot);
    const ring = role === "dancer" ? new Mesh(this.shapes.noteRing, glow(color, 0.65)) : null;
    if (ring) { ring.rotation.x = -Math.PI / 2; ring.position.y = 0.1; root.add(ring); }
    this.add(root, 0.45, progress => {
      shot.position.copy(start).lerp(end, Math.min(1, progress * 1.4));
      shot.position.y += Math.sin(progress * Math.PI) * 0.45;
      material.opacity = Math.min(1, (1 - progress) * 3);
      if (ring) { ring.scale.setScalar(0.7 + progress * 6.5); ring.material.opacity = (1 - progress) * 0.55; }
    });
  }

  update(dt: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i]!;
      effect.age += dt;
      effect.animate(Math.min(1, effect.age / effect.duration));
      if (effect.age < effect.duration) continue;
      this.release(effect);
      this.effects.splice(i, 1);
    }
  }

  clear(): void {
    for (const effect of this.effects) this.release(effect);
    this.effects.length = 0;
  }

  dispose(): void {
    this.clear();
    for (const texture of Object.values(this.textures)) texture.dispose();
    for (const geometry of Object.values(this.shapes).flat()) geometry.dispose();
    this.root.removeFromParent();
  }

  private add(root: Group, duration: number, animate: Effect["animate"], dynamicGeometry: readonly BufferGeometry[] = []): void {
    this.root.add(root);
    this.effects.push({ root, age: 0, duration, animate, dynamicGeometry });
    animate(0);
  }

  private release(effect: Effect): void {
    effect.root.removeFromParent();
    const materials = new Set<Material>();
    effect.root.traverse(object => {
      if (object instanceof InstancedMesh) object.dispose();
      const renderable = object as typeof object & { material?: Material | Material[] };
      if (renderable.material) for (const material of [renderable.material].flat()) materials.add(material);
    });
    for (const material of materials) material.dispose();
    for (const geometry of effect.dynamicGeometry) geometry.dispose();
    // Static geometry/textures belong to this system; Sprite's built-in plane belongs to Three.js.
    effect.root.clear();
  }

  private starlight(root: Group): void {
    const ring = new Mesh(this.shapes.starRing, glow(0xffdb81));
    ring.rotation.x = -Math.PI / 2;
    const geometry = this.shapes.star, material = glow(0xfff0c2);
    const stars = new InstancedMesh(geometry, material, 16);
    // The burst expands beyond its initial bounds during its short lifetime.
    stars.frustumCulled = false;
    root.add(ring, stars);
    this.add(root, 0.65, progress => {
      const radius = 0.7 + progress * 7.1;
      ring.scale.setScalar(radius);
      ring.material.opacity = (1 - progress) * 0.9;
      material.opacity = 1 - progress;
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8;
        this.transform.position.set(Math.cos(angle + progress * 0.3) * radius, 0.25 + Math.sin(progress * Math.PI) * 0.7, Math.sin(angle + progress * 0.3) * radius);
        this.transform.rotation.set(0, progress * 8, 0);
        this.transform.scale.set(1, 1, 1);
        this.transform.updateMatrix();
        stars.setMatrixAt(i, this.transform.matrix);
      }
      stars.instanceMatrix.needsUpdate = true;
    });
  }

  private fists(root: Group, direction: MoveVector): void {
    const angle = Math.atan2(-direction.y, direction.x);
    const layers = [[0xff6538, 0.62], [0xffc864, 0.83], [0xfff4d1, 0.95]] as const;
    const arcs = layers.map(([color], index) => {
      const mesh = new Mesh(this.shapes.fists[index]!, glow(color));
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = angle;
      root.add(mesh);
      return mesh;
    });
    const texture = this.textures.gauntlet;
    const ghosts = [0, 1, 2].map(i => {
      const sprite = new Sprite(new SpriteMaterial({ map: texture, color: i % 2 ? 0xffffff : 0xffd286, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false }));
      sprite.scale.setScalar(1.1);
      root.add(sprite);
      return sprite;
    });
    this.add(root, 0.45, progress => {
      for (const arc of arcs) { arc.scale.setScalar(1 + progress * 7.8); arc.material.opacity = (1 - progress) * 0.7; }
      for (const [i, ghost] of ghosts.entries()) {
        const step = Math.max(0, progress - i * 0.12);
        const lateral = i % 2 ? -0.38 : 0.38;
        ghost.position.set(direction.x * (0.7 + step * 4) - direction.y * lateral, 1.2, direction.y * (0.7 + step * 4) + direction.x * lateral);
        ghost.material.opacity = progress > i * 0.12 ? (1 - progress) * 0.45 : 0;
      }
    });
  }

  private vines(root: Group, direction: MoveVector): void {
    const geometry = this.shapes.thorn;
    const material = glow(0xffffff, 0.8);
    const thorns = new InstancedMesh(geometry, material, 8);
    thorns.frustumCulled = false;
    for (let i = 0; i < 8; i++) {
      material.color.setHex(i % 2 ? 0x3daf69 : 0xc1ffba);
      thorns.setColorAt(i, material.color);
    }
    material.color.setHex(0xffffff);
    thorns.instanceColor!.needsUpdate = true;
    const ring = new Mesh(this.shapes.vineRing, glow(0x97f6a7));
    ring.rotation.x = -Math.PI / 2;
    root.add(ring, thorns);
    this.add(root, 0.7, progress => {
      for (let i = 0; i < 8; i++) {
        const grow = Math.max(0.001, Math.sin(Math.min(1, Math.max(0, progress * 2 - i * 0.1)) * Math.PI));
        this.transform.position.set(direction.x * (0.9 + i * 1.2), 0.85 * grow, direction.y * (0.9 + i * 1.2));
        this.transform.rotation.set(0, 0, -direction.x * 0.28);
        this.transform.scale.set(1, grow, 1);
        this.transform.updateMatrix();
        thorns.setMatrixAt(i, this.transform.matrix);
      }
      thorns.instanceMatrix.needsUpdate = true;
      ring.scale.setScalar(0.7 + progress * 3);
      ring.material.opacity = 1 - progress;
      material.opacity = Math.min(0.9, (1 - progress) * 3);
    });
  }

  private electric(root: Group, direction: MoveVector, mode: AttackMode, target?: Vector3): void {
    const end = target ?? new Vector3(direction.x * 3.2, 0, direction.y * 3.2);
    const positions = new Float32Array(9 * 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    const material = new LineBasicMaterial({ color: 0x9effe2, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false });
    const chain = new Line(geometry, material);
    chain.frustumCulled = false;
    root.add(chain);
    const burst = new Mesh(this.shapes.burst, glow(0x9effdf));
    burst.position.copy(end).setY(1.2);
    root.add(burst);
    const ring = new Mesh(this.shapes.electricRing, glow(mode === "inject" ? 0x78ff9e : 0x94ffe2));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(end).setY(0.05);
    root.add(ring);
    this.add(root, mode === "inject" ? 0.65 : 0.45, progress => {
      for (let i = 0; i < 9; i++) {
        const t = i / 8, index = i * 3;
        positions[index] = end.x * t + Math.sin(i * 2.1 + progress * 42) * 0.15 * Math.sin(t * Math.PI);
        positions[index + 1] = 1.3 + Math.sin(t * Math.PI) * (mode === "rescue" ? 1.2 : 0.35);
        positions[index + 2] = end.z * t + Math.cos(i * 2.3 + progress * 42) * 0.18 * Math.sin(t * Math.PI);
      }
      geometry.attributes.position!.needsUpdate = true;
      material.opacity = 1 - progress;
      burst.scale.setScalar(mode === "inject" ? 0.4 + Math.sin(progress * Math.PI) * 4 : 0.5 + Math.sin(progress * Math.PI));
      burst.material.opacity = 1 - progress;
      ring.scale.setScalar(0.6 + progress * (mode === "inject" ? 7 : 2));
      ring.material.opacity = (1 - progress) * 0.75;
    }, [geometry]);
  }
}
