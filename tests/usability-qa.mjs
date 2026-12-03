import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';

const require = createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1201-1055-0_26.1201.1055.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const { chromium } = require('playwright');
const out = 'output/playwright/usability';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  // Component fixtures shorten setup only; this does not measure human play duration.
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/Game.ts');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:40';
    document.body.append(host);
    const game = new Game(host);
    await game.init();
    const counts = { primary: 0, secondary: 0 };
    const primary = game.input.onPrimaryAction, secondary = game.input.onSecondaryAction;
    game.input.onPrimaryAction = () => { counts.primary++; primary(); };
    game.input.onSecondaryAction = () => { counts.secondary++; secondary(); };
    window.usabilityQa = { game, host, counts };
  });
  await page.getByRole('button', { name: '开始旅程' }).last().click();
  await page.locator('[data-interlude-overlay]').last().waitFor({ state: 'visible' });
  await page.locator('[data-interlude-overlay]').last().waitFor({ state: 'hidden' });
  await page.evaluate(() => window.usabilityQa.game.loop.stop());
  const states = [];
  for (const mode of ['direction', 'mouse']) {
    await page.evaluate(mode => {
      const { game, counts } = window.usabilityQa;
      game.input.setControlMode(mode); game.input.setActive(true);
      game.chapter.dashRemaining = 0;
      counts.primary = counts.secondary = 0;
    }, mode);
    await page.mouse.move(640, 400);
    await page.mouse.down({ button: 'left' });
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'left' });
    const held = await page.evaluate(() => ({ ...window.usabilityQa.counts,
      primaryHeld: window.usabilityQa.game.input.isActionPrimaryPressed(),
      secondaryHeld: window.usabilityQa.game.input.isActionSecondaryPressed() }));
    assert.deepEqual(held, { primary: 1, secondary: 1, primaryHeld: false, secondaryHeld: true });
    await page.mouse.up({ button: 'right' });
    await page.mouse.click(640, 400, { button: 'left' });
    const released = await page.evaluate(() => ({ ...window.usabilityQa.counts,
      primaryHeld: window.usabilityQa.game.input.isActionPrimaryPressed(),
      secondaryHeld: window.usabilityQa.game.input.isActionSecondaryPressed() }));
    assert.deepEqual(released, { primary: 2, secondary: 1, primaryHeld: false, secondaryHeld: false });
    states.push({ mode, held, released });
  }
  assert.equal(await page.locator('[data-mouse-action-hint]').last().isVisible(), true);
  await page.evaluate(async () => {
    const { game } = window.usabilityQa;
    game.input.setControlMode('direction');
    await game.advanceChapter(3); game.loop.stop();
    game.scene.player.position.set(0, 0, 3);
    for (let i = 0; i < 12; i++) game.chapter.chargeWall(game.scene.player.position);
    for (let i = 0; i < 60; i++) game.update(1 / 60);
    game.scene.render();
  });
  const targets = [];
  for (const [layer, playerZ, expected] of [[0, 3, -9.6], [1, -10, -11.75], [2, -12, -13.9]]) {
    if (layer > 0) {
      await page.evaluate(z => {
        const { game } = window.usabilityQa;
        game.scene.player.position.set(0, 0, z);
        game.chapter.attackRemaining = game.hitStopRemaining = 0;
      }, playerZ);
      await page.mouse.click(640, 400, { button: 'left' });
      await page.evaluate(() => {
        const { game } = window.usabilityQa;
        for (let i = 0; i < 20; i++) game.update(1 / 60);
        game.scene.render();
      });
    }
    const state = await page.evaluate(() => {
      const { game } = window.usabilityQa, guide = game.scene.world.getObjectByName('wall-guide');
      return { visible: guide.visible, targetZ: guide.getObjectByName('wall-guide-target').position.z, wallHits: game.chapter.wallHits, enemies: game.chapter.field.livingCount };
    });
    assert.equal(state.visible, true);
    assert.equal(state.wallHits, layer);
    assert.ok(Math.abs(state.targetZ - expected) < 1e-8);
    assert.equal(state.enemies, 0);
    targets.push(state);
    await page.screenshot({ path: `${out}/wall-guide-${layer + 1}.png` });
  }
  await page.evaluate(() => {
    const { game } = window.usabilityQa;
    game.scene.player.position.set(0, 0, -14.7);
    game.chapter.attackRemaining = game.hitStopRemaining = 0;
  });
  await page.mouse.click(640, 400, { button: 'left' });
  const hiddenAfterThird = await page.evaluate(() => !window.usabilityQa.game.scene.world.getObjectByName('wall-guide').visible);
  assert.equal(hiddenAfterThird, true);
  await page.evaluate(() => {
    const { game, host } = window.usabilityQa;
    game.dispose(); host.remove(); delete window.usabilityQa;
  });
  assert.deepEqual(errors, []);
  const result = { mouse: states, targets, hiddenAfterThird, errors };
  await writeFile(`${out}/verification.json`, JSON.stringify(result, null, 2));
  console.log('USABILITY_QA', JSON.stringify(result));
} finally { await browser.close(); }
