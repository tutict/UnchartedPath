import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  InstancedMesh,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { Player } from "../entities/Player";
import type { AttackMode } from "../entities/Player";
import type { MoveVector } from "../core/InputManager";
import type { AllyRole } from "../utils/PixelArtGenerator";
import { AttackVFX } from "../systems/AttackVFX";
import type { EffectsQuality } from "../core/GameSettings";
import { EnvironmentRenderer, type EnvironmentTheme } from "../visual/EnvironmentRenderer";
import { FogSystem } from "../visual/FogSystem";
import { ParticleSystem } from "../visual/ParticleSystem";
import {
  FINALE_PARTICLES, FRAGMENT_GLOW_LIMIT, FRONTIER_GRASS_LIMIT, TREE_GRASS_LIMIT, VISUAL_COLORS, VISUAL_TUNING,
} from "../visual/VisualConfig";

const RESERVED_EFFECTS: Record<EnvironmentTheme, number> = {
  ruins: FRAGMENT_GLOW_LIMIT,
  wilderness: TREE_GRASS_LIMIT,
  frontier: FRONTIER_GRASS_LIMIT,
  battle: 0,
  finale: FINALE_PARTICLES.feathers + FINALE_PARTICLES.embers + FINALE_PARTICLES.gathering,
};

export class GameScene {
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly player = new Player();
  readonly world = new Group();
  private readonly themePropsGroup = new Group();
  private readonly ambient = new AmbientLight(0x475569, 0.45);
  private readonly keyLight = new DirectionalLight(0xb9d5ff, 0.85);
  private readonly rimLight = new DirectionalLight(0x7766cc, 0.55);
  private readonly bossLight = new PointLight(0xf43f5e, 2, 22);

  private readonly scene = new Scene();
  private readonly resizeObserver: ResizeObserver;
  private readonly environment: EnvironmentRenderer;
  private readonly fog: FogSystem;
  private readonly particles: ParticleSystem;
  private readonly attacks: AttackVFX;
  private readonly contextError: HTMLDivElement;
  private readonly cameraTarget = new Vector3();
  private readonly cameraOffset = new Vector3();
  private elapsed = 0;
  private revealRadius: number = VISUAL_TUNING.baseRevealRadius;
  private targetRevealRadius: number = VISUAL_TUNING.baseRevealRadius;
  private shakeStrength = 0;
  private shakePeak = 0;
  private shakeRemaining = 0;
  private shakeDuration = 0;
  private frameCount = 0;
  private portraitMultiplier = 1;
  private zoomMultiplier = 1;
  private theme: EnvironmentTheme = "ruins";
  private renderRequested = true;
  private contextLost = false;
  private effectsQuality: EffectsQuality = "high";

  constructor(private readonly container: HTMLElement) {
    this.scene.background = new Color(VISUAL_COLORS.background);
    this.scene.fog = new FogExp2(VISUAL_COLORS.distantFog, 0.018);
    this.camera = new PerspectiveCamera(48, 1, 0.1, 130);
    this.camera.position.set(0, 14, 15);
    this.camera.lookAt(0, 0.8, 0);

    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "game-canvas";
    this.canvas.setAttribute("aria-label", "UnchartedPath HD-2D 微缩遗迹场景");
    this.container.appendChild(this.canvas);

    this.keyLight.position.set(-7, 12, 5);
    this.rimLight.position.set(9, 5, -8);
    this.bossLight.position.set(0, 5, -2);
    this.scene.add(this.ambient, this.keyLight, this.rimLight, this.bossLight);

    this.scene.add(this.world, this.player.root, this.player.afterimageLayer);
    this.world.add(this.themePropsGroup);
    this.attacks = new AttackVFX(this.world);
    this.environment = new EnvironmentRenderer(this.themePropsGroup);
    this.fog = new FogSystem(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.setChapterTheme(1);

    this.contextError = document.createElement("div");
    this.contextError.className = "context-error is-hidden";
    this.contextError.setAttribute("role", "alert");
    this.contextError.textContent = "画面暂时中断，旅程已暂停。图形恢复后点击继续；若未恢复，请刷新页面。";
    this.container.appendChild(this.contextError);

    this.canvas.addEventListener("webglcontextlost", this.handleContextLost);
    this.canvas.addEventListener("webglcontextrestored", this.handleContextRestored);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", this.resize);
    this.resize();
  }

  getPlayerPosition(): Vector3 {
    return this.player.position;
  }

  playAttack(mode: AttackMode = "primary", direction: MoveVector = this.player.aimDirection, target?: Vector3): void {
    this.player.startAttack(mode, direction);
    this.attacks.play(this.player.currentForm, this.player.position, direction, mode, target);
  }

  playCompanionAttack(role: AllyRole, origin: Vector3, target: Vector3, focus = false): void {
    this.attacks.companionShot(role, origin, target, focus);
  }

  legalSpawn(x: number, z: number, target: Vector3, margin = 0.6): Vector3 {
    return this.environment.legalSpawn(x, z, this.player.movementBounds, target, margin);
  }

  setEffectsQuality(quality: EffectsQuality): void {
    if (this.effectsQuality === quality && this.renderer.getPixelRatio() === this.pixelRatio) return;
    this.effectsQuality = quality;
    this.resize();
  }

  setRevealRadius(radius: number): void {
    this.targetRevealRadius = Math.min(Math.max(radius, 3.8), VISUAL_TUNING.maxRevealRadius);
  }

  clearFog(): void {
    this.fog.clear();
  }

  setRedFogZone(index: number, x: number, z: number, radius: number, intensity = 1): void {
    this.fog.setRedFogZone(index, x, z, radius, intensity);
    this.renderRequested = true;
  }

  goldBurst(): void {
    this.particles.goldBurst(this.player.position);
    this.renderRequested = true;
  }

  redBurst(position: Vector3 = this.player.position): void {
    this.particles.redBurst(position);
    this.renderRequested = true;
  }

  dashTrail(): void {
    this.particles.dashTrail(this.player.position);
    this.renderRequested = true;
  }

  burstAt(position: Vector3, color: number, count: number, speed: number, life: number): void {
    this.particles.burstAt(position, color, count, speed, life);
    this.renderRequested = true;
  }

  hitSparks(position: Vector3, color: number, count = 5): void {
    this.particles.hitSparks(position, color, count);
    this.renderRequested = true;
  }

  shake(amount: number, duration = 0.25): void {
    if (!Number.isFinite(amount) || !Number.isFinite(duration) || amount <= 0 || duration <= 0) return;
    this.shakePeak = Math.min(0.7, amount);
    this.shakeRemaining = duration;
    this.shakeDuration = duration;
    this.shakeStrength = this.shakePeak;
  }

  zoomOutPulse(): void {
    this.zoomMultiplier = 1.75;
    this.shake(0.55);
  }

  setChapterTheme(chapter: 1 | 2 | 3 | 4): void {
    this.setTheme((["ruins", "wilderness", "frontier", "battle"] as const)[chapter - 1]!);
    this.player.setAppearanceByChapter(chapter);
  }

  setTheme(theme: EnvironmentTheme): void {
    this.attacks.clear();
    this.particles.setCapacity(VISUAL_TUNING.maxParticles - RESERVED_EFFECTS[theme]);
    this.theme = theme;
    this.environment.setTheme(theme);
    const palette = {
      ruins: [0x394a61, 0xb9d5ff, 0x7766cc, 0x070b12, 0x475569, 0.45, 0.85],
      wilderness: [0x9b5d48, 0xffd5a0, 0xf98859, 0x382026, 0xd89d80, 0.95, 1.65],
      frontier: [0x665776, 0xe9aad0, 0xff794b, 0x1c1729, 0x9d8ebe, 0.85, 1.35],
      battle: [0x254751, 0x77d8cd, 0xe879b8, 0x060d14, 0x14b8a6, 0.55, 1.1],
      finale: [0x99c7ae, 0xffe6a3, 0x6ee7c7, 0x213c36, 0xc3f5d6, 1.2, 1.6],
    } as const;
    const [fogColor, keyColor, rimColor, backgroundColor, ambientColor, ambientIntensity, keyIntensity] = palette[theme];
    (this.scene.background as Color).setHex(backgroundColor);
    (this.scene.fog as FogExp2).color.setHex(fogColor);
    this.fog.setTheme(fogColor);
    this.ambient.color.setHex(ambientColor);
    this.ambient.intensity = ambientIntensity;
    this.keyLight.color.setHex(keyColor);
    this.keyLight.intensity = keyIntensity;
    this.rimLight.color.setHex(rimColor);
    this.bossLight.visible = theme === "battle";
    this.fog.reset();
    this.fog.setExplorationEnabled(theme === "ruins");
    if (theme === "finale") this.fog.clear();
    this.player.setMovementBounds(-19, 19);
    this.canvas.dataset.theme = theme;
    this.renderRequested = true;
  }

  update(deltaTime: number, followCamera = true): void {
    this.renderRequested = true;
    this.elapsed += deltaTime;
    this.environment.update(this.elapsed);
    this.revealRadius += (this.targetRevealRadius - this.revealRadius) * (1 - Math.exp(-deltaTime * 3));
    this.fog.update(deltaTime, this.elapsed, this.player.position.x, this.player.position.z, this.revealRadius);
    this.particles.update(deltaTime);
    this.attacks.update(deltaTime);
    if (this.player.isDashing) this.dashTrail();

    if (followCamera) this.updateCamera(deltaTime);
  }

  updateCamera(deltaTime: number): void {
    this.zoomMultiplier += (1 - this.zoomMultiplier) * (1 - Math.exp(-deltaTime * 1.4));
    const wilderness = this.theme === "wilderness";
    const distanceMultiplier = this.portraitMultiplier * this.zoomMultiplier * (wilderness ? 1.14 : 1);
    const scale = 1 + (this.player.root.scale.x - 1) * 0.32;
    this.cameraOffset.set(0, 14 * scale * distanceMultiplier, 15 * scale * distanceMultiplier);
    const focus = wilderness ? 0.75 : 1;
    const x = this.player.position.x * focus, z = this.player.position.z * focus;
    this.cameraTarget.set(x, 0, z).add(this.cameraOffset);
    this.camera.position.lerp(this.cameraTarget, 1 - Math.exp(-deltaTime * 4.5));
    this.camera.lookAt(x, (wilderness ? 1.25 : 0.8) * scale, z);
    this.shakeRemaining = Math.max(0, this.shakeRemaining - deltaTime);
    this.shakeStrength = this.shakeDuration > 0
      ? this.shakePeak * (this.shakeRemaining / this.shakeDuration)
      : 0;
    if (this.shakeStrength > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeStrength;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeStrength * 0.6;
    } else {
      this.shakePeak = 0;
      this.shakeDuration = 0;
    }
  }

  render(paused = false): void {
    if (this.contextLost) return;
    if (paused && !this.renderRequested) return;
    this.renderer.render(this.scene, this.camera);
    this.renderRequested = false;
    this.frameCount += 1;
    if (this.frameCount % 30 === 0) {
      this.canvas.dataset.drawCalls = String(this.renderer.info.render.calls);
      this.canvas.dataset.triangles = String(this.renderer.info.render.triangles);
      const grass = this.world.getObjectByName(this.theme === "frontier" ? "frontier-grass-trail" : "wish-tree-grass");
      const grassCount = grass instanceof InstancedMesh ? grass.count : 0;
      this.canvas.dataset.effectsSample = `${this.theme},${this.renderer.info.render.points},${grassCount}`;
      this.canvas.dataset.geometries = String(this.renderer.info.memory.geometries);
      this.canvas.dataset.textures = String(this.renderer.info.memory.textures);
      this.canvas.dataset.themeProps = String(this.themePropsGroup.children.length);
    }
  }

  reset(): void {
    this.attacks.clear();
    this.renderRequested = true;
    this.elapsed = 0;
    this.player.reset();
    this.fog.reset();
    this.particles.reset();
    this.revealRadius = VISUAL_TUNING.baseRevealRadius;
    this.targetRevealRadius = VISUAL_TUNING.baseRevealRadius;
    this.shakeStrength = 0;
    this.shakePeak = 0;
    this.shakeRemaining = 0;
    this.shakeDuration = 0;
    this.shakePeak = 0;
    this.shakeRemaining = 0;
    this.shakeDuration = 0;
    this.zoomMultiplier = 1;
    this.camera.position.set(0, 14 * this.portraitMultiplier, 15 * this.portraitMultiplier);
    this.camera.lookAt(0, 0.8, 0);
  }

  dispose(): void {
    this.attacks.dispose();
    this.theme = "ruins";
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.resize);
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
    this.fog.dispose();
    this.particles.dispose();
    this.player.dispose();
    this.environment.dispose();
    this.contextError.remove();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.contextError.classList.remove("is-hidden");
  };

  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.contextError.classList.add("is-hidden");
    this.renderRequested = true;
  };

  private get pixelRatio(): number {
    return this.effectsQuality === "high" ? Math.min(window.devicePixelRatio, 2) : 1;
  }

  private readonly resize = (): void => {
    this.renderRequested = true;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.portraitMultiplier = this.camera.aspect < 1
      ? Math.min(1.65, Math.max(1, 0.9 / this.camera.aspect))
      : 1;
    this.camera.fov = this.portraitMultiplier > 1 ? 52 : 48;
    this.camera.updateProjectionMatrix();
    if (this.renderer.getPixelRatio() !== this.pixelRatio) this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
  };
}
