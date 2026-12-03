import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { openBrowser } from './browser-driver.mjs';

const name = process.env.PLAYTEST_BROWSER || 'chrome';
const browser = await openBrowser(name, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, offline: true });
try {
  const { page } = browser, errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const tap = async selector => {
    const point = await page.locator(selector).evaluate(el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await page.touchscreen.tap(...point);
  };
  await page.goto(pathToFileURL(resolve('dist/index.html')).href);
  await tap('[data-menu-overlay] [data-open-settings]');
  await tap('input[name="gamepad-mode"][value="always"] + span');
  await tap('[data-settings-close]');
  await tap('[data-start]');
  await page.locator('[data-interlude-overlay]').waitFor({ state: 'visible' });
  await page.locator('[data-interlude-overlay]').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-virtual-gamepad]').isVisible(), true);
  await tap('[data-action-primary]'); await page.waitForTimeout(300);
  assert.ok(Number(await page.locator('[data-game-root]').getAttribute('data-fragments')) > 0);
  await tap('[data-action-secondary]'); await page.waitForTimeout(150);
  assert.ok(parseFloat(await page.locator('[data-dash]').textContent()) > 2);
  await page.waitForTimeout(500);
  const before = Number(await page.locator('[data-game-root]').getAttribute('data-player-x'));
  const joystick = await page.locator('[data-joystick]').evaluate(el => { const r = el.getBoundingClientRect(); return [r.x + r.width * 0.85, r.y + r.height / 2]; });
  await page.touchscreen.down(...joystick); await page.waitForTimeout(500); await page.touchscreen.up();
  const after = Number(await page.locator('[data-game-root]').getAttribute('data-player-x'));
  assert.ok(after > before + 0.3);
  await tap('[data-pause]'); assert.equal(await page.locator('[data-pause-overlay]').isVisible(), true);
  await tap('[data-resume]'); assert.equal(await page.locator('[data-pause-overlay]').isVisible(), false);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false); assert.deepEqual(errors, []);
  await mkdir('output/playwright/compatibility', { recursive: true });
  await page.screenshot({ path: `output/playwright/compatibility/${name}-touch.png` });
  const result = { browser: name, version: browser.version, joystickMoved: after - before, overflow, errors, scope: '390×844 / DPR 2 browser touch-input emulation; not a physical mobile-device test.' };
  await writeFile(`output/playwright/compatibility/${name}-touch.json`, JSON.stringify(result, null, 2));
  console.log('TOUCH_QA', JSON.stringify(result));
} finally { await browser.close(); }
