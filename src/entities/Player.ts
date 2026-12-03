import {
  AdditiveBlending,
  CanvasTexture,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PointLight,
  RingGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import type { MoveVector } from "../core/InputManager";
import { VISUAL_COLORS, VISUAL_TUNING } from "../visual/VisualConfig";

import { createHeroFrames, createWeaponTexture, type HeroStyle } from "../utils/PixelArtGenerator";

export type PlayerForm = HeroStyle;
export type AttackMode = "primary" | "rescue" | "inject";

const SPRITE_SIZE = 2.7;
const STANDING_Y = SPRITE_SIZE * (31 / 32 - 0.5);
const WALK_BOB = 0.12;
const FORMS = ["traveler", "fighter", "frontier", "medic"] as const;
const FORM_LIGHT = {
  traveler: { x: 0.65, y: 1.47, color: 0xffc56e },
  fighter: { x: 0.66, y: 1.04, color: 0xfbbf24 },
  frontier: { x: 0.65, y: 1.38, color: 0x8effa7 },
  medic: { x: 0.69, y: 1.1, color: 0x66ffe1 },
} as const;

function facingTextures(texture: CanvasTexture): readonly [CanvasTexture, CanvasTexture] {
  const left = texture.clone();
  left.name += "-left";
  left.repeat.x = -1;
  left.offset.x = 1;
  return [texture, left];
}

function createFormTextures(form: PlayerForm) {
  const { idle, walk, attack } = createHeroFrames(form);
  return [facingTextures(idle), facingTextures(walk), ...attack.map(facingTextures)] as const;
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
  readonly weaponRoot = new Group();
  private readonly sprite: Sprite;
  private readonly light: PointLight;
  private readonly halo: Sprite;
  private readonly druidMotes = new Group();
  private readonly moteMaterial = new SpriteMaterial({
    color: 0xa2f8a1, toneMapped: false, transparent: true,
    opacity: 0.74, depthWrite: false, blending: AdditiveBlending,
  });
  private readonly shadow: Mesh<CircleGeometry, MeshBasicMaterial>;
  private readonly textures = {
    traveler: createFormTextures("traveler"),
    fighter: createFormTextures("fighter"),
    frontier: createFormTextures("frontier"),
    medic: createFormTextures("medic"),
  };
  private readonly aim: MoveVector = { x: 0, y: -1 };
  private readonly attackAim: MoveVector = { x: 1, y: 0 };
  private readonly weaponTextures = {
    staff: facingTextures(createWeaponTexture("staff")),
    gauntlet: facingTextures(createWeaponTexture("gauntlet")),
    nature: facingTextures(createWeaponTexture("nature-staff")),
    defibrillator: facingTextures(createWeaponTexture("defibrillator")),
    kit: facingTextures(createWeaponTexture("medical-kit")),
    syringe: facingTextures(createWeaponTexture("syringe")),
  };
  private readonly primaryWeapon = new Sprite(new SpriteMaterial({ transparent: true, alphaTest: 0.35, toneMapped: false }));
  private readonly secondaryWeapon = new Sprite(new SpriteMaterial({ transparent: true, alphaTest: 0.35, toneMapped: false }));
  private attackRemaining = 0;
  private attackFacing: 1 | -1 = 1;
  private attackMode: AttackMode = "primary";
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
  private tacticalActive = false;
  private invulnerableTime = 0;
  private minimumZ = -19;
  private maximumZ = 19;
  private maximumX = 19;

  constructor() {
    this.haloTexture = createRadialTexture("rgba(255, 210, 105, 0.68)", "rgba(255, 176, 32, 0)");
    this.shadowTexture = createRadialTexture("rgba(0, 0, 0, 0.72)", "rgba(0, 0, 0, 0)");
    const material = new SpriteMaterial({
      map: this.textures.traveler[0][0],
      transparent: true,
      alphaTest: 0.35,
      depthWrite: true,
    });
    this.sprite = new Sprite(material);
    this.sprite.name = "player-billboard";
    this.sprite.position.set(0, STANDING_Y, 0);
    this.sprite.scale.set(SPRITE_SIZE, SPRITE_SIZE, 1);
    this.halo = new Sprite(new SpriteMaterial({
      map: this.haloTexture,
      color: VISUAL_COLORS.gold,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    }));
    this.halo.position.set(0.65, 1.47, 0.06);
    this.halo.scale.set(2.6, 2.6, 1);
    this.shadow = new Mesh(
      new CircleGeometry(0.92, 32),
      new MeshBasicMaterial({
        map: this.shadowTexture,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.name = "player-contact-shadow";
    this.shadow.position.y = 0.02;
    this.shadow.scale.set(1, 0.68, 1);
    this.light = new PointLight(0xffc56e, VISUAL_TUNING.lanternBaseIntensity, VISUAL_TUNING.lanternBaseRadius, 2);
    this.light.position.set(0.72, 2.25, 0);
    this.roots = new Mesh(
      new RingGeometry(0.6, 0.82, 32),
      new MeshBasicMaterial({ color: 0x72e08a, transparent: true, opacity: 0, side: 2, depthWrite: false, blending: AdditiveBlending }),
    );
    this.roots.rotation.x = -Math.PI / 2;
    this.roots.position.y = 0.05;
    this.druidMotes.visible = false;
    for (let index = 0; index < 3; index++) {
      const mote = new Sprite(this.moteMaterial);
      mote.scale.setScalar(index === 0 ? 0.085 : 0.05);
      this.druidMotes.add(mote);
    }
    this.primaryWeapon.name = "primary-pixel-weapon";
    this.secondaryWeapon.name = "secondary-pixel-weapon";
    this.weaponRoot.name = "player-attack-weapons";
    this.weaponRoot.add(this.primaryWeapon, this.secondaryWeapon);
    this.weaponRoot.visible = false;
    this.root.add(this.shadow, this.halo, this.sprite, this.light, this.roots, this.druidMotes, this.weaponRoot);

    for (let index = 0; index < 6; index += 1) {
      const sprite = new Sprite(new SpriteMaterial({
        map: this.textures.traveler[0][0],
        color: VISUAL_COLORS.teal,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      }));
      sprite.scale.set(SPRITE_SIZE, SPRITE_SIZE, 1);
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
    return this.isDashing || this.invulnerableTime > 0;
  }

  get aimDirection(): MoveVector {
    return { ...this.aim };
  }

  get isAttacking(): boolean { return this.attackRemaining > 0; }
  get currentForm(): PlayerForm { return this.form; }

  startAttack(mode: AttackMode = "primary", direction: MoveVector = this.aim): void {
    this.attackMode = mode;
    const length = Math.hypot(direction.x, direction.y);
    this.attackAim.x = length > 0.05 ? direction.x / length : this.aim.x;
    this.attackAim.y = length > 0.05 ? direction.y / length : this.aim.y;
    this.attackFacing = Math.abs(this.attackAim.x) > 0.05 ? (this.attackAim.x > 0 ? 1 : -1) : this.facing as 1 | -1;
    this.facing = this.attackFacing;
    this.attackRemaining = 0.25;
    this.frameIndex = 2;
    this.weaponRoot.visible = true;
    this.applyFrame();
    this.updateWeapons(0);
  }

  setForm(form: PlayerForm): void {
    this.cancelAttack();
    this.form = form;
    this.druidMotes.visible = form === "frontier";
    const { x, y, color } = FORM_LIGHT[form];
    this.halo.position.set(x * this.facing, y, 0.06);
    this.light.color.setHex(color);
    this.halo.material.color.setHex(color);
    this.roots.material.color.setHex(form === "medic" ? VISUAL_COLORS.teal : 0x72e08a);
    this.tacticalActive = false;
    this.frameIndex = 0;
    this.frameTime = 0;
    this.applyFrame();
    for (const image of this.afterimages) { image.life = 0; image.sprite.visible = false; }
  }

  setAppearanceByChapter(chapter: 1 | 2 | 3 | 4): void {
    this.setForm(FORMS[chapter - 1]!);
  }

  setMovementBounds(minimumZ: number, maximumZ: number, maximumX = 19): void {
    this.minimumZ = minimumZ;
    this.maximumZ = maximumZ;
    this.maximumX = maximumX;
  }

  get movementBounds() {
    return { minX: -this.maximumX, maxX: this.maximumX, minZ: this.minimumZ, maxZ: this.maximumZ };
  }

  haltMovement(): void { this.velocity.set(0, 0, 0); this.dashTime = 0; this.moveAmount = 0; }
  stop(): void { this.haltMovement(); this.cancelAttack(); }

  setTacticalActive(active: boolean): void {
    this.tacticalActive = active;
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
    this.root.position.x = Math.min(Math.max(this.root.position.x, -this.maximumX), this.maximumX);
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
    this.attackRemaining = Math.max(0, this.attackRemaining - deltaTime);
    this.currentScale += (this.targetScale - this.currentScale) * (1 - Math.exp(-deltaTime * 4));
    this.collectTime = Math.max(0, this.collectTime - deltaTime);
    this.hitTime = Math.max(0, this.hitTime - deltaTime);
    const collectPulse = this.collectTime > 0 ? Math.sin((this.collectTime / 0.35) * Math.PI) : 0;
    const hitPulse = this.hitTime > 0 ? Math.sin((this.hitTime / 0.3) * Math.PI) : 0;
    this.root.scale.setScalar(this.currentScale * (1 + collectPulse * 0.13 - hitPulse * 0.035));
    const moving = this.moveAmount > 0.4;
    const gait = Math.sin(elapsed * 14);
    const bob = moving ? Math.abs(gait) * WALK_BOB : (Math.cos(elapsed * 2.8) - 1) * 0.013;
    this.sprite.position.y = STANDING_Y + bob;
    this.sprite.position.x = hitPulse * Math.sin(elapsed * 70) * 0.09;
    this.sprite.position.z = 0;
    this.sprite.material.rotation = moving ? gait * 0.05 : 0;
    this.sprite.scale.y = SPRITE_SIZE * (moving ? 1 : 1 + bob * 0.4);
    this.sprite.material.color.setHex(this.hitTime > 0 ? 0xff8f8f : 0xffffff);
    this.invulnerableTime = Math.max(0, this.invulnerableTime - deltaTime);
    const auraTarget = this.form === "medic" ? (this.tacticalActive ? 0.72 : 0.2) : 0;
    this.roots.material.opacity += (auraTarget - this.roots.material.opacity) * (1 - Math.exp(-deltaTime * 8));
    this.roots.rotation.z += deltaTime * (this.tacticalActive ? 1.8 : 0.45);

    this.frameTime = moving ? this.frameTime + deltaTime * 14 : 0;
    this.frameIndex = moving ? 1 - Math.floor(this.frameTime) % 2 : 0;
    if (this.isAttacking) {
      const progress = 1 - this.attackRemaining / 0.25;
      const strike = Math.sin(progress * Math.PI);
      this.frameIndex = progress < 0.42 ? 2 : 3;
      const lunge = this.form === "fighter" ? 0.38 : this.form === "medic" ? 0.26 : 0.12;
      this.sprite.position.x += this.attackAim.x * lunge * strike;
      this.sprite.position.z = this.attackAim.y * lunge * strike;
      this.sprite.position.y += (this.form === "traveler" ? 0.2 : 0.07) * strike;
      this.sprite.material.rotation -= this.attackFacing * strike * (this.form === "frontier" ? 0.16 : 0.1);
      this.updateWeapons(progress);
    }
    this.weaponRoot.visible = this.isAttacking;
    this.applyFrame();

    const light = FORM_LIGHT[this.form];
    this.light.position.x = light.x * this.facing;
    this.light.position.y = light.y + bob;
    this.halo.position.x = light.x * this.facing;
    this.halo.position.y = light.y + bob + (this.form === "traveler" && this.frameIndex === 1 ? 0.035 : 0);
    if (this.druidMotes.visible) {
      for (const [index, mote] of this.druidMotes.children.entries()) {
        const angle = elapsed * 1.8 + index * 2.4;
        mote.position.set(Math.cos(angle) * 1.05, 0.9 + index * 0.41 + Math.sin(angle * 2) * 0.17, Math.sin(angle) * 0.65);
      }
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
    const haloSize = this.form === "fighter" || this.form === "frontier" ? 1.05 : 1.85;
    this.halo.scale.setScalar(haloSize + collectPulse * 0.9 + growth * 0.018 + (this.tacticalActive ? 0.55 : 0));
    const shadowSize = 1 - Math.max(0, bob) * 0.85;
    this.shadow.scale.set(shadowSize, shadowSize * 0.68, 1);
    this.shadow.position.y = 0.02 / this.root.scale.y;
    this.shadow.material.opacity = 0.67 - Math.max(0, bob) * 0.9;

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
    this.cancelAttack();
    this.root.position.set(0, 0, 0);
    this.root.scale.setScalar(scale);
    this.velocity.set(0, 0, 0);
    this.currentScale = scale;
    this.targetScale = scale;
    this.dashTime = 0;
    this.invulnerableTime = 0;
    this.collectTime = 0;
    this.hitTime = 0;
    this.facing = 1;
    this.lanternFragments = 0;
    this.moveAmount = 0;
    this.aim.x = 0;
    this.aim.y = -1;
    this.frameIndex = 0;
    this.frameTime = 0;
    this.applyFrame();
    this.sprite.position.set(0, STANDING_Y, 0);
    this.sprite.material.rotation = 0;
    this.sprite.scale.set(SPRITE_SIZE, SPRITE_SIZE, 1);
    this.shadow.position.y = 0.02 / scale;
    this.shadow.scale.set(1, 0.68, 1);
    this.sprite.material.color.setHex(0xffffff);
    for (const afterimage of this.afterimages) {
      afterimage.life = 0;
      afterimage.sprite.visible = false;
    }
  }

  dispose(): void {
    for (const frames of Object.values(this.textures)) {
      for (const frame of frames) for (const texture of frame) texture.dispose();
    }
    for (const pair of Object.values(this.weaponTextures)) for (const texture of pair) texture.dispose();
    this.primaryWeapon.material.dispose();
    this.secondaryWeapon.material.dispose();
    this.roots.geometry.dispose();
    this.roots.material.dispose();
    this.haloTexture.dispose();
    this.shadowTexture.dispose();
    this.sprite.material.dispose();
    this.halo.material.dispose();
    this.moteMaterial.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    for (const afterimage of this.afterimages) afterimage.sprite.material.dispose();
    this.root.removeFromParent();
    this.afterimageLayer.removeFromParent();
  }

  private applyFrame(): void {
    const facing = this.isAttacking ? this.attackFacing : this.facing;
    this.sprite.material.map = this.textures[this.form][this.frameIndex]![facing < 0 ? 1 : 0];
  }

  private cancelAttack(): void {
    this.attackRemaining = 0;
    this.weaponRoot.visible = false;
    this.sprite.position.x = this.sprite.position.z = 0;
  }

  private updateWeapons(progress: number): void {
    const side = this.attackFacing < 0 ? 1 : 0;
    const swing = Math.sin(progress * Math.PI);
    this.weaponRoot.position.copy(this.sprite.position);
    const primary = this.form === "traveler" ? this.weaponTextures.staff
      : this.form === "fighter" ? this.weaponTextures.gauntlet
      : this.form === "frontier" ? this.weaponTextures.nature
      : this.attackMode === "inject" ? this.weaponTextures.syringe : this.weaponTextures.defibrillator;
    this.primaryWeapon.material.map = primary[side];
    this.primaryWeapon.position.set(this.attackFacing * (0.58 + swing * 0.32), 0.02, 0.08);
    this.primaryWeapon.scale.setScalar(this.form === "fighter" ? 1.45 : 1.9);
    this.primaryWeapon.material.rotation = this.attackFacing * (this.form === "frontier" ? 1.25 - progress * 2.5 : 0.65 - progress * 1.1);
    if (this.form === "traveler") this.primaryWeapon.position.y = 0.3 + swing * 0.4;
    if (this.form === "frontier") this.primaryWeapon.position.y = progress < 0.42 ? progress * 1.6 : Math.max(-0.5, 0.75 - progress * 1.3);
    if (this.form === "fighter") this.primaryWeapon.position.x += this.attackFacing * Math.sin(progress * Math.PI * 3) * 0.16;
    this.secondaryWeapon.visible = this.form === "fighter" || this.form === "medic";
    this.secondaryWeapon.material.map = (this.form === "fighter" ? this.weaponTextures.gauntlet : this.weaponTextures.kit)[side];
    this.secondaryWeapon.scale.setScalar(this.form === "fighter" ? 1.25 : 1.35);
    this.secondaryWeapon.position.set(-this.attackFacing * 0.45 + this.attackFacing * swing * 0.25, this.form === "medic" ? 0.32 : -0.15, 0.1);
    this.secondaryWeapon.material.rotation = -this.attackFacing * Math.sin(progress * Math.PI * 3) * 0.6;
  }

  private spawnAfterimage(): void {
    const afterimage = this.afterimages.find((item) => item.life <= 0);
    if (!afterimage) return;
    afterimage.life = 0.28;
    afterimage.sprite.visible = true;
    afterimage.sprite.position.copy(this.sprite.position).multiplyScalar(this.root.scale.x).add(this.root.position);
    afterimage.sprite.scale.copy(this.sprite.scale).multiplyScalar(this.root.scale.x);
    afterimage.sprite.material.rotation = this.sprite.material.rotation;
    afterimage.sprite.material.map = this.sprite.material.map;
    afterimage.sprite.material.opacity = 0.34;
  }
}
