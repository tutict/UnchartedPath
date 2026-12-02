import {
  DoubleSide,
  Mesh,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
} from "three";
import { VISUAL_COLORS, VISUAL_TUNING } from "./VisualConfig";

const RED_FOG_SLOTS = 5;

function createFogMaterial(redFog: Vector4[], opacityScale: number): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      playerPos: { value: new Vector2(0, 0) },
      revealRadius: { value: VISUAL_TUNING.baseRevealRadius },
      clearAll: { value: 0 },
      redFog: { value: redFog },
      time: { value: 0 },
      opacityScale: { value: opacityScale },
      fogColor: { value: new Vector4(
        ((VISUAL_COLORS.fog >> 16) & 255) / 255,
        ((VISUAL_COLORS.fog >> 8) & 255) / 255,
        (VISUAL_COLORS.fog & 255) / 255,
        1,
      ) },
    },
    vertexShader: `
      varying vec2 worldXZ;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        worldXZ = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec2 worldXZ;
      uniform vec2 playerPos;
      uniform float revealRadius;
      uniform float clearAll;
      uniform vec4 redFog[${RED_FOG_SLOTS}];
      uniform float time;
      uniform float opacityScale;
      uniform vec4 fogColor;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 drift = vec2(time * 0.018, time * -0.011);
        float broad = noise(worldXZ * 0.105 + drift) * 0.68
                    + noise(worldXZ * 0.23 - drift * 1.4) * 0.32;
        float distanceToPlayer = distance(worldXZ, playerPos);
        float distortedDistance = distanceToPlayer + (broad - 0.5) * 3.4;
        float reveal = 1.0 - smoothstep(revealRadius - 1.5, revealRadius + 1.8, distortedDistance);
        float farAlpha = mix(0.25, 0.64, broad) * (1.0 - reveal) * (1.0 - clearAll);
        vec3 color = mix(fogColor.rgb * 0.72, fogColor.rgb * 1.16, broad);
        float lanternEdge = smoothstep(revealRadius - 2.0, revealRadius - 0.25, distanceToPlayer)
                          * (1.0 - smoothstep(revealRadius - 0.25, revealRadius + 1.4, distanceToPlayer));
        color += vec3(0.16, 0.11, 0.035) * lanternEdge * (1.0 - clearAll);
        float alpha = farAlpha;

        for (int i = 0; i < ${RED_FOG_SLOTS}; i++) {
          vec4 zone = redFog[i];
          float redNoise = noise(worldXZ * 0.24 + vec2(time * 0.035, -time * 0.022) + zone.xy * 0.08);
          float redDistance = distance(worldXZ, zone.xy) + (redNoise - 0.5) * 1.7;
          float red = 1.0 - smoothstep(zone.z * 0.18, zone.z, redDistance);
          float threat = zone.w * (0.86 + sin(time * 1.6 + float(i)) * 0.14);
          float redAlpha = red * threat * 0.56;
          alpha = max(alpha, redAlpha);
          color = mix(color, mix(vec3(0.25, 0.025, 0.06), vec3(0.55, 0.06, 0.13), redNoise), red * threat * 0.88);
        }
        gl_FragColor = vec4(color, min(alpha * opacityScale, 0.78));
      }
    `,
  });
}

function createHazeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 worldXZ;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        worldXZ = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec2 worldXZ;
      uniform float time;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float mist = noise(worldXZ * 0.12 + vec2(time * 0.012, -time * 0.008));
        gl_FragColor = vec4(0.42, 0.51, 0.62, 0.018 + mist * 0.045);
      }
    `,
  });
}

/** Layered local fog: distance fog remains global, exploration and threat are explicit masks. */
export class FogSystem {
  private readonly redFog = Array.from({ length: RED_FOG_SLOTS }, () => new Vector4(999, 999, 0, 0));
  private readonly mainMaterial = createFogMaterial(this.redFog, 1);
  private readonly hazeMaterial = createHazeMaterial();
  private readonly mainPlane: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly hazePlane: Mesh<PlaneGeometry, ShaderMaterial>;
  private clearTarget = 0;
  private clearCurrent = 0;

  setExplorationEnabled(enabled: boolean): void {
    this.clearTarget = enabled ? 0 : 1;
    this.clearCurrent = this.clearTarget;
    this.hazePlane.visible = enabled;
  }

  constructor(scene: Scene) {
    this.mainPlane = new Mesh(new PlaneGeometry(58, 58), this.mainMaterial);
    this.mainPlane.rotation.x = -Math.PI / 2;
    this.mainPlane.position.y = VISUAL_TUNING.fogHeight;
    this.mainPlane.renderOrder = 8;
    this.hazePlane = new Mesh(new PlaneGeometry(58, 58), this.hazeMaterial);
    this.hazePlane.rotation.x = -Math.PI / 2;
    this.hazePlane.position.y = 0.32;
    this.hazePlane.renderOrder = 6;
    scene.add(this.hazePlane, this.mainPlane);
  }

  setRedFogZone(index: number, x: number, z: number, radius: number, intensity = 1): void {
    const zone = this.redFog[index];
    if (zone) zone.set(x, z, radius, intensity);
  }

  clear(): void {
    this.clearTarget = 1;
    for (const zone of this.redFog) zone.set(999, 999, 0, 0);
    this.hazePlane.visible = false;
  }

  update(deltaTime: number, elapsed: number, playerX: number, playerZ: number, revealRadius: number): void {
    this.clearCurrent += (this.clearTarget - this.clearCurrent) * (1 - Math.exp(-deltaTime * 1.8));
    this.mainMaterial.uniforms.playerPos!.value.set(playerX, playerZ);
    this.mainMaterial.uniforms.revealRadius!.value = revealRadius;
    this.mainMaterial.uniforms.clearAll!.value = this.clearCurrent;
    this.mainMaterial.uniforms.time!.value = elapsed;
    this.hazeMaterial.uniforms.time!.value = elapsed;
  }

  setTheme(color: number): void {
    const fog = this.mainMaterial.uniforms.fogColor?.value as Vector4 | undefined;
    if (fog) fog.set(((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1);
  }

  reset(): void {
    this.clearTarget = 0;
    this.clearCurrent = 0;
    for (const zone of this.redFog) zone.set(999, 999, 0, 0);
  }

  dispose(): void {
    this.mainPlane.removeFromParent();
    this.hazePlane.removeFromParent();
    this.mainPlane.geometry.dispose();
    this.hazePlane.geometry.dispose();
    this.mainMaterial.dispose();
    this.hazeMaterial.dispose();
  }
}
