import {
  AdditiveBlending,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import type { MoveVector } from "../core/InputManager";
import { VISUAL_COLORS, VISUAL_TUNING } from "../visual/VisualConfig";

const FRAME_A = [
  "................",
  "......kkkk......",
  ".....kddddk.....",
  ".....kddddk.....",
  ".....kffffk.....",
  "......kkkk......",
  "....ccbbbbcc....",
  "...ccbbbbbbcc...",
  "...kcbbbbbbckllh",
  "....bbbbbbbbllh.",
  ".....bbbbbbllh..",
  ".....bb..bb.....",
  "....bbb..bbb....",
  "....kk....kk....",
  "...kkk....kkk...",
  "................",
];

const FRAME_B = [
  "................",
  "......kkkk......",
  ".....kddddk.....",
  ".....kddddk.....",
  ".....kffffk.....",
  "......kkkk......",
  "....ccbbbbcc....",
  "...ccbbbbbbcc...",
  "...kcbbbbbbckllh",
  "....bbbbbbbbllh.",
  ".....bbbbbbllh..",
  "....bbb..bbb....",
  "....bb....bb....",
  "...kkk....kkk...",
  "..kkkk....kkkk..",
  "................",
];

const FIGHTER_FRAME_A = [
  "................", "......kkkk......", ".....krrrrk.....", "....krrrrrrk....",
  "....kfff fk.....", ".....kkkkkk.....", "...ccbbbbbbcc...", "..c.bbbbbbbb.c..",
  "..k.bbbbbbbb.kk.", "....bbbbbbbbrrk.", "....bbbbbbbbrrk.", ".....bbbbbb.....",
  ".....bb..bb.....", "....bbb..bbb....", "....kk....kk....", "...kkk....kkk...",
];
const FIGHTER_FRAME_B = [
  "................", "......kkkk......", ".....krrrrk.....", "....krrrrrrk....",
  "....kfff fk.....", ".....kkkkkk.....", "...ccbbbbbbcc...", "..c.bbbbbbbb.c..",
  "..k.bbbbbbbb.kk.", "....bbbbbbbbrrk.", "....bbbbbbbbrrk.", "....bbbbbbbb....",
  "...bbb....bbb...", "..bbb......bbb..", "..kk........kk..", ".kkk........kkk.",
];
const TREE_FRAME_A = [
  "................", "......ggg.......", "....gglGlgg.....", "...glGGGGlgg....",
  "....gglGlgg.g...", "......bbb.......", ".....kbbbk......", "....kbbbbbk.....",
  "...kbbbbbbbk....", "....kbbbbbk.....", ".....kbbbk......", ".....kbbbk......",
  "....kkbbkk......", "...kbbkkbbk.....", "..kkk....kkk....", "................",
];
const TREE_FRAME_B = [
  "................", "......ggg.......", "....gglGlgg.....", "...glGGGGlgg....",
  "....gglGlgg.g...", "......bbb.......", ".....kbbbk......", "....kbbbbbk.....",
  "...kbbbbbbbk....", "....kbbbbbk.....", ".....kbbbk......", "....kbbbk.......",
  "...kbbkkbbk.....", "..kbbk..kbbk....", "..kkk....kkk....", "................",
];
const MEDIC_FRAME_A = [
  "................", "......kkkk......", ".....kddddk.....", "....kddddddk....",
  "....kmfffmk.....", ".....kkkkkk.....", "..xx.bbbbbb.....", ".xmxbbbbbbbbwww.",
  ".xmxbbbbbbbbwrw.", "..x.bbbbbbbwrrrw", "....kbbbbbbwwrw.", ".....kbbbbk.www.",
  ".....bb..bb.....", "....bbb..bbb....", "....kk....kk....", "...kkk....kkk...",
];
const MEDIC_FRAME_B = [
  "................", "......kkkk......", ".....kddddk.....", "....kddddddk....",
  "....kmfffmk.....", ".....kkkkkk.....", "..xx.bbbbbb.....", ".xmxbbbbbbbbwww.",
  ".xmxbbbbbbbbwrw.", "..x.bbbbbbbwrrrw", "....kbbbbbbwwrw.", "....bbbbbbb.www.",
  "...bbb....bbb...", "..bbb......bbb..", "..kk........kk..", ".kkk........kkk.",
];

const PALETTE: Record<string, string> = {
  k: "#111827", d: "#d7a66f", f: "#ffe3a3", c: "#24666c", b: "#2dd4bf",
  l: "#f6a623", h: "#fff1b8", r: "#c94b42", g: "#3f9d62", G: "#b7e05a",
  m: "#d8f5ee", w: "#fbbf24", x: "#12756f",
};

export type PlayerForm = "traveler" | "fighter" | "tree" | "medic";

function createPixelTexture(frame: readonly string[], palette = PALETTE): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create the pixel traveler texture.");
  for (const [y, row] of frame.entries()) {
    for (const [x, pixel] of [...row].entries()) {
      const color = palette[pixel];
      if (!color) continue;
      context.fillStyle = color;
      context.fillRect(x, y, 1, 1);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createRadialTexture(inner: string, outer: string): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create a radial lighting texture.");
  const gradient = context.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.35, inner);
  gradient.addColorStop(1, outer);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

interface Afterimage {
  sprite: Sprite;
  life: number;
}

/** Gameplay translation is unchanged; this class only adds presentation and bound VFX. */
export class Player {
  readonly root = new Group();
  readonly afterimageLayer = new Group();
  private readonly sprite: Sprite;
  private readonly light: PointLight;
  private readonly halo: Sprite;
  private readonly shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly textures: CanvasTexture[];
  private readonly fighterTextures: CanvasTexture[];
  private readonly treeTextures: CanvasTexture[];
  private readonly medicTextures: CanvasTexture[];
  private readonly aim: MoveVector = { x: 0, y: -1 };
  private readonly crown: Sprite;
  private readonly crownTexture: CanvasTexture;
  private readonly roots: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly haloTexture: CanvasTexture;
  private readonly shadowTexture: CanvasTexture;
  private readonly afterimages: Afterimage[] = [];
  private readonly velocity = new Vector3();
  private frameTime = 0;
  private frameIndex = 0;
  private currentScale = 1;
  private targetScale = 1;
  private dashTime = 0;
  private moveAmount = 0;
  private collectTime = 0;
  private hitTime = 0;
  private afterimageTimer = 0;
  private facing = 1;
  private lanternFragments = 0;
  private form: PlayerForm = "traveler";
  private grayed = false;
  private rooted = false;
  private tacticalActive = false;
  private treeGrowth = 0;
  private invulnerableTime = 0;
  private minimumZ = -19;
  private maximumZ = 19;

  constructor() {
    this.textures = [createPixelTexture(FRAME_A), createPixelTexture(FRAME_B)];
    const fighterPalette = { ...PALETTE, b: "#25446e", c: "#fff1b8", r: "#ff353f" };
    const treePalette = { ...PALETTE, b: "#70472c", l: "#48d888", G: "#b3ff9c" };
    const medicPalette = { ...PALETTE, b: "#d8f5ee", c: "#38b8a3", w: "#ffffff", h: "#fa3e50", r: "#fa3e50", x: "#65ffe3" };
    this.fighterTextures = [createPixelTexture(FIGHTER_FRAME_A, fighterPalette), createPixelTexture(FIGHTER_FRAME_B, fighterPalette)];
    this.treeTextures = [createPixelTexture(TREE_FRAME_A, treePalette), createPixelTexture(TREE_FRAME_B, treePalette)];
    this.medicTextures = [createPixelTexture(MEDIC_FRAME_A, medicPalette), createPixelTexture(MEDIC_FRAME_B, medicPalette)];
    this.crownTexture = createPixelTexture([
      ...Array<string>(6).fill("................"), ...TREE_FRAME_A.slice(0, 5), ...Array<string>(5).fill("................"),
    ], treePalette);
    this.haloTexture = createRadialTexture("rgba(255, 210, 105, 0.68)", "rgba(255, 176, 32, 0)");
    this.shadowTexture = createRadialTexture("rgba(0, 0, 0, 0.72)", "rgba(0, 0, 0, 0)");
    const material = new SpriteMaterial({
      map: this.textures[0] ?? null,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: false,
    });
    this.sprite = new Sprite(material);
    this.sprite.position.set(0, 1.25, 0);
    this.sprite.scale.set(2.7, 2.7, 1);
    this.halo = new Sprite(new SpriteMaterial({
      map: this.haloTexture,
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.halo.position.set(0.72, 1.35, 0);
    this.halo.scale.set(2.6, 2.6, 1);
    this.shadow = new Mesh(
      new PlaneGeometry(1.65, 1.2),
      new MeshBasicMaterial({
        map: this.shadowTexture,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.025;
    this.light = new PointLight(0xffc56e, VISUAL_TUNING.lanternBaseIntensity, VISUAL_TUNING.lanternBaseRadius, 2);
    this.light.position.set(0.72, 2.25, 0);
    this.crown = new Sprite(new SpriteMaterial({
      map: this.crownTexture,
      color: 0xa8e063,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      blending: AdditiveBlending,
    }));
    this.crown.position.set(0, 3.1, 0);
    this.crown.scale.set(2.5, 1.5, 1);
    this.crown.visible = false;
    this.roots = new Mesh(
      new RingGeometry(0.6, 0.82, 32),
      new MeshBasicMaterial({ color: 0x72e08a, transparent: true, opacity: 0, side: 2, depthWrite: false, blending: AdditiveBlending }),
    );
    this.roots.rotation.x = -Math.PI / 2;
    this.roots.position.y = 0.05;
    this.root.add(this.shadow, this.halo, this.sprite, this.light, this.crown, this.roots);

    for (let index = 0; index < 6; index += 1) {
      const sprite = new Sprite(new SpriteMaterial({
        map: this.textures[0] ?? null,
        color: VISUAL_COLORS.teal,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      }));
      sprite.scale.set(2.7, 2.7, 1);
      sprite.visible = false;
      this.afterimageLayer.add(sprite);
      this.afterimages.push({ sprite, life: 0 });
    }
  }

  get position(): Vector3 {
    return this.root.position;
  }

  get isDashing(): boolean {
    return this.dashTime > 0;
  }

  get isInvulnerable(): boolean {
    return this.isDashing || this.invulnerableTime > 0 || this.rooted;
  }

  get aimDirection(): MoveVector {
    return { ...this.aim };
  }

  setForm(form: PlayerForm): void {
    this.form = form;
    this.crown.visible = form === "tree";
    this.halo.visible = form === "traveler" || form === "medic";
    this.light.color.setHex(form === "medic" ? 0x66ffe1 : form === "tree" ? 0x9aee83 : 0xfbbf24);
    this.halo.material.color.setHex(form === "medic" ? VISUAL_COLORS.teal : VISUAL_COLORS.gold);
    this.roots.material.color.setHex(form === "medic" ? VISUAL_COLORS.teal : 0x72e08a);
    this.tacticalActive = false;
    this.frameIndex = -1;
    this.sprite.material.map = this.activeTextures()[0] ?? null;
    for (const image of this.afterimages) { image.life = 0; image.sprite.visible = false; }
  }

  setAppearanceByChapter(chapter: 1 | 2 | 3 | 4): void {
    this.setForm((["traveler", "fighter", "tree", "medic"] as const)[chapter - 1]!);
  }

  setMovementBounds(minimumZ: number, maximumZ: number): void {
    this.minimumZ = minimumZ;
    this.maximumZ = maximumZ;
  }

  stop(): void { this.velocity.set(0, 0, 0); this.dashTime = 0; this.moveAmount = 0; }

  setTacticalActive(active: boolean): void {
    this.tacticalActive = active;
  }

  setTreeGrowth(progress: number): void {
    this.treeGrowth = Math.min(Math.max(progress, 0), 1);
  }

  setGrayed(grayed: boolean): void {
    this.grayed = grayed;
  }

  setRooted(rooted: boolean): void {
    this.rooted = rooted;
    if (rooted) this.velocity.set(0, 0, 0);
  }

  setTargetScale(scale: number): void {
    this.targetScale = Math.min(Math.max(scale, 1), 3);
  }

  setLanternFragments(count: number): void {
    this.lanternFragments = Math.min(Math.max(count, 0), 25);
  }

  move(axis: MoveVector, deltaTime: number, speed = 5.2): void {
    if (Math.hypot(axis.x, axis.y) > 0.05) {
      const length = Math.hypot(axis.x, axis.y);
      this.aim.x = axis.x / length;
      this.aim.y = axis.y / length;
    }
    if (this.dashTime <= 0) {
      const targetX = axis.x * speed;
      const targetZ = axis.y * speed;
      const smoothing = 1 - Math.exp(-deltaTime * 12);
      this.velocity.x += (targetX - this.velocity.x) * smoothing;
      this.velocity.z += (targetZ - this.velocity.z) * smoothing;
    }
    this.root.position.x += this.velocity.x * deltaTime;
    this.root.position.z += this.velocity.z * deltaTime;
    this.root.position.x = Math.min(Math.max(this.root.position.x, -19), 19);
    this.root.position.z = Math.min(Math.max(this.root.position.z, this.minimumZ), this.maximumZ);
    if (this.dashTime > 0) this.dashTime = Math.max(0, this.dashTime - deltaTime);
    this.moveAmount = Math.hypot(this.velocity.x, this.velocity.z);
    if (Math.abs(this.velocity.x) > 0.35) this.facing = this.velocity.x > 0 ? 1 : -1;
  }

  flash(): void {
    this.collectTime = 0.35;
  }

  hit(): void {
    this.hitTime = 0.3;
  }

  dash(axis: MoveVector): void {
    if (this.dashTime > 0) return;
    const length = Math.hypot(axis.x, axis.y);
    const directionX = length > 0.05 ? axis.x / length : 0;
    const directionZ = length > 0.05 ? axis.y / length : -1;
    this.velocity.set(directionX * 17, 0, directionZ * 17);
    this.dashTime = 0.2;
    this.invulnerableTime = Math.max(this.invulnerableTime, 0.25);
    this.afterimageTimer = 0;
  }

  sideDash(axis: MoveVector): void {
    if (this.isDashing) return;
    const length = Math.hypot(axis.x, axis.y);
    const x = length > 0.05 ? axis.x / length : this.aim.x;
    const z = length > 0.05 ? axis.y / length : this.aim.y;
    this.velocity.set(-z * 20, 0, x * 20);
    this.dashTime = 0.22;
    this.invulnerableTime = 0.35;
    this.afterimageTimer = 0;
  }

  powerDash(axis: MoveVector, duration = 0.8, speed = 18): void {
    this.aim.x = axis.x;
    this.aim.y = axis.y;
    this.velocity.set(axis.x * speed, 0, axis.y * speed);
    this.dashTime = duration;
    this.invulnerableTime = duration + 0.15;
    this.afterimageTimer = 0;
  }

  update(deltaTime: number, elapsed: number): void {
    this.currentScale += (this.targetScale - this.currentScale) * (1 - Math.exp(-deltaTime * 4));
    this.collectTime = Math.max(0, this.collectTime - deltaTime);
    this.hitTime = Math.max(0, this.hitTime - deltaTime);
    const collectPulse = this.collectTime > 0 ? Math.sin((this.collectTime / 0.35) * Math.PI) : 0;
    const hitPulse = this.hitTime > 0 ? Math.sin((this.hitTime / 0.3) * Math.PI) : 0;
    this.root.scale.setScalar(this.currentScale * (1 + collectPulse * 0.13 - hitPulse * 0.035));
    this.sprite.position.y = 1.25 + Math.sin(elapsed * 2.2) * 0.045;
    this.sprite.position.x = hitPulse * Math.sin(elapsed * 70) * 0.09;
    this.sprite.scale.x = 2.7 * this.facing;
    this.sprite.material.color.setHex(this.hitTime > 0 ? 0xff8f8f : this.grayed ? 0x777777 : 0xffffff);
    this.invulnerableTime = Math.max(0, this.invulnerableTime - deltaTime);
    const crownGrowth = 0.55 + this.treeGrowth * 1.45;
    this.crown.scale.set(2.5 * crownGrowth, 2.2 * crownGrowth, 1);
    this.crown.position.y = 2.3 + this.treeGrowth * 0.18 + Math.sin(elapsed * 2.2) * 0.045;
    this.crown.material.color.setRGB(0.55 + this.treeGrowth * 0.2, 0.75 + this.treeGrowth * 0.15, 0.3 + this.treeGrowth * 0.15);
    const auraTarget = this.rooted ? 0.8 : this.form === "medic" ? (this.tacticalActive ? 0.72 : 0.2) : 0;
    this.roots.material.opacity += (auraTarget - this.roots.material.opacity) * (1 - Math.exp(-deltaTime * 8));
    this.roots.rotation.z += deltaTime * (this.tacticalActive ? 1.8 : 0.45);

    this.frameTime += deltaTime * (this.moveAmount > 0.4 ? 8 : 2);
    const nextFrame = Math.floor(this.frameTime) % 2;
    if (nextFrame !== this.frameIndex) {
      this.frameIndex = nextFrame;
      this.sprite.material.map = this.activeTextures()[nextFrame] ?? null;
    }

    const growth = Math.min(this.lanternFragments, 25);
    const intensity = Math.min(
      VISUAL_TUNING.lanternMaxIntensity,
      VISUAL_TUNING.lanternBaseIntensity + growth * VISUAL_TUNING.lanternIntensityPerFragment,
    );
    const radius = Math.min(
      VISUAL_TUNING.lanternMaxRadius,
      VISUAL_TUNING.lanternBaseRadius + growth * VISUAL_TUNING.lanternRadiusPerFragment,
    );
    const flicker = 0.94 + Math.sin(elapsed * 8.1) * 0.035 + Math.sin(elapsed * 13.7) * 0.025;
    const targetIntensity = intensity * flicker + collectPulse * 12 + (this.isDashing ? 9 : 0);
    this.light.intensity += (targetIntensity - this.light.intensity) * (1 - Math.exp(-deltaTime * 9));
    this.light.distance = radius + collectPulse * 1.2;
    this.halo.material.opacity = this.form === "medic"
      ? 0.22 + flicker * 0.08 + (this.tacticalActive ? 0.24 : 0)
      : 0.28 + flicker * 0.08 + collectPulse * 0.24;
    this.halo.scale.setScalar(2.5 + collectPulse * 1.4 + growth * 0.018 + (this.tacticalActive ? 0.8 : 0));
    this.shadow.material.opacity = 0.52 + Math.sin(elapsed * 2.2) * 0.035;

    if (this.isDashing) {
      this.afterimageTimer -= deltaTime;
      if (this.afterimageTimer <= 0) {
        this.afterimageTimer = 0.035;
        this.spawnAfterimage();
      }
    }
    for (const afterimage of this.afterimages) {
      if (afterimage.life <= 0) continue;
      afterimage.life = Math.max(0, afterimage.life - deltaTime);
      afterimage.sprite.material.opacity = (afterimage.life / 0.28) * 0.34;
      afterimage.sprite.visible = afterimage.life > 0;
    }
  }

  reset(scale = 1): void {
    this.root.position.set(0, 0, 0);
    this.root.scale.setScalar(scale);
    this.velocity.set(0, 0, 0);
    this.currentScale = scale;
    this.targetScale = scale;
    this.dashTime = 0;
    this.invulnerableTime = 0;
    this.collectTime = 0;
    this.hitTime = 0;
    this.frameTime = 0;
    this.frameIndex = 0;
    this.facing = 1;
    this.lanternFragments = 0;
    this.grayed = false;
    this.rooted = false;
    this.treeGrowth = 0;
    this.moveAmount = 0;
    this.aim.x = 0;
    this.aim.y = -1;
    this.frameIndex = -1;
    this.sprite.material.map = this.activeTextures()[0] ?? null;
    this.sprite.material.color.setHex(0xffffff);
    for (const afterimage of this.afterimages) {
      afterimage.life = 0;
      afterimage.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const texture of [...this.textures, ...this.fighterTextures, ...this.treeTextures, ...this.medicTextures]) texture.dispose();
    this.crown.material.dispose();
    this.crownTexture.dispose();
    this.roots.geometry.dispose();
    this.roots.material.dispose();
    this.haloTexture.dispose();
    this.shadowTexture.dispose();
    this.sprite.material.dispose();
    this.halo.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    for (const afterimage of this.afterimages) afterimage.sprite.material.dispose();
    this.root.removeFromParent();
    this.afterimageLayer.removeFromParent();
  }

  private activeTextures(): CanvasTexture[] {
    if (this.form === "fighter") return this.fighterTextures;
    if (this.form === "tree") return this.treeTextures;
    if (this.form === "medic") return this.medicTextures;
    return this.textures;
  }

  private spawnAfterimage(): void {
    const afterimage = this.afterimages.find((item) => item.life <= 0);
    if (!afterimage) return;
    afterimage.life = 0.28;
    afterimage.sprite.visible = true;
    afterimage.sprite.position.set(this.root.position.x, 1.25 * this.currentScale, this.root.position.z);
    afterimage.sprite.scale.set(2.7 * this.currentScale * this.facing, 2.7 * this.currentScale, 1);
    afterimage.sprite.material.map = this.sprite.material.map;
    afterimage.sprite.material.opacity = 0.34;
  }
}
