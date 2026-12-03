import {
  AdditiveBlending, Box3, BoxGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, MathUtils,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, NearestFilter,
  PlaneGeometry, RingGeometry, SRGBColorSpace, TorusGeometry, Vector3,
} from "three";
import { disposeGroup } from "./disposeGroup";

export type EnvironmentTheme = "ruins" | "wilderness" | "frontier" | "battle" | "finale";

export interface ArenaBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function randomSeed(seed: number): () => number {
  let value = seed;
  return () => { value = (value * 1664525 + 1013904223) >>> 0; return value / 4294967296; };
}

function createGroundTexture(theme: EnvironmentTheme): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot draw chapter ground.");
  const random = randomSeed(0x51a7);
  ctx.fillStyle = { ruins: "#313b49", wilderness: "#895035", frontier: "#383148", battle: "#102630", finale: "#29433b" }[theme];
  ctx.fillRect(0, 0, 512, 512);
  if (theme === "ruins") {
    for (let y = 0; y < 512; y += 32) for (let x = 0; x < 512; x += 32) {
      const tone = 43 + Math.floor(random() * 22);
      ctx.fillStyle = `rgb(${tone},${tone + 9},${tone + 18})`;
      ctx.fillRect(x + 1, y + 1, 30, 30);
      ctx.fillStyle = "#1b252e"; ctx.fillRect(x, y + 30, 32, 2);
      ctx.fillStyle = "#69717a"; ctx.fillRect(x + 2, y + 2, 28, 1);
    }
  } else if (theme === "wilderness") {
    const sunset = ctx.createLinearGradient(0, 0, 385, 512);
    sunset.addColorStop(0, "#cc8957"); sunset.addColorStop(0.54, "#ac7045"); sunset.addColorStop(1, "#6b4236");
    ctx.fillStyle = sunset; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 130; i++) {
      const x = random() * 512, y = random() * 512, width = 14 + random() * 122;
      ctx.strokeStyle = i % 3 ? "#f6bf7c36" : "#68362644";
      ctx.lineWidth = i % 4 === 0 ? 3.5 : 1;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + width * 0.37, y - 9, x + width * 0.68, y + 11, x + width, y + 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "#ffcf8a72";
    for (const radius of [27, 42, 63]) {
      ctx.lineWidth = radius === 42 ? 2 : 1;
      ctx.beginPath(); ctx.arc(256, 256, radius, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (theme === "frontier") {
    ctx.fillStyle = "#282634"; ctx.fillRect(168, 0, 176, 512);
    for (let y = 0; y < 512; y += 23) for (let x = 166; x < 344; x += 33) {
      const start = x + (y % 2 ? 13 : 0);
      ctx.fillStyle = ["#51435b", "#685467", "#433a50"][Math.floor(random() * 3)]!;
      ctx.fillRect(start, y, Math.min(31, 350 - start), 20);
      ctx.fillStyle = "#b6857955"; ctx.fillRect(start, y, Math.min(31, 350 - start), 1);
    }
    for (const x of [157, 356]) {
      ctx.fillStyle = "#b781a16b"; ctx.fillRect(x, 0, 1, 512);
      ctx.fillStyle = "#5a42555c"; ctx.fillRect(x - 2, 0, 5, 512);
    }
  } else {
    ctx.strokeStyle = theme === "finale" ? "#426b54" : "#22545b"; ctx.lineWidth = 1;
    for (let x = 0; x < 512; x += 16) {
      ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,512); ctx.moveTo(0,x); ctx.lineTo(512,x); ctx.stroke();
    }
    ctx.strokeStyle = "#45b9aa"; ctx.lineWidth = 2;
    for (let radius = 40; radius <= 200; radius += 40) { ctx.beginPath(); ctx.arc(256, 230, radius, 0, Math.PI * 2); ctx.stroke(); }
    for (let i=0;i<64;i++) {
      const a=i*Math.PI/32; ctx.beginPath(); ctx.moveTo(256+Math.cos(a)*194,230+Math.sin(a)*194);
      ctx.lineTo(256+Math.cos(a)*202,230+Math.sin(a)*202); ctx.stroke();
    }
  }
  for (let i = 0; i < 3800; i++) {
    ctx.fillStyle = theme === "ruins" && i % 5 === 0 ? "rgba(84,112,69,0.4)" : `rgba(225,215,181,${random() * 0.09})`;
    ctx.fillRect(Math.floor(random()*512),Math.floor(random()*512),1+Math.floor(random()*3),1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace; texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter; texture.generateMipmaps = false;
  return texture;
}

/** GameScene supplies an exclusive group. Each theme owns every resource inside it. */
export class EnvironmentRenderer {
  private theme: EnvironmentTheme | null = null;
  private readonly animated: Mesh[] = [];
  private readonly groundObstacles: Box3[] = [];
  constructor(private readonly group: Group) {}

  setTheme(theme: EnvironmentTheme): void {
    if (this.theme === theme) return;
    this.dispose(); this.theme = theme; this.group.name = `chapter-theme-${theme}`;
    const ground = new Mesh(new PlaneGeometry(62, 56), new MeshStandardMaterial({ map: createGroundTexture(theme), roughness: 0.95, metalness: theme === "battle" ? 0.3 : 0.03 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.045, 0);
    ground.name = `ground-${theme}`; this.group.add(ground);
    if (theme === "ruins") this.ruins();
    else if (theme === "wilderness") this.wilderness();
    else if (theme === "frontier") this.frontier();
    else this.battle(theme === "finale");
    this.group.updateWorldMatrix(true, true);
    for (const prop of this.group.children) {
      if (prop === ground) continue;
      const bounds = new Box3().setFromObject(prop);
      if (bounds.min.y <= 1.25 && bounds.max.y >= 0) this.groundObstacles.push(bounds);
    }
  }

  legalSpawn(x: number, z: number, bounds: ArenaBounds, target: Vector3, margin: number): Vector3 {
    const minX = bounds.minX + margin, maxX = bounds.maxX - margin;
    const minZ = bounds.minZ + margin, maxZ = bounds.maxZ - margin;
    const originX = MathUtils.clamp(x, minX, maxX);
    const originZ = MathUtils.clamp(z, minZ, maxZ);
    const isOpen = (x: number, z: number) => this.groundObstacles.every(box =>
      x < box.min.x - margin || x > box.max.x + margin || z < box.min.z - margin || z > box.max.z + margin);

    if (isOpen(originX, originZ)) return target.set(originX, 0, originZ);
    // Probe from the requested point toward the nearest open space before using the arena center.
    for (let radius = 0.75; radius <= 6; radius += 0.75) {
      for (let step = 0; step < 16; step++) {
        const angle = step * Math.PI / 8;
        const candidateX = MathUtils.clamp(originX + Math.cos(angle) * radius, minX, maxX);
        const candidateZ = MathUtils.clamp(originZ + Math.sin(angle) * radius, minZ, maxZ);
        if (isOpen(candidateX, candidateZ)) return target.set(candidateX, 0, candidateZ);
      }
    }
    // All current arenas reserve an open center for gameplay.
    return target.set(MathUtils.clamp(0, minX, maxX), 0, MathUtils.clamp(0, minZ, maxZ));
  }

  update(time: number): void {
    for (const [index, mesh] of this.animated.entries()) {
      mesh.position.y = 3.3 + Math.sin(time * 1.6 + index) * 0.18; mesh.rotation.z = time * 0.3;
    }
  }

  dispose(): void {
    disposeGroup(this.group);
    this.animated.length = 0;
    this.groundObstacles.length = 0;
    this.theme = null;
  }

  private ruins(): void {
    const random = randomSeed(17), stone = new MeshStandardMaterial({ color: 0x677080, roughness: 1 });
    const pillar = new CylinderGeometry(0.42,0.62,1,6), box = new BoxGeometry(1,1,1);
    for (let i=0;i<22;i++) {
      const angle=i*Math.PI*2/22, radius=13+random()*9, height=0.7+random()*3.8;
      const column=new Mesh(pillar,stone); column.position.set(Math.cos(angle)*radius,height/2,Math.sin(angle)*radius); column.scale.y=height;
      this.group.add(column);
      const cap=new Mesh(box,stone); cap.position.copy(column.position); cap.position.y=height+0.1;
      cap.scale.set(1.3,0.28,1.3); cap.rotation.y=angle; this.group.add(cap);
      if (i % 7 === 0) {
        const lintel=new Mesh(box,stone); lintel.position.copy(cap.position); lintel.position.x+=1.4;
        lintel.scale.set(3.6,0.42,0.8); lintel.rotation.z=-0.12; this.group.add(lintel);
      }
    }
    this.deadTrees(6, 0x27313b, false);
  }

  private wilderness(): void {
    const stone = new MeshStandardMaterial({ color: 0x735044, roughness: 1 });
    const dune = new MeshStandardMaterial({ color: 0x9d623d, roughness: 0.98 });
    const glow = new MeshStandardMaterial({ color: 0xffb458, emissive: 0xff9d34, emissiveIntensity: 2 });
    const pillar = new CylinderGeometry(0.32, 0.56, 2.7, 6);
    const block = new BoxGeometry(1, 1, 1);
    const crystal = new IcosahedronGeometry(0.48, 0);
    const rock = new IcosahedronGeometry(1, 0);
    for (let index = 0; index < 12; index++) {
      const angle = (index + 0.5) * Math.PI / 6;
      const x = Math.cos(angle) * 20.1, z = Math.sin(angle) * 20.1;
      const column = new Mesh(pillar, stone);
      column.position.set(x, 1.35, z);
      const base = new Mesh(block, stone);
      base.position.set(x, 0.17, z); base.scale.set(1.35, 0.34, 1.35);
      const lamp = new Mesh(crystal, glow);
      lamp.position.set(x, 3.3, z); this.animated.push(lamp);
      this.group.add(base, column, lamp);
    }
    for (let index = 0; index < 26; index++) {
      const angle = index * Math.PI / 13, radius = 24 + Math.sin(index * 7) * 2;
      const drift = new Mesh(rock, index % 3 ? dune : stone);
      drift.position.set(Math.cos(angle) * radius, 0.5, Math.sin(angle) * radius);
      drift.scale.set(4 + index % 4, 1.2 + index % 3 * 0.6, 3.1);
      drift.rotation.y = angle + 0.6;
      this.group.add(drift);
    }
  }

  private frontier(): void {
    const random = randomSeed(43);
    const rock = new IcosahedronGeometry(1, 0);
    const stone = new MeshStandardMaterial({ color: 0x64526b, roughness: 1 });
    const wood = new MeshStandardMaterial({ color: 0x61433d, roughness: 0.9 });
    const banner = new MeshStandardMaterial({ color: 0x7a3f64, side: DoubleSide, roughness: 0.95 });
    const pole = new CylinderGeometry(0.08, 0.13, 4.4, 5);
    const cloth = new PlaneGeometry(0.95, 2.35, 2, 3);
    for (let i = 0; i < 26; i++) {
      const debris = new Mesh(rock, stone);
      const size = 0.3 + random() * 1.2, side = i % 2 ? 1 : -1;
      const x = side * (8 + random() * 13), z = 19 - random() * 40;
      debris.position.set(x, size * 0.35, z);
      debris.scale.set(size * 1.7, size, size);
      debris.rotation.y = random() * 6;
      this.group.add(debris);
      if (i % 4 > 1) continue;
      const standard = new Mesh(pole, wood), pennant = new Mesh(cloth, banner);
      standard.position.set(x, 2.2, z);
      standard.rotation.z = side * 0.13;
      pennant.position.set(x - side * 0.73, 3.05, z);
      pennant.rotation.set(-0.18, side * 0.59, side * 0.15);
      this.group.add(standard, pennant);
    }
    this.deadTrees(10, 0x45303d, true);
  }

  private deadTrees(count:number,color:number,long:boolean):void {
    const branch=new CylinderGeometry(0.07,0.16,1,5),mat=new MeshStandardMaterial({color,roughness:1});
    for(let i=0;i<count;i++) {
      const x=(i%2?1:-1)*(15+i%3),z=long?8-i*3.7:Math.sin(i*2.4)*17;
      const trunk=new Mesh(branch,mat); trunk.position.set(x,1.25,z); trunk.scale.y=2.5; this.group.add(trunk);
      for(const side of [-1,1]) {
        const limb=new Mesh(branch,mat); limb.position.set(x+side*0.35,2,z); limb.rotation.z=side*0.9;
        limb.scale.set(0.6,1.4,0.6); this.group.add(limb);
      }
    }
  }

  private battle(finale:boolean):void {
    const mat=new MeshStandardMaterial({color:finale?0x547361:0x244354,metalness:0.65,roughness:0.35});
    const box=new BoxGeometry(0.8,2.7,0.8), ring=new TorusGeometry(1,0.055,4,24);
    const glow=new MeshBasicMaterial({color:finale?0xfde9a9:0x45f4d1,transparent:true,opacity:0.85,blending:AdditiveBlending,toneMapped:false});
    for(let i=0;i<12;i++) {
      const a=i*Math.PI/6,x=Math.cos(a)*21,z=Math.sin(a)*21;
      const tower=new Mesh(box,mat); tower.position.set(x,1.35,z); this.group.add(tower);
      const halo=new Mesh(ring,glow); halo.rotation.x=Math.PI/2; halo.position.set(x,3.3,z);
      this.group.add(halo); this.animated.push(halo);
    }
    const altar=new Mesh(new RingGeometry(4.4,4.65,64),glow); altar.rotation.x=-Math.PI/2; altar.position.set(0,0.025,-2); this.group.add(altar);
  }
}
