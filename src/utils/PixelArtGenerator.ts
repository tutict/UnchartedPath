import { CanvasTexture, NearestFilter, SRGBColorSpace } from "three";

const SIZE = 32;
const INK = "#171020";

export type HeroStyle = "traveler" | "fighter" | "frontier" | "medic";
export const ALLY_ROLES = ["swordsman", "hunter", "scholar", "dancer"] as const;
export type AllyRole = (typeof ALLY_ROLES)[number];
type CharacterStyle = HeroStyle | AllyRole;
type Point = readonly [number, number];
type Shades = readonly [shadow: string, base: string, light: string];
type Pose = "idle" | "walk" | "battle" | "cheer" | "windup" | "strike";
export type WeaponStyle = "staff" | "gauntlet" | "nature-staff" | "defibrillator" | "medical-kit" | "syringe" | "arrow" | "fireball" | "note" | "beacon";

const SKIN: Shades = ["#a35058", "#e5a77c", "#ffdcaa"];
const SILVER: Shades = ["#7685a4", "#b4c7df", "#f0f6ee"];
const IRON: Shades = ["#252139", "#4a5166", "#9cabb7"];
const BOOTS: Shades = ["#261928", "#57414e", "#967077"];
const WOOD: Shades = ["#432736", "#885641", "#c58a59"];
const GOLD: Shades = ["#9c492b", "#eaa245", "#ffe5a0"];
const BLUE: Shades = ["#233157", "#3c6690", "#72aabc"];
const RED: Shades = ["#602840", "#a74151", "#e87270"];
const GREEN: Shades = ["#163b3d", "#347462", "#7cbb74"];
const MINT: Shades = ["#21615e", "#3cbaaa", "#bcfff0"];
const LINEN: Shades = ["#556a81", "#accac9", "#fff6db"];
const VIOLET: Shades = ["#44274b", "#8b537c", "#db94a6"];

class Pixels {
  private readonly cells: (string | undefined)[] = new Array(SIZE * SIZE);

  rect(x: number, y: number, w: number, h: number, color: string): void {
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) this.put(col, row, color);
    }
  }

  poly(color: string, points: readonly Point[]): void {
    const top = Math.min(...points.map(point => point[1]));
    const bottom = Math.max(...points.map(point => point[1]));
    for (let y = top; y < bottom; y++) {
      const cuts: number[] = [];
      for (const [i, [ax, ay]] of points.entries()) {
        const [bx, by] = points[(i + 1) % points.length]!;
        const sample = y + 0.5;
        if ((ay <= sample && sample < by) || (by <= sample && sample < ay)) {
          cuts.push(ax + (sample - ay) * (bx - ax) / (by - ay));
        }
      }
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) {
        const left = Math.ceil(cuts[i]! - 0.5);
        const right = Math.ceil(cuts[i + 1]! - 0.5);
        this.rect(left, y, right - left, 1, color);
      }
    }
  }

  fallen(): Pixels {
    const result = new Pixels();
    for (const [index, color] of this.cells.entries()) {
      if (!color) continue;
      const x = index % SIZE;
      const y = Math.floor(index / SIZE);
      result.put(30 - y, 19 + Math.floor((x - 4) * 0.34), color);
    }
    return result;
  }

  texture(name: string, flash = false): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to render pixel character.");
    context.fillStyle = flash ? "#fff9ef" : INK;
    for (const [index, color] of this.cells.entries()) {
      if (!color) continue;
      const x = index % SIZE;
      const y = Math.floor(index / SIZE);
      context.fillRect(x - 1, y, 3, 1);
      context.fillRect(x, y - 1, 1, 3);
    }
    for (const [index, color] of this.cells.entries()) {
      if (!color) continue;
      context.fillStyle = flash ? "#fff9ef" : color;
      context.fillRect(index % SIZE, Math.floor(index / SIZE), 1, 1);
    }
    const texture = new CanvasTexture(canvas);
    texture.name = name;
    texture.colorSpace = SRGBColorSpace;
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.generateMipmaps = false;
    return texture;
  }

  private put(x: number, y: number, color: string): void {
    if (x >= 1 && x < SIZE - 1 && y >= 1 && y < SIZE - 1) this.cells[y * SIZE + x] = color;
  }
}

function face(art: Pixels, hair: Shades, y: number): void {
  art.poly(SKIN[0], [[11,y+3],[14,y],[19,y],[22,y+3],[22,y+8],[19,y+11],[15,y+10],[12,y+8]]);
  art.poly(SKIN[1], [[13,y+3],[20,y+2],[22,y+5],[21,y+8],[19,y+10],[16,y+9],[14,y+7]]);
  art.poly(SKIN[2], [[15,y+3],[20,y+3],[21,y+5],[18,y+5],[17,y+7],[15,y+6]]);
  art.poly(hair[0], [[10,y+4],[11,y+1],[14,y-1],[20,y-1],[22,y+1],[22,y+4],[19,y+3],[16,y+6],[14,y+6],[13,y+8],[11,y+7]]);
  art.poly(hair[1], [[11,y+3],[13,y],[19,y-1],[21,y+1],[19,y+2],[17,y+4],[14,y+5],[14,y+3]]);
  art.poly(hair[2], [[13,y+1],[15,y],[19,y],[17,y+2],[14,y+3]]);
  art.rect(19,y+5,2,1,INK);
  art.rect(19,y+6,1,1,"#fff0d0");
  art.rect(20,y+8,1,1,SKIN[0]);
}

function legs(art: Pixels, cloth: Shades, pose: Pose): void {
  const step = pose === "walk" || pose === "strike" ? 3 : pose === "battle" || pose === "windup" ? 1 : 0;
  art.poly(BOOTS[0], [[13,22],[17,23],[16-step,28],[17-step,30],[11-step,30],[12-step,27]]);
  art.poly(cloth[1], [[13,23],[16,23],[14-step,27],[12-step,27]]);
  art.rect(11-step,29,4,1,BOOTS[1]);
  art.poly(BOOTS[1], [[17,22],[21,22],[20+step,27],[23+step,29],[23+step,30],[17+step,30],[17+step,27]]);
  art.poly(cloth[2], [[18,23],[21,23],[20+step,27],[18+step,27]]);
  art.rect(19+step,29,3,1,BOOTS[2]);
}

function coat(art: Pixels, colors: Shades, trim: Shades, pose: Pose): void {
  const tail = pose === "walk" ? 3 : 0;
  art.poly(colors[0], [[11,12],[18,11],[21,16],[20,22],[15,27],[7-tail,28],[8-tail,23],[8,18]]);
  art.poly(colors[1], [[11,13],[15,14],[14,22],[10-tail,26],[8-tail,26],[9,20]]);
  art.poly(colors[2], [[10,15],[13,14],[12,18],[10,20]]);
  art.poly(colors[1], [[13,12],[19,12],[22,15],[21,21],[22,26],[17,28],[13,24],[15,19]]);
  art.poly(colors[2], [[16,14],[19,13],[20,15],[18,19],[19,23],[17,25],[16,21]]);
  art.poly(trim[1], [[15,14],[17,14],[16,21],[17,25],[15,24],[14,20]]);
  art.rect(15,20,6,2,WOOD[0]);
  art.rect(18,20,2,1,trim[2]);
  art.poly(trim[2], [[10,13],[14,12],[17,13],[14,15],[11,15]]);
  art.rect(21,16,2,4,colors[0]);
  art.rect(22,17,2,2,SKIN[1]);
}

function lantern(art: Pixels, pose: Pose): void {
  const swing = pose === "walk" ? 1 : 0;
  art.poly(WOOD[0], [[26,9],[28,10],[26,28],[24,29]]);
  art.poly(WOOD[2], [[26,10],[27,11],[25,25],[25,20]]);
  art.rect(23,7,5,2,WOOD[2]);
  art.rect(23+swing,8,1,3,GOLD[1]);
  art.poly(GOLD[0], [[21+swing,11],[25+swing,11],[26+swing,14],[25+swing,18],[21+swing,18],[20+swing,14]]);
  art.rect(21+swing,12,4,5,GOLD[1]);
  art.rect(22+swing,13,2,3,GOLD[2]);
  art.rect(22+swing,13,1,2,"#fffadc");
  art.rect(21+swing,17,4,1,WOOD[1]);
  art.rect(24,20,3,2,SKIN[1]);
}

function fighter(art: Pixels, pose: Pose, sword: boolean, equipped: boolean): void {
  const band = pose === "walk" ? 3 : 0;
  art.poly(RED[0], [[10,9],[15,10],[11-band,12],[6-band,15],[7-band,11]]);
  art.poly(RED[2], [[11,8],[21,8],[21,10],[9-band,11],[7-band,13],[7-band,10]]);
  art.poly(IRON[0], [[11,14],[18,12],[22,14],[23,21],[19,26],[12,24],[9,20]]);
  art.poly(RED[1], [[12,15],[17,14],[20,16],[18,23],[13,23],[11,20]]);
  art.poly(IRON[1], [[16,15],[19,15],[21,17],[19,20],[15,19]]);
  art.poly(RED[2], [[9,14],[14,13],[16,15],[14,17],[9,17],[7,16]]);
  art.poly(IRON[2], [[19,13],[23,13],[25,15],[23,17],[20,16]]);
  art.rect(13,22,8,2,WOOD[0]);
  art.rect(16,22,3,1,GOLD[2]);
  if (!equipped) {
    art.rect(8,18,4,4,RED[1]);
    art.rect(22,17,3,4,IRON[1]);
    art.rect(24,18,2,2,SKIN[1]);
    return;
  }
  if (sword) {
    const lift = pose === "cheer" ? 4 : 0;
    art.poly(SILVER[0], [[23,24-lift],[22,22-lift],[27,10-lift],[30,7-lift],[30,12-lift],[26,22-lift]]);
    art.poly(SILVER[2], [[24,21-lift],[28,11-lift],[30,8-lift],[28,15-lift],[26,21-lift]]);
    art.rect(22,22-lift,6,2,GOLD[1]);
    art.rect(24,24-lift,2,4,WOOD[1]);
    art.rect(6,18,6,5,IRON[1]);
    art.rect(7,18,3,1,IRON[2]);
  } else {
    const lift = pose === "walk" ? 2 : 0;
    art.poly(GOLD[0], [[6,17+lift],[11,17+lift],[13,20+lift],[11,24+lift],[6,25+lift],[4,21+lift]]);
    art.poly(GOLD[1], [[6,18+lift],[10,18+lift],[11,20+lift],[9,23+lift],[5,22+lift]]);
    art.rect(6,19+lift,3,1,GOLD[2]);
    art.poly(GOLD[0], [[23,16-lift],[28,15-lift],[30,18-lift],[28,22-lift],[23,22-lift],[21,19-lift]]);
    art.poly(GOLD[1], [[24,16-lift],[28,16-lift],[29,18-lift],[26,21-lift],[22,20-lift]]);
    art.rect(25,17-lift,3,1,GOLD[2]);
    if (lift) art.rect(30,14,1,1,"#fff2b0");
  }
}

function bow(art: Pixels, totem: boolean): void {
  art.poly(WOOD[1], [[25,5],[28,7],[30,13],[29,21],[25,28],[23,28],[27,20],[28,13],[26,9],[23,6]]);
  art.poly(totem ? GREEN[2] : GOLD[1], [[25,6],[28,9],[29,13],[28,16],[27,12],[26,10],[24,8]]);
  art.poly("#d0d0a1", [[24,7],[25,7],[23,25],[25,27],[23,28],[22,25]]);
  art.rect(21,17,5,2,SKIN[1]);
  if (totem) {
    art.rect(28,11,2,2,MINT[2]);
    art.rect(27,20,2,2,GREEN[2]);
    art.rect(25,24,2,1,GREEN[2]);
  }
}

function crown(art: Pixels): void {
  art.poly(WOOD[2], [[11,9],[8,6],[7,3],[9,2],[10,5],[12,6],[12,4],[14,4],[14,8]]);
  art.poly(WOOD[1], [[18,8],[20,6],[20,3],[22,2],[22,5],[24,4],[25,2],[26,3],[25,6],[22,8]]);
  art.poly(GREEN[2], [[11,5],[9,3],[11,1],[14,1],[14,3]]);
  art.poly(MINT[2], [[18,4],[18,2],[22,1],[21,4],[19,5]]);
  art.rect(13,2,1,1,"#fff8c6");
}

function medic(art: Pixels, pose: Pose, equipped: boolean): void {
  art.poly(LINEN[0], [[5,13],[7,11],[13,11],[15,14],[14,23],[5,23],[3,21],[3,15]]);
  art.poly(LINEN[2], [[5,14],[12,14],[12,21],[5,21]]);
  art.rect(7,15,2,5,"#e94f5c");
  art.rect(5,17,6,2,"#e94f5c");
  coat(art, LINEN, MINT, pose);
  art.poly(LINEN[2], [[13,12],[14,9],[20,9],[21,12],[19,14],[16,14]]);
  art.rect(18,11,2,1,GOLD[2]);
  if (!equipped) return;
  art.poly(MINT[0], [[22,14],[28,15],[29,20],[26,24],[22,22],[20,18]]);
  art.poly(MINT[1], [[23,15],[27,16],[28,20],[26,22],[22,20],[22,17]]);
  art.poly(MINT[2], [[23,16],[27,16],[27,18],[24,19],[22,18]]);
  art.rect(24,19,2,1,"#f3ffde");
  art.poly(IRON[1], [[4,23],[7,21],[11,22],[12,26],[7,27],[4,25]]);
  art.rect(6,22,4,1,MINT[2]);
  art.poly(MINT[2], pose === "walk"
    ? [[3,23],[5,21],[4,19],[6,18],[5,21],[6,22],[4,24]]
    : [[3,25],[5,24],[4,22],[5,22],[6,25],[3,26]]);
}

function fan(art: Pixels, pose: Pose): void {
  const rise = pose === "cheer" ? 4 : 0;
  art.poly(VIOLET[1], [[22,20-rise],[22,15-rise],[25,13-rise],[29,14-rise],[30,18-rise],[25,22-rise]]);
  art.poly(VIOLET[2], [[23,16-rise],[26,14-rise],[29,15-rise],[28,17-rise],[25,18-rise]]);
  art.rect(24,19-rise,3,1,GOLD[2]);
  art.rect(23,21-rise,1,2,WOOD[1]);
}

function drawCharacter(style: CharacterStyle, pose: Pose, equipped = true): Pixels {
  const art = new Pixels();
  const cloth = style === "frontier" || style === "hunter" ? GREEN : style === "fighter" || style === "swordsman" ? RED : BLUE;
  legs(art, cloth, pose);
  switch (style) {
    case "traveler":
      coat(art, BLUE, MINT, pose);
      face(art, SILVER, 5);
      if (equipped) lantern(art, pose);
      break;
    case "fighter":
    case "swordsman":
      face(art, IRON, style === "fighter" ? 7 : 6);
      fighter(art, pose, style === "swordsman", equipped);
      break;
    case "frontier":
    case "hunter":
      coat(art, GREEN, GOLD, pose);
      face(art, WOOD, 6);
      if (style === "frontier") crown(art);
      else art.poly(GREEN[2], [[10,9],[11,4],[15,2],[20,4],[22,7],[19,6],[14,8]]);
      if (equipped) bow(art, style === "frontier");
      break;
    case "medic":
      medic(art, pose, equipped);
      face(art, SILVER, 4);
      break;
    case "scholar":
      coat(art, VIOLET, GOLD, pose);
      face(art, SILVER, 6);
      art.poly(VIOLET[1], [[8,9],[11,6],[12,3],[19,2],[22,6],[24,7],[20,9],[16,8],[11,10]]);
      art.rect(13,5,7,1,VIOLET[2]);
      art.poly(WOOD[0], [[21,17],[29,16],[30,22],[25,24],[21,22]]);
      art.poly(GOLD[2], [[21,17],[25,18],[29,17],[29,21],[25,22],[21,21]]);
      art.rect(24,18,1,4,GOLD[0]);
      break;
    case "dancer":
      art.poly(VIOLET[0], [[12,8],[16,5],[21,6],[20,13],[22,19],[19,24],[10,22],[11,16],[9,11]]);
      coat(art, VIOLET, GOLD, pose);
      face(art, ["#4b2348","#874356","#cc695b"], 6);
      art.rect(14,7,7,1,GOLD[2]);
      art.rect(21,12,2,2,GOLD[1]);
      fan(art, pose);
      break;
  }
  if (pose === "windup" || pose === "strike") {
    const raised = pose === "windup";
    const sleeve = style === "medic" ? LINEN : cloth;
    art.poly(sleeve[1], raised
      ? [[18,16],[20,12],[23,11],[25,14],[23,18],[20,19]]
      : [[18,16],[23,16],[26,19],[24,22],[20,20]]);
    art.rect(raised ? 23 : 25, raised ? 12 : 19, 2, 2, SKIN[2]);
  }
  if (pose === "cheer") {
    art.poly(GOLD[2], [[5,11],[6,8],[7,11],[10,12],[7,13],[6,16],[5,13],[2,12]]);
    art.rect(6,11,1,2,"#fffadc");
  }
  return art;
}

export function createHeroFrames(style: HeroStyle) {
  return {
    idle: drawCharacter(style, "idle").texture(`${style}-idle`),
    walk: drawCharacter(style, "walk").texture(`${style}-walk`),
    attack: [
      drawCharacter(style, "windup", false).texture(`${style}-attack-windup`),
      drawCharacter(style, "strike", false).texture(`${style}-attack-strike`),
    ] as const,
  };
}

export function createAllyFrames(role: AllyRole) {
  const combat = drawCharacter(role, "battle");
  return {
    battle: combat.texture(`${role}-battle`),
    fallen: combat.fallen().texture(`${role}-fallen`),
    walk: drawCharacter(role, "walk").texture(`${role}-walk`),
  };
}

export function createWeaponTexture(style: WeaponStyle): CanvasTexture {
  const art = new Pixels();
  switch (style) {
    case "staff":
      art.poly(WOOD[0], [[11,29],[9,28],[21,6],[23,7]]);
      art.poly(WOOD[2], [[11,27],[21,8],[22,8],[12,27]]);
      art.poly(GOLD[1], [[19,8],[18,4],[21,2],[25,3],[27,6],[25,10],[22,11]]);
      art.rect(21,4,3,4,GOLD[2]);
      art.rect(22,4,1,2,"#fffadc");
      break;
    case "gauntlet":
      art.poly(GOLD[0], [[8,11],[11,7],[21,6],[25,10],[27,18],[22,24],[12,24],[6,19]]);
      art.poly(GOLD[1], [[9,12],[12,8],[21,8],[24,12],[24,18],[20,22],[12,21],[8,18]]);
      art.rect(11,10,10,2,GOLD[2]);
      for (let x = 11; x <= 20; x += 3) art.rect(x,13,2,3,GOLD[0]);
      art.rect(12,22,9,4,RED[1]);
      art.rect(13,23,7,1,RED[2]);
      break;
    case "nature-staff":
      art.poly(WOOD[0], [[12,29],[10,28],[18,11],[21,11]]);
      art.poly(WOOD[2], [[12,27],[19,12],[20,13],[13,28]]);
      art.poly(WOOD[1], [[10,7],[14,3],[24,4],[28,8],[25,14],[16,15],[10,11]]);
      art.poly(WOOD[2], [[12,7],[16,5],[24,6],[25,10],[19,12],[13,10]]);
      art.poly(GREEN[1], [[12,4],[15,2],[18,4],[16,7],[12,7]]);
      art.poly(GREEN[2], [[23,3],[27,2],[28,5],[24,8],[22,7]]);
      art.rect(19,8,3,3,MINT[2]);
      art.rect(16,19,3,2,GREEN[2]);
      break;
    case "defibrillator":
      art.poly(IRON[0], [[8,11],[12,8],[24,9],[26,12],[25,21],[12,23],[7,19]]);
      art.poly(MINT[1], [[10,12],[13,10],[23,11],[24,18],[20,20],[11,19]]);
      art.rect(12,12,10,2,MINT[2]);
      art.rect(14,21,5,6,IRON[1]);
      art.poly(MINT[2], [[7,9],[10,5],[9,3],[13,4],[10,8],[11,11],[8,13]]);
      break;
    case "medical-kit":
      art.rect(11,6,10,3,LINEN[0]);
      art.rect(12,7,8,1,LINEN[2]);
      art.rect(6,10,21,17,LINEN[0]);
      art.rect(8,11,17,13,LINEN[2]);
      art.rect(14,13,4,10,RED[2]);
      art.rect(11,16,10,4,RED[2]);
      art.rect(9,25,15,1,LINEN[1]);
      break;
    case "syringe":
      art.poly(IRON[2], [[8,27],[6,26],[18,7],[20,8]]);
      art.poly(MINT[1], [[9,21],[17,7],[24,11],[16,25]]);
      art.poly(MINT[2], [[11,19],[17,9],[20,11],[14,22]]);
      art.poly(LINEN[2], [[17,5],[20,2],[27,6],[26,9],[23,8],[20,6]]);
      art.rect(9,25,2,4,SILVER[2]);
      art.rect(15,15,4,1,IRON[1]);
      break;
    case "arrow":
      art.poly(WOOD[2], [[5,27],[4,25],[24,5],[26,7]]);
      art.poly(SILVER[2], [[21,4],[29,2],[27,11],[25,6]]);
      art.poly(GREEN[2], [[4,22],[2,18],[9,23],[10,28],[6,27]]);
      break;
    case "fireball":
      art.poly(RED[1], [[6,24],[10,13],[8,6],[14,9],[19,3],[21,12],[26,14],[27,23],[22,28],[12,29]]);
      art.poly(GOLD[1], [[10,24],[12,15],[15,10],[17,15],[22,13],[25,23],[21,26],[14,27]]);
      art.poly(GOLD[2], [[14,24],[15,18],[19,16],[22,22],[20,25],[16,26]]);
      break;
    case "note":
      art.rect(12,6,3,16,VIOLET[2]);
      art.rect(23,4,3,16,VIOLET[2]);
      art.poly(GOLD[2], [[12,6],[26,3],[26,7],[12,10]]);
      art.poly(VIOLET[2], [[5,22],[9,19],[14,20],[15,25],[11,28],[6,27]]);
      art.poly(MINT[2], [[17,19],[21,16],[25,17],[26,21],[22,24],[18,23]]);
      break;
    case "beacon":
      art.poly(RED[1], [[9,7],[15,7],[17,10],[20,7],[26,7],[29,12],[27,18],[18,27],[7,18],[5,12]]);
      art.rect(15,11,4,9,GOLD[2]);
      art.rect(15,22,4,3,GOLD[2]);
      break;
  }
  return art.texture(`weapon-${style}`);
}

export function createAllyCheerFrames(role: AllyRole) {
  return [
    drawCharacter(role, "battle").texture(`${role}-finale`),
    drawCharacter(role, "cheer").texture(`${role}-cheer`),
  ] as const;
}

export function createBossFrames() {
  const art = new Pixels();
  art.poly("#33213e", [[8,13],[12,9],[21,9],[25,13],[30,20],[28,25],[24,25],[24,30],[18,30],[17,26],[15,26],[14,30],[7,30],[7,25],[3,25],[2,21]]);
  art.poly("#5d2d57", [[9,13],[13,10],[21,11],[25,15],[24,25],[20,27],[12,26],[7,22]]);
  art.poly("#b84658", [[8,14],[12,12],[14,15],[12,20],[6,23],[3,21],[5,17]]);
  art.poly("#8e3d58", [[22,12],[27,15],[29,20],[27,23],[23,22],[20,18]]);
  art.poly("#8e5267", [[11,12],[13,9],[12,5],[9,2],[8,3],[9,8],[7,11],[8,15]]);
  art.poly("#d58d8a", [[9,3],[11,5],[12,9],[10,10],[10,7]]);
  art.poly("#854861", [[21,11],[22,6],[26,2],[28,2],[27,7],[25,10],[26,15]]);
  art.poly("#d58d8a", [[23,7],[26,3],[27,3],[25,7],[24,10],[22,11]]);
  art.poly("#aa3552", [[12,9],[17,7],[21,9],[24,13],[22,19],[18,22],[13,19],[10,15]]);
  art.poly("#dd665f", [[12,11],[16,8],[19,9],[18,11],[14,14],[11,14]]);
  art.poly("#451d39", [[12,14],[16,15],[17,18],[14,18],[12,17]]);
  art.poly("#451d39", [[19,15],[23,13],[22,17],[19,18]]);
  art.rect(13,15,3,1,"#ffa36f");
  art.rect(20,15,2,1,"#ffe2a9");
  art.poly("#e07193", [[17,18],[20,22],[17,27],[14,22]]);
  art.poly("#ffe3c3", [[17,19],[18,21],[16,24],[16,21]]);
  art.rect(8,28,4,1,"#9d6174");
  art.rect(20,28,3,1,"#9d6174");
  return { idle: art.texture("chaos-beast"), flash: art.texture("chaos-beast-flash", true) };
}
