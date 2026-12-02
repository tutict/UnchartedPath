import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  FogExp2,
  GridHelper,
  Group,
  IcosahedronGeometry,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import type { EffectsQuality } from "../core/GameSettings";

export class GameScene {
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;

  private readonly scene = new Scene();
  private readonly player: Mesh<IcosahedronGeometry, MeshStandardMaterial>;
  private readonly target = new Group();
  private readonly targetCore: Mesh<OctahedronGeometry, MeshStandardMaterial>;
  private readonly targetRing: Mesh<TorusGeometry, MeshBasicMaterial>;
  private readonly resizeObserver: ResizeObserver;
  private elapsed = 0;

  constructor(private readonly container: HTMLElement) {
    this.scene.background = new Color(0x080d18);
    this.scene.fog = new FogExp2(0x080d18, 0.035);

    this.camera = new PerspectiveCamera(55, 1, 0.1, 120);
    this.camera.position.set(8, 8, 10);
    this.camera.lookAt(0, 0.5, 0);

    this.renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "game-canvas";
    this.canvas.setAttribute("aria-label", "UnchartedPath 3D 游戏场景");
    this.container.appendChild(this.canvas);

    this.scene.add(new AmbientLight(0x8ea4d8, 1.1));

    const keyLight = new DirectionalLight(0xd9e8ff, 2.8);
    keyLight.position.set(5, 10, 6);
    this.scene.add(keyLight);

    const rimLight = new DirectionalLight(0x7c5cff, 1.8);
    rimLight.position.set(-7, 4, -5);
    this.scene.add(rimLight);

    const ground = new Mesh(
      new PlaneGeometry(48, 48),
      new MeshStandardMaterial({
        color: 0x101827,
        roughness: 0.92,
        metalness: 0.08,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    const grid = new GridHelper(48, 48, 0x284365, 0x18263a);
    grid.position.y = 0.001;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    for (const material of gridMaterials) {
      material.transparent = true;
      material.opacity = 0.48;
    }
    this.scene.add(grid);

    this.player = new Mesh(
      new IcosahedronGeometry(0.72, 1),
      new MeshStandardMaterial({
        color: 0x9be7ff,
        emissive: 0x2468ff,
        emissiveIntensity: 1.4,
        metalness: 0.35,
        roughness: 0.2,
      }),
    );
    this.player.position.set(0, 0.85, 0);
    const playerLight = new PointLight(0x4ea8ff, 8, 9, 2);
    this.player.add(playerLight);
    this.scene.add(this.player);

    this.targetCore = new Mesh(
      new OctahedronGeometry(0.58, 0),
      new MeshStandardMaterial({
        color: 0xffcf8a,
        emissive: 0xff6b35,
        emissiveIntensity: 1.1,
        metalness: 0.45,
        roughness: 0.24,
      }),
    );
    this.targetRing = new Mesh(
      new TorusGeometry(1.05, 0.025, 8, 64),
      new MeshBasicMaterial({
        color: 0xffb86b,
        transparent: true,
        opacity: 0.72,
      }),
    );
    this.targetRing.rotation.x = Math.PI / 2;
    this.target.add(this.targetCore, this.targetRing);
    this.target.position.set(4, 1.15, -3);
    this.scene.add(this.target);

    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", this.resize);
    this.resize();
  }

  getPlayerPosition(): Vector3 {
    return this.player.position;
  }

  setEffectsQuality(quality: EffectsQuality): void {
    const highQuality = quality === "high";
    this.targetRing.visible = highQuality;
    this.renderer.setPixelRatio(highQuality ? Math.min(window.devicePixelRatio, 2) : 1);
    this.resize();
  }

  update(deltaTime: number): void {
    this.elapsed += deltaTime;
    this.player.rotation.y += deltaTime * 0.45;
    this.player.rotation.x += deltaTime * 0.16;
    this.player.position.y = 0.85 + Math.sin(this.elapsed * 1.8) * 0.09;
    this.targetCore.rotation.y -= deltaTime * 0.8;
    this.targetCore.rotation.z += deltaTime * 0.25;
    this.targetRing.rotation.z += deltaTime * 0.35;
    this.target.position.y = 1.15 + Math.sin(this.elapsed * 1.4 + 1.2) * 0.12;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  reset(): void {
    this.elapsed = 0;
    this.player.position.set(0, 0.85, 0);
    this.player.rotation.set(0, 0, 0);
    this.target.position.set(4, 1.15, -3);
    this.targetCore.rotation.set(0, 0, 0);
    this.targetRing.rotation.set(Math.PI / 2, 0, 0);
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.resize);
    this.scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          material.dispose();
        }
      }
    });
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private readonly resize = (): void => {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

}
