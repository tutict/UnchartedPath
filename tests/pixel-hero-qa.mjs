import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';

// Uses the same local browser runtime as the existing game QA scripts.
const require = createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const { chromium } = require('playwright');
const directory = 'output/playwright/pixel-hero';
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });

  const raster = await page.evaluate(async () => {
    const { createHeroFrames, createAllyFrames, createAllyCheerFrames, createBossFrames, ALLY_ROLES } = await import('/src/utils/PixelArtGenerator.ts');
    const { NearestFilter } = await import('/node_modules/.vite/deps/three.js');
    const read = texture => {
      const { image } = texture;
      const pixels = image.getContext('2d').getImageData(0, 0, image.width, image.height).data;
      const ink = (x, y) => {
        const i = (y * 32 + x) * 4;
        return pixels[i] === 23 && pixels[i + 1] === 16 && pixels[i + 2] === 32 && pixels[i + 3] === 255;
      };
      const opaque = (x, y) => x >= 0 && x < 32 && y >= 0 && y < 32 && pixels[(y * 32 + x) * 4 + 3] === 255;
      let outline = 0, exposedColor = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
        if (!opaque(x, y)) continue;
        if (ink(x, y)) outline++;
        else if ([[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([a, b]) => !opaque(a, b))) exposedColor++;
      }
      return {
        width: image.width, height: image.height,
        nearest: texture.magFilter === NearestFilter && texture.minFilter === NearestFilter,
        outline, exposedColor,
        pixels: Array.from(pixels),
      };
    };
    const heroes = ['traveler', 'fighter', 'frontier', 'medic'].map(style => {
      const frames = createHeroFrames(style);
      const idle = read(frames.idle), walk = read(frames.walk);
      // A face-level raster probe catches the collar painting over the medic's eye.
      const eye = idle.pixels.slice((9 * 32 + 19) * 4, (9 * 32 + 21) * 4);
      frames.idle.dispose();
      frames.walk.dispose();
      for (const texture of frames.attack) texture.dispose();
      return { style, idle, walk, eye };
    });
    const allies = ALLY_ROLES.map(role => {
      const { battle, fallen, walk } = createAllyFrames(role);
      const [finale, cheer] = createAllyCheerFrames(role);
      const result = { role, battle: read(battle), fallen: read(fallen), finale: read(finale), cheer: read(cheer) };
      for (const texture of [battle, fallen, walk, finale, cheer]) texture.dispose();
      return result;
    });
    const boss = createBossFrames();
    const beast = { idle: read(boss.idle), flash: read(boss.flash) };
    boss.idle.dispose();
    boss.flash.dispose();
    return { heroes, allies, beast };
  });

  const medic = raster.heroes.find(hero => hero.style === 'medic');
  assert.deepEqual(medic.eye, [23, 16, 32, 255, 23, 16, 32, 255], 'The medic collar must leave the two face-level eye pixels visible');
  const frames = [...raster.heroes.flatMap(hero => [hero.idle, hero.walk]), ...raster.allies.flatMap(ally => [ally.battle, ally.fallen, ally.finale, ally.cheer]), raster.beast.idle];
  for (const frame of frames) {
    assert.equal(frame.width, 32);
    assert.equal(frame.height, 32);
    assert.equal(frame.nearest, true);
    assert.ok(frame.outline > 30);
    assert.equal(frame.exposedColor, 0, 'Every colored silhouette edge has a one-pixel dark outline');
  }
  for (const hero of raster.heroes) assert.notDeepEqual(hero.idle.pixels, hero.walk.pixels);
  assert.equal(new Set(raster.heroes.map(hero => hero.idle.pixels.join(','))).size, 4);
  for (const ally of raster.allies) {
    assert.notDeepEqual(ally.battle.pixels, ally.fallen.pixels);
    assert.deepEqual(ally.battle.pixels, ally.finale.pixels, 'The same ally keeps its profession in the finale');
    assert.notDeepEqual(ally.finale.pixels, ally.cheer.pixels);
  }
  assert.notDeepEqual(raster.beast.idle.pixels, raster.beast.flash.pixels);

  await page.evaluate(async () => {
    const { GameScene } = await import('/src/scene/GameScene.ts');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:40';
    document.body.append(host);
    window.pixelHeroQa = { host, scene: new GameScene(host) };
  });

  const movement = [];
  for (const chapter of [1, 2, 3, 4]) {
    await page.evaluate(chapter => {
      const { scene } = window.pixelHeroQa;
      scene.setChapterTheme(chapter);
      scene.player.reset();
      for (let frame = 0; frame < 60; frame++) {
        scene.player.update(1 / 60, frame / 60);
        scene.update(1 / 60);
      }
      scene.render();
    }, chapter);
    await page.screenshot({ path: `${directory}/chapter-0${chapter}-idle-right.png` });
    const state = await page.evaluate(async () => {
      const { scene } = window.pixelHeroQa;
      const player = scene.player;
      const idle = player.sprite.material.map;
      player.move({ x: -1, y: 0 }, 0.1);
      player.update(0, Math.PI / 28);
      scene.update(1 / 60);
      scene.render();
      const left = player.sprite.material.map;
      const { Vector3 } = await import('/node_modules/.vite/deps/three.js');
      player.root.updateMatrixWorld(true);
      const shadowY = player.shadow.getWorldPosition(new Vector3()).y;
      return {
        name: left.name, left: left.repeat.x, right: idle.repeat.x,
        step: left.name.includes('walk'),
        bob: player.sprite.position.y - 2.7 * (31 / 32 - 0.5),
        rotation: player.sprite.material.rotation,
        shadowY, shadowScale: player.shadow.scale.x,
      };
    });
    assert.equal(state.left, -1);
    assert.equal(state.right, 1);
    assert.equal(state.step, true);
    assert.ok(Math.abs(state.bob - 0.12) < 1e-8);
    assert.ok(Math.abs(state.rotation - 0.05) < 1e-8);
    assert.ok(Math.abs(state.shadowY - 0.02) < 1e-8);
    assert.ok(state.shadowScale < 1);
    movement.push(state);
    await page.screenshot({ path: `${directory}/chapter-0${chapter}-walk-left.png` });
  }

  const ownership = await page.evaluate(async () => {
    const { scene } = window.pixelHeroQa;
    const player = scene.player;
    const { Vector3 } = await import('/node_modules/.vite/deps/three.js');
    player.reset(2.3);
    player.dash({ x: -1, y: 0 });
    player.move({ x: -1, y: 0 }, 0.01);
    player.update(0.01, 0);
    const trail = player.afterimages.find(image => image.life > 0);
    const map = trail.sprite.material.map;
    const left = map.repeat.x;
    player.move({ x: 1, y: 0 }, 0.3);
    player.move({ x: 1, y: 0 }, 0.2);
    player.update(0.01, 0.1);
    player.root.updateMatrixWorld(true);
    const shadowY = player.shadow.getWorldPosition(new Vector3()).y;
    const unchangedTrail = trail.sprite.material.map === map && map.repeat.x === left;
    const right = player.sprite.material.map.repeat.x;
    player.update(0.4, 0.5);
    const expired = player.afterimages.every(image => !image.sprite.visible);
    const counts = [];
    for (let cycle = 0; cycle < 5; cycle++) {
      const chapters = [];
      for (const chapter of [1, 2, 3, 4]) {
        scene.setChapterTheme(chapter);
        player.reset();
        for (const x of [-1, 1]) {
          player.move({ x, y: 0 }, 0.2);
          for (let frame = 0; frame < 4; frame++) {
            player.update(0.08, frame * 0.08);
            scene.update(0.08);
            scene.render();
          }
        }
        chapters.push({ ...scene.renderer.info.memory });
      }
      counts.push(chapters);
    }
    const textures = [...Object.values(player.textures).flat(2), ...Object.values(player.weaponTextures).flat()];
    let disposed = 0;
    for (const texture of textures) texture.addEventListener('dispose', () => disposed++);
    scene.dispose();
    window.pixelHeroQa.host.remove();
    delete window.pixelHeroQa;
    return { unchangedTrail, left, right, expired, shadowY, counts, disposed, textures: textures.length };
  });
  assert.equal(ownership.unchangedTrail, true);
  assert.equal(ownership.left, -1);
  assert.equal(ownership.right, 1);
  assert.equal(ownership.expired, true);
  assert.ok(Math.abs(ownership.shadowY - 0.02) < 1e-8);
  for (const cycle of ownership.counts.slice(2)) assert.deepEqual(cycle, ownership.counts[1], 'Repeated chapter and facing changes do not accumulate GPU resources');
  assert.equal(ownership.disposed, 44);
  assert.equal(ownership.textures, 44);
  assert.deepEqual(errors, []);
  const result = { rasterFrames: frames.length + 1, professions: 4, allies: 4, movement, ownership, errors };
  await writeFile(`${directory}/verification.json`, JSON.stringify(result, null, 2));
  console.log('PIXEL_HERO_QA', JSON.stringify(result));
} finally {
  await browser.close();
}
