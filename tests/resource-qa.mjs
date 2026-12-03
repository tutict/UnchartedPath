import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { openBrowser } from './browser-driver.mjs';

const name = process.env.PLAYTEST_BROWSER || 'chrome';
const browser = await openBrowser(name);
try {
  const { page } = browser, errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:5173/');
  const cycles = await page.evaluate(async () => {
    const { GameScene } = await import('/src/scene/GameScene.ts');
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
    const scene = new GameScene(host), cycles = [];
    try {
      for (let cycle = 0; cycle < 5; cycle++) {
        const chapters = [];
        for (const chapter of [1, 2, 3, 4]) {
          scene.reset(); scene.setChapterTheme(chapter);
          for (const mode of chapter === 4 ? ['rescue', 'inject', 'primary'] : ['primary']) {
            scene.playAttack(mode, { x: 1, y: 0 }, scene.player.position.clone().setX(3));
            for (let frame = 0; frame < 90; frame++) {
              scene.player.update(1 / 60, frame / 60); scene.update(1 / 60);
              if (frame % 6 === 0) scene.render();
            }
          }
          scene.render();
          chapters.push({ chapter, ...scene.renderer.info.memory, effects: scene.world.getObjectByName('attack-effects').children.length });
        }
        cycles.push(chapters);
      }
      return cycles;
    } finally { scene.dispose(); host.remove(); }
  });
  for (const cycle of cycles.slice(2)) assert.deepEqual(cycle, cycles[1], 'Warmed chapter and attack cycles must not accumulate GPU allocations');
  assert.deepEqual(errors, []);
  await mkdir('output/playwright/compatibility', { recursive: true });
  const result = { browser: name, version: browser.version, cycles, errors, scope: 'Actual WebGL allocation counts across five controlled cycles; not GPU execution-time measurement.' };
  await writeFile(`output/playwright/compatibility/${name}-resources.json`, JSON.stringify(result, null, 2));
  console.log('RESOURCE_QA', JSON.stringify(result));
} finally { await browser.close(); }
