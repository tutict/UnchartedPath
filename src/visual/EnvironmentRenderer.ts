import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, NearestFilter,
  PlaneGeometry, RingGeometry, SRGBColorSpace, TorusGeometry,
} from "three";
import { disposeGroup } from "./disposeGroup";

export type EnvironmentTheme = "ruins" | "dojo" | "desert" | "battle" | "finale";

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
  ctx.fillStyle = { ruins: "#313b49", dojo: "#441d1b", desert: "#78613d", battle: "#102630", finale: "#29433b" }[theme];
  ctx.fillRect(0, 0, 512, 512);
  if (theme === "ruins") {
    for (let y = 0; y < 512; y += 32) for (let x = 0; x < 512; x += 32) {
      const tone = 43 + Math.floor(random() * 22);
      ctx.fillStyle = `rgb(${tone},${tone + 9},${tone + 18})`;
      ctx.fillRect(x + 1, y + 1, 30, 30);
      ctx.fillStyle = "#1b252e"; ctx.fillRect(x, y + 30, 32, 2);
      ctx.fillStyle = "#69717a"; ctx.fillRect(x + 2, y + 2, 28, 1);
    }
  } else if (theme === "dojo") {
    for (let x = 0; x < 512; x += 24) {
      ctx.fillStyle = x % 48 ? "#58302a" : "#643730"; ctx.fillRect(x + 1, 0, 22, 512);
      ctx.strokeStyle = "#371714";
      for (let line = 0; line < 10; line++) {
        ctx.beginPath(); const offset = x + random() * 24;
        ctx.moveTo(offset, 0); ctx.bezierCurveTo(offset + 10, 160, offset - 9, 330, offset + 2, 512); ctx.stroke();
      }
    }
    ctx.strokeStyle = "#b38b43"; ctx.lineWidth = 1;
    for (let x = 32; x < 512; x += 64) ctx.strokeRect(x, 32, 64, 448);
    ctx.lineWidth = 3; ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = i * Math.PI / 4, x = 256 + Math.cos(a) * 104, y = 256 + Math.sin(a) * 104;
      if (i === 0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
    }
    ctx.stroke(); ctx.beginPath(); ctx.arc(256, 256, 76, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      ctx.save(); ctx.translate(256,256); ctx.rotate(i * Math.PI / 4);
      ctx.fillStyle = "#c9a553";
      for (let j=0;j<3;j++) ctx.fillRect(-12,-94-j*6,24,3);
      ctx.restore();
    }
  } else if (theme === "desert") {
    ctx.strokeStyle = "#493b27"; ctx.lineWidth = 1.5;
    for (let i = 0; i < 190; i++) {
      let x = random() * 512, y = random() * 512; ctx.beginPath(); ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) { x += (random() - 0.5) * 30; y += random() * 20; ctx.lineTo(x, y); }
      ctx.stroke();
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
  constructor(private readonly group: Group) {}

  setTheme(theme: EnvironmentTheme): void {
    if (this.theme === theme) return;
    this.dispose(); this.theme = theme; this.group.name = `chapter-theme-${theme}`;
    const ground = new Mesh(new PlaneGeometry(56, theme === "desert" ? 88 : 56), new MeshStandardMaterial({ map: createGroundTexture(theme), roughness: 0.95, metalness: theme === "battle" ? 0.3 : 0.03 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.045, theme === "desert" ? -11 : 0);
    ground.name = `ground-${theme}`; this.group.add(ground);
    if (theme === "ruins") this.ruins();
    else if (theme === "dojo") this.dojo();
    else if (theme === "desert") this.desert();
    else this.battle(theme === "finale");
  }

  update(time: number): void {
    for (const [index, mesh] of this.animated.entries()) {
      mesh.position.y = 3.3 + Math.sin(time * 1.6 + index) * 0.18; mesh.rotation.z = time * 0.3;
    }
  }

  dispose(): void { disposeGroup(this.group); this.animated.length = 0; this.theme = null; }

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

  private dojo(): void {
    const stone=new MeshStandardMaterial({color:0x685343,roughness:1});
    const box=new BoxGeometry(1,1,1), column=new CylinderGeometry(0.25,0.42,2.8,6);
    const glow=new MeshStandardMaterial({color:0xfc6346,emissive:0xff4b24,emissiveIntensity:2.3});
    for(let i=0;i<16;i++) {
      const a=i*Math.PI/8, x=Math.cos(a)*20.5,z=Math.sin(a)*20.5;
      const p=new Mesh(column,stone); p.position.set(x,1.4,z); this.group.add(p);
      const lantern=new Mesh(box,glow); lantern.position.set(x,2.95,z); lantern.scale.set(0.85,0.65,0.85); this.group.add(lantern);
      const roof=new Mesh(box,stone); roof.position.set(x,3.4,z); roof.scale.set(1.2,0.15,1.2); this.group.add(roof);
    }
    const wood=new MeshStandardMaterial({color:0x85582e,roughness:1});
    for(let i=0;i<8;i++) {
      const dummy=new Mesh(column,wood); dummy.position.set(i%2 ? 16.5:-16.5,1.2,-14+i*4);
      dummy.scale.set(0.9,0.8,0.9); this.group.add(dummy);
    }
    const energy=new MeshBasicMaterial({color:0xffd36c,transparent:true,opacity:0.16,side:DoubleSide,blending:AdditiveBlending,depthWrite:false});
    for(const x of [-19,19]) {
      const wall=new Mesh(new PlaneGeometry(30,3.2),energy); wall.rotation.y=Math.PI/2; wall.position.set(x,1.6,0); this.group.add(wall);
    }
  }

  private desert(): void {
    const random=randomSeed(43), rock=new IcosahedronGeometry(1,0), material=new MeshStandardMaterial({color:0x9e8357,roughness:1});
    for(let i=0;i<28;i++) {
      const mesh=new Mesh(rock,material), size=0.35+random()*1.3;
      mesh.position.set((i%2?1:-1)*(15+random()*8),size*0.4,10-random()*54);
      mesh.scale.set(size,size*0.6,size*1.3); mesh.rotation.y=random()*6; this.group.add(mesh);
    }
    this.deadTrees(12,0x584630,true);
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
