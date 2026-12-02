import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  FogExp2,
  Group,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three";
import { Player } from "../entities/Player";
import type { EffectsQuality } from "../core/GameSettings";
import { EnvironmentRenderer, type EnvironmentTheme } from "../visual/EnvironmentRenderer";
import { FogSystem } from "../visual/FogSystem";
import { ParticleSystem } from "../visual/ParticleSystem";
import { VISUAL_COLORS, VISUAL_TUNING } from "../visual/VisualConfig";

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
  private readonly contextError: HTMLDivElement;
  private readonly cameraTarget = new Vector3();
  private readonly cameraOffset = new Vector3();
  private elapsed = 0;
  private revealRadius: number = VISUAL_TUNING.baseRevealRadius;
  private targetRevealRadius: number = VISUAL_TUNING.baseRevealRadius;
  private shakeStrength = 0;
  private frameCount = 0;
  private portraitMultiplier = 1;
  private zoomMultiplier = 1;
  private renderRequested = true;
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
    this.environment = new EnvironmentRenderer(this.themePropsGroup);
    this.fog = new FogSystem(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.setChapterTheme(1);

    this.contextError = document.createElement("div");
    this.contextError.className = "context-error is-hidden";
    this.contextError.setAttribute("role", "alert");
    this.contextError.textContent = "图形上下文已丢失。请刷新页面重新进入迷雾。";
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

  shake(amount: number): void {
    this.shakeStrength = Math.min(0.7, Math.max(this.shakeStrength, amount));
  }

  zoomOutPulse(): void {
    this.zoomMultiplier = 1.75;
    this.shake(0.55);
  }

  setChapterTheme(chapter: 1 | 2 | 3 | 4): void {
    this.setTheme((["ruins", "dojo", "desert", "battle"] as const)[chapter - 1]!);
    this.player.setAppearanceByChapter(chapter);
  }

  setTheme(theme: EnvironmentTheme): void {
    this.environment.setTheme(theme);
    const palette = {
      ruins: [0x394a61, 0xb9d5ff, 0x7766cc, 0x070b12, 0x475569, 0.45, 0.85],
      dojo: [0x8b6045, 0xfde047, 0xfb923c, 0x160d08, 0xfb923c, 0.7, 1.4],
      desert: [0xb69058, 0xfef3c7, 0xc68b4b, 0x12100a, 0xa8a29e, 0.65, 1.2],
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
    this.player.setMovementBounds(theme === "desert" ? -39 : -19, 19);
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
    if (this.player.isDashing) this.dashTrail();

    if (followCamera) this.updateCamera(deltaTime);
  }

  updateCamera(deltaTime: number): void {
    this.zoomMultiplier += (1 - this.zoomMultiplier) * (1 - Math.exp(-deltaTime * 1.4));
    const distanceMultiplier = this.portraitMultiplier * this.zoomMultiplier;
    const scale = 1 + (this.player.root.scale.x - 1) * 0.32;
    this.cameraOffset.set(0, 14 * scale * distanceMultiplier, 15 * scale * distanceMultiplier);
    this.cameraTarget.copy(this.player.position).add(this.cameraOffset);
    this.camera.position.lerp(this.cameraTarget, 1 - Math.exp(-deltaTime * 4.5));
    this.camera.lookAt(this.player.position.x, 0.8 * scale, this.player.position.z);
    if (this.shakeStrength > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeStrength;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeStrength * 0.6;
      this.shakeStrength *= Math.exp(-deltaTime * 12);
    }
  }

  render(paused = false): void {
    if (paused && !this.renderRequested) return;
    this.renderer.render(this.scene, this.camera);
    this.renderRequested = false;
    this.frameCount += 1;
    if (this.frameCount % 30 === 0) {
      this.canvas.dataset.drawCalls = String(this.renderer.info.render.calls);
      this.canvas.dataset.triangles = String(this.renderer.info.render.triangles);
      this.canvas.dataset.geometries = String(this.renderer.info.memory.geometries);
      this.canvas.dataset.textures = String(this.renderer.info.memory.textures);
      this.canvas.dataset.themeProps = String(this.themePropsGroup.children.length);
    }
  }

  reset(): void {
    this.renderRequested = true;
    this.elapsed = 0;
    this.player.reset();
    this.fog.reset();
    this.particles.reset();
    this.revealRadius = VISUAL_TUNING.baseRevealRadius;
    this.targetRevealRadius = VISUAL_TUNING.baseRevealRadius;
    this.shakeStrength = 0;
    this.zoomMultiplier = 1;
    this.camera.position.set(0, 14 * this.portraitMultiplier, 15 * this.portraitMultiplier);
    this.camera.lookAt(0, 0.8, 0);
  }

  dispose(): void {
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
    this.contextError.classList.remove("is-hidden");
  };

  private readonly handleContextRestored = (): void => {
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
