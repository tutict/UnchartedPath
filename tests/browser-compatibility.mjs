import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openBrowser } from './browser-driver.mjs';

const browsers = (process.env.PLAYTEST_BROWSERS || 'chrome,edge,firefox').split(',');
const out = 'output/playwright/compatibility';
await mkdir(out, { recursive: true });
for (const name of browsers) {
  const browser = await openBrowser(name, { offline: true });
  const { page } = browser, errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  const result = { browser: name, version: browser.version, errors, requests };
  try {
    await page.addInitScript(() => {
      window.audioContexts = [];
      window.pointerQa = [];
      for (const type of ['pointerdown', 'pointerup', 'contextmenu']) document.addEventListener(type, event => {
        window.pointerQa.push({ type, button: event.button, buttons: event.buttons, pointerType: event.pointerType, target: event.target.className, at: performance.now() });
        if (window.pointerQa.length > 20) window.pointerQa.shift();
      }, true);
      const NativeAudioContext = window.AudioContext;
      window.AudioContext = class extends NativeAudioContext {
        constructor(...args) { super(...args); window.audioContexts.push(this); }
      };
    });
    await page.goto(pathToFileURL(resolve('dist/index.html')).href);
    await page.getByRole('button', { name: '开始旅程' }).waitFor({ state: 'visible' });
    result.environment = await page.evaluate(() => {
      const canvas = document.querySelector('.game-canvas'), gl = canvas?.getContext('webgl2');
      return { userAgent: navigator.userAgent, webgl: gl?.getParameter(gl.VERSION), renderer: gl?.getParameter(gl.RENDERER), linkedAssets: document.querySelectorAll('script[src],link[rel="stylesheet"][href]').length };
    });
    assert.ok(result.environment.webgl);
    assert.equal(result.environment.linkedAssets, 0);
    await page.getByRole('button', { name: '开始旅程' }).click();
    await page.locator('[data-interlude-overlay]').waitFor({ state: 'visible' });
    await page.locator('[data-interlude-overlay]').waitFor({ state: 'hidden' });
    result.audio = await page.evaluate(() => window.audioContexts.map(context => context.state));
    assert.deepEqual(result.audio, ['running']);
    await page.screenshot({ path: `${out}/${name}-desktop.png` });
    const initial = await page.locator('[data-game-root]').evaluate(el => ({ ...el.dataset }));
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(350); await page.keyboard.up('ArrowRight');
    const moved = await page.locator('[data-game-root]').evaluate(el => ({ ...el.dataset }));
    assert.ok(Number(moved.playerX) > Number(initial.playerX) + 0.3);
    await page.mouse.click(640, 400); await page.waitForTimeout(300);
    result.primaryAction = await page.locator('[data-game-root]').getAttribute('data-fragments');
    assert.ok(Number(result.primaryAction) > 0);
    await page.mouse.click(640, 400, { button: 'right' });
    await page.waitForTimeout(100);
    // The HUD updates every frame; the root telemetry publishes every 0.1s and
    // can still contain the previous value on Firefox's next animation frame.
    result.secondaryCooldown = parseFloat(await page.locator('[data-dash]').textContent());
    result.pointerEvents = await page.evaluate(() => window.pointerQa);
    assert.ok(result.secondaryCooldown > 2, 'Right click must activate the B dash');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-pause-overlay]').isVisible(), true);
    const paused = await page.locator('[data-game-root]').evaluate(el => ({ ...el.dataset }));
    await page.waitForTimeout(400);
    const stillPaused = await page.locator('[data-game-root]').evaluate(el => ({ ...el.dataset }));
    assert.equal(stillPaused.playerX, paused.playerX); assert.equal(stillPaused.playerZ, paused.playerZ);
    await page.locator('[data-resume]').click();
    assert.equal(await page.locator('[data-pause-overlay]').isVisible(), false);
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
    result.portrait = await page.evaluate(() => ({ viewport: [innerWidth, innerHeight], overflow: document.documentElement.scrollWidth > innerWidth, canvas: document.querySelector('.game-canvas').getBoundingClientRect().width }));
    assert.equal(result.portrait.overflow, false);
    await page.screenshot({ path: `${out}/${name}-portrait.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape'); await page.getByRole('button', { name: '重新开始' }).click();
    await page.locator('[data-interlude-overlay]').waitFor({ state: 'visible' });
    await page.locator('[data-interlude-overlay]').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('[data-game-root]').getAttribute('data-fragments'), '0');
    result.contextLossSupported = await page.evaluate(() => {
      window.contextProbe = document.querySelector('.game-canvas').getContext('webgl2').getExtension('WEBGL_lose_context');
      window.contextProbe?.loseContext();
      return !!window.contextProbe;
    });
    assert.equal(result.contextLossSupported, true);
    await page.waitForTimeout(200);
    result.pausedOnContextLoss = await page.locator('[data-pause-overlay]').isVisible();
    assert.equal(result.pausedOnContextLoss, true, 'Graphics interruption must freeze gameplay');
    await page.evaluate(() => window.contextProbe.restoreContext());
    await page.locator('.context-error').waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      window.restoreDraws = 0;
      const gl = document.querySelector('.game-canvas').getContext('webgl2');
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const original = gl[name];
        gl[name] = function (...args) { window.restoreDraws++; return original.apply(this, args); };
      }
    });
    await page.locator('[data-resume]').click();
    assert.equal(await page.locator('[data-pause-overlay]').isVisible(), false);
    const restored = await page.locator('[data-game-root]').getAttribute('data-player-x');
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(300); await page.keyboard.up('ArrowRight');
    assert.ok(Number(await page.locator('[data-game-root]').getAttribute('data-player-x')) > Number(restored) + 0.3);
    const rendered = await page.evaluate(() => {
      const canvas = document.querySelector('.game-canvas'), gl = canvas.getContext('webgl2');
      return { lost: gl.isContextLost(), drawCalls: window.restoreDraws };
    });
    assert.equal(rendered.lost, false); assert.ok(rendered.drawCalls > 0);
    result.afterContextRestore = rendered;
    await page.goto('about:blank'); await page.goBack();
    await page.waitForTimeout(500);
    result.historyLocation = await page.evaluate(() => location.href);
    const restoredPause = await page.locator('[data-pause-overlay]').isVisible();
    result.historyRestored = restoredPause || await page.getByRole('button', { name: '开始旅程' }).isVisible();
    result.historyCanvas = await page.locator('.game-canvas').count();
    assert.equal(result.historyCanvas, 1, 'Returning from browser history must restore a usable game');
    assert.equal(result.historyRestored, true);
    if (restoredPause) {
      await page.locator('[data-resume]').click();
      const before = await page.locator('[data-game-root]').getAttribute('data-player-x');
      await page.keyboard.down('ArrowRight'); await page.waitForTimeout(300); await page.keyboard.up('ArrowRight');
      const after = await page.locator('[data-game-root]').getAttribute('data-player-x');
      assert.ok(Number(after) > Number(before) + 0.3);
    }
    assert.deepEqual(errors, []); assert.deepEqual(requests, []);
    result.passed = true;
  } catch (error) {
    result.failure = error.stack;
    result.documentState = await page.evaluate(() => ({ url: location.href, app: document.querySelector('#app')?.innerHTML.slice(0, 200) }));
    await page.screenshot({ path: `${out}/${name}-failure.png` }).catch(() => {});
    throw error;
  } finally {
    try { await writeFile(`${out}/${name}.json`, JSON.stringify(result, null, 2)); console.log('BROWSER_COMPATIBILITY', JSON.stringify(result)); }
    finally { await browser.close(); }
  }
}
