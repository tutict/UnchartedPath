import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide,
  Group, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, SRGBColorSpace, Vector3,
  type PerspectiveCamera,
} from "three";
import { disposeGroup } from "./disposeGroup";

const UP = new Vector3(0, 1, 0);

/** Displays the current reachable wall approach point, without owning chapter progress. */
export class WallGuide {
  readonly root = new Group();
  private readonly target = new Group();
  private readonly direction = new Vector3();
  private readonly glow = new MeshBasicMaterial({
    color: 0xffdf91, transparent: true, opacity: 0.8, side: DoubleSide,
    depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false,
  });
  private readonly arrow: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly dashes: Mesh<CylinderGeometry, MeshBasicMaterial>[] = [];
  private readonly labelCanvas = document.createElement("canvas");
  private readonly labelTexture: CanvasTexture;
  private readonly label: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private layer = -1;

  constructor(parent: Group) {
    this.root.name = "wall-guide";
    this.root.visible = false;
    this.target.name = "wall-guide-target";
    const arrowGeometry = new BufferGeometry();
    arrowGeometry.setAttribute("position", new BufferAttribute(new Float32Array([
      0,0,-0.6, -0.35,0,0.08, 0.35,0,0.08,
      -0.12,0,0.08, -0.12,0,0.5, 0.12,0,0.5, 0.12,0,0.08,
    ]), 3));
    arrowGeometry.setIndex([0,1,2,3,4,5,3,5,6]);
    this.arrow = new Mesh(arrowGeometry, this.glow);
    this.arrow.name = "wall-guide-arrow";
    this.arrow.renderOrder = 8;
    const dashGeometry = new CylinderGeometry(0.045, 0.045, 1, 5);
    for (let i = 0; i < 6; i++) {
      const dash = new Mesh(dashGeometry, this.glow);
      dash.renderOrder = 8;
      this.dashes.push(dash);
      this.root.add(dash);
    }
    const ring = new Mesh(new RingGeometry(0.8, 1, 40), this.glow);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 8;
    this.labelCanvas.width = 256;
    this.labelCanvas.height = 64;
    this.labelTexture = new CanvasTexture(this.labelCanvas);
    this.labelTexture.colorSpace = SRGBColorSpace;
    this.labelTexture.minFilter = LinearFilter;
    this.labelTexture.generateMipmaps = false;
    this.label = new Mesh(new PlaneGeometry(4.8, 1.2), new MeshBasicMaterial({
      map: this.labelTexture, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
    }));
    this.label.position.y = 1.2;
    this.label.renderOrder = 9;
    this.target.add(ring, this.label);
    this.root.add(this.arrow, this.target);
    parent.add(this.root);
  }

  show(layer: number, position: Vector3): void {
    this.root.visible = true;
    this.target.position.copy(position);
    if (layer === this.layer) return;
    this.layer = layer;
    const context = this.labelCanvas.getContext("2d");
    if (!context) throw new Error("Unable to render wall guidance.");
    context.clearRect(0, 0, 256, 64);
    context.fillStyle = "rgba(8, 18, 28, 0.88)";
    context.fillRect(0, 0, 256, 64);
    context.strokeStyle = "#e8c47b";
    context.strokeRect(1, 1, 254, 62);
    context.fillStyle = "#ffe2a1";
    context.textAlign = "center";
    context.font = "bold 20px system-ui, sans-serif";
    context.fillText(`北侧第 ${layer + 1} 层破壁点`, 128, 26);
    context.font = "16px system-ui, sans-serif";
    context.fillText("A / 鼠标左键 · 重击", 128, 51);
    this.labelTexture.needsUpdate = true;
  }

  hide(): void { this.root.visible = false; }

  update(player: Vector3, camera: PerspectiveCamera, elapsed: number): void {
    if (!this.root.visible) return;
    this.label.quaternion.copy(camera.quaternion);
    this.glow.opacity = 0.68 + Math.sin(elapsed * 6) * 0.22;
    this.direction.copy(this.target.position).sub(player).setY(0);
    const distance = this.direction.length();
    this.arrow.visible = distance > 2.7;
    for (const dash of this.dashes) dash.visible = distance > 2.7;
    if (distance <= 2.7) return;
    this.direction.divideScalar(distance);
    this.arrow.position.copy(player).addScaledVector(this.direction, 1.8).setY(0.15);
    this.arrow.rotation.y = Math.atan2(-this.direction.x, -this.direction.z);
    this.arrow.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.07);
    const span = Math.min(distance - 2.4, 12);
    for (const [i, dash] of this.dashes.entries()) {
      dash.position.copy(player).addScaledVector(this.direction, 1.4 + (i + 0.5) * span / 6).setY(0.13);
      dash.quaternion.setFromUnitVectors(UP, this.direction);
      dash.scale.y = span / 6 * 0.44;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    disposeGroup(this.root);
  }
}
