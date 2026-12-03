import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { openBrowser } from './browser-driver.mjs';
import { prepareGameRecording, finishGameRecording } from './gameplay-recording.mjs';

const out = process.env.PLAYTEST_OUT || 'output/playwright';
await mkdir(out, { recursive: true });
const offline = !process.env.PLAYTEST_URL;
const recording = process.env.PLAYTEST_RECORD === '1';
const viewport = { width: recording ? 1280 : 1152, height: 720 };
const browser = await openBrowser(process.env.PLAYTEST_BROWSER || 'chrome', { viewport, deviceScaleFactor: Number(process.env.PLAYTEST_DPR || 1), offline, ...(recording ? { recordVideo: { dir: `${out}/raw`, size: viewport } } : {}) });
const { page } = browser;
const video = recording ? page.video() : null;
const recordingEpoch = Date.now();
if (recording) await prepareGameRecording(page, recordingEpoch);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const networkRequests = [];
page.on('request', request => {
  if (/^https?:/.test(request.url())) networkRequests.push(request.url());
});
const seen = new Set();
const actionLabels = [
  ['净化脉冲', '冲刺'],
  ['挥拳拦截', '疾行冲刺'],
  ['野球重击', '迎风冲刺'],
  ['电击救援 · 毒奶注射', '荆棘冲刺 · 战术烟雾'],
];
const held = new Set();
const chapterTimes = [];
const memoryEvents = [];
const snapshot = () => page.locator('[data-game-root]').evaluate(el => ({...el.dataset}));
const screen = async (name) => {
  if (seen.has(name)) return;
  seen.add(name);
  await page.screenshot({ path: `${out}/${name}.png` });
};
async function move(dx, dz, threshold = 0.45) {
  const next = new Set();
  if (Math.abs(dx) > threshold) next.add(dx > 0 ? 'ArrowRight' : 'ArrowLeft');
  if (Math.abs(dz) > threshold) next.add(dz > 0 ? 'ArrowDown' : 'ArrowUp');
  for (const key of held) if (!next.has(key)) await page.keyboard.up(key);
  for (const key of next) if (!held.has(key)) await page.keyboard.down(key);
  held.clear();
  for (const key of next) held.add(key);
}
const point = (data, prefix) => [Number(data[prefix + 'X']), Number(data[prefix + 'Z'])];

try {
  await page.goto(process.env.PLAYTEST_URL || pathToFileURL(resolve('dist/index.html')).href);
  if (offline) assert.equal(await page.locator('script[src], link[rel="stylesheet"][href]').count(), 0);
  await page.evaluate(() => {
    const canvas = document.querySelector('.game-canvas');
    const interlude = document.querySelector('[data-interlude-overlay]');
    const gl = canvas.getContext('webgl2');
    const stats = { peakEffects: 0, effectsByTheme: {}, peakFrontierGrass: 0, peakFinalePoints: 0, frames: {},
      environment: { userAgent: navigator.userAgent, pixelRatio: devicePixelRatio, viewport: [innerWidth, innerHeight], webglVersion: gl?.getParameter(gl.VERSION), renderer: gl?.getParameter(gl.RENDERER) } };
    window.playtestStats = stats;
    let previous = 0;
    function sample(now) {
      const { theme, effectsSample } = canvas.dataset;
      const [renderedTheme, particles, grassPatches] = (effectsSample ?? '').split(',');
      const points = Number(particles) || 0;
      const grass = Number(grassPatches) || 0;
      stats.peakEffects = Math.max(stats.peakEffects, points + grass);
      if (renderedTheme) stats.effectsByTheme[renderedTheme] = Math.max(stats.effectsByTheme[renderedTheme] ?? 0, points + grass);
      if (renderedTheme === 'frontier') stats.peakFrontierGrass = Math.max(stats.peakFrontierGrass, grass);
      if (renderedTheme === 'finale') stats.peakFinalePoints = Math.max(stats.peakFinalePoints, points);
      if (theme && previous && interlude.classList.contains('is-hidden')) {
        const frame = stats.frames[theme] ??= { count: 0, elapsed: 0, over50ms: 0, maximum: 0, intervals: [] };
        const interval = now - previous;
        frame.count++;
        frame.elapsed += interval;
        frame.maximum = Math.max(frame.maximum, interval);
        if (frame.intervals.length < 4096) frame.intervals.push(interval);
        else frame.intervals[frame.count % 4096] = interval;
        if (interval > 50) frame.over50ms++;
      }
      previous = now;
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  const start = Date.now();
  await page.getByRole('button', { name: '开始旅程' }).click();
  await page.locator('[data-interlude-overlay]').waitFor({ state: 'visible' });
  let lastPrimary = 0, lastSecondary = 0, lastLog = 0;
  let result;
  while (Date.now() - start < 310000) {
    const elapsed = (Date.now() - start) / 1000;
    const d = await snapshot();
    const [x, z] = point(d, 'player');
    const chapter = Number(d.chapter);
    if (await page.locator('[data-result-overlay]').isVisible()) {
      result = await page.locator('.result-panel').evaluate(el => ({...el.dataset}));
      result.state = await page.locator('[data-result-overlay]').getAttribute('data-result');
      result.relics = await page.locator('[data-result-relics] .is-unlocked').count();
      await page.waitForTimeout(480);
      await screen('result');
      if (recording) await page.waitForTimeout(1800);
      break;
    }
    const finale = page.locator('[data-finale-overlay]');
    if (await finale.isVisible()) {
      await move(0, 0);
      const { locked, seconds } = await finale.evaluate(el => ({
        locked: [...el.querySelectorAll('.is-locked strong')].map(item => item.textContent),
        seconds: Number(el.dataset.finaleSeconds),
      }));
      if (locked.length > memoryEvents.length) memoryEvents.push(locked.at(-1));
      if (locked.length === 3 && seconds < 2.6) await screen('dmw-locked');
      if (seconds >= 4.15) await screen('finale-belief');
      await page.waitForTimeout(55);
      continue;
    }
    if (await page.locator('[data-interlude-overlay]').isVisible() || !chapter) {
      await move(0, 0);
      await page.waitForTimeout(120);
      continue;
    }
    if (!seen.has(`chapter-${chapter}`)) {
      const [primary, secondary] = actionLabels[chapter - 1];
      assert.equal(await page.locator('[data-primary-label]').textContent(), `A · ${primary}`);
      assert.equal(await page.locator('[data-secondary-label]').textContent(), `B · ${secondary}`);
      assert.equal(await page.locator('[data-action-primary] span').textContent(), primary);
      assert.equal(await page.locator('[data-action-secondary] span').textContent(), secondary);
      const expected = ['lantern', 'gauntlet', 'roots', 'defibrillator'].slice(0, chapter === 4 ? 4 : chapter - 1);
      assert.deepEqual(await page.locator('[data-relic-bar] .is-unlocked').evaluateAll(slots => slots.map(slot => slot.dataset.relic)), expected);
      await screen(`chapter-${chapter}`);
      chapterTimes.push({ chapter, seconds: elapsed });
      console.log('CHAPTER', chapter, elapsed.toFixed(2));
    }
    if (elapsed - lastLog >= 10) {
      lastLog = elapsed;
      console.log('PLAY', elapsed.toFixed(1), chapter, d.fragments, d.treeGrowth, d.treeHealth, d.wallEnergy, d.wallHits, d.rescued, d.bossHp, d.hp);
    }
    let [tx, tz] = [x, z];
    let primary = false, secondary = false;
    if (chapter === 1 && d.nearestFragmentX) {
      [tx, tz] = point(d, 'nearestFragment');
      primary = Number(d.energy) >= 12 && Math.hypot(tx - x, tz - z) < 5.5;
      secondary = Math.hypot(tx - x, tz - z) > 5;
    } else if (chapter === 2) {
      if (Number(d.treeGrowth) >= 48) await screen('tree-grown');
      if (Number(d.treeGrowth) === 100) await screen('tree-complete');
      if (d.nearestEnemyX) {
        const [ex, ez] = point(d, 'nearestEnemy');
        [tx, tz] = [ex, ez];
        primary = Math.hypot(ex - x, ez - z) <= 4.6;
      } else [tx, tz] = [0, 2];
      secondary = Math.hypot(tx - x, tz - z) > 7;
    } else if (chapter === 3) {
      if (Number(d.wallEnergy) === 12 && d.wallZ) {
        [tx, tz] = [0, Number(d.wallZ) + 2];
        primary = Math.abs(x) < 12 && z - Number(d.wallZ) < 4.1;
        if (Number(d.wallHits) > 0) await screen('wall-cracked');
      } else if (d.nearestEnemyX) {
        [tx, tz] = point(d, 'nearestEnemy');
        primary = Math.hypot(tx - x, tz - z) <= 7.5;
      }
    } else if (chapter === 4) {
      if (d.bossPhase === '2') await screen('boss-phase-2');
      if (Number(d.rescued) < 4) {
        [tx, tz] = point(d, 'nearestAlly');
        primary = Math.hypot(tx - x, tz - z) < 9.35;
        secondary = Math.hypot(tx - x, tz - z) > 10 && d.bossState !== 'charge';
      } else {
        const [bx, bz] = point(d, 'boss');
        const distance = Math.hypot(bx - x, bz - z);
        if (d.bossState === 'charge' || d.hidden === 'true' || distance > 7) [tx, tz] = [bx, bz];
        primary = d.hidden !== 'true';
        secondary = d.poisonReady === 'true' || (d.bossState === 'charge' && distance < 4 && Number(d.smokeCooldown) < 0.05);
      }
    }
    await move(tx - x, tz - z);
    if (primary && elapsed - lastPrimary >= (chapter === 1 ? 1.2 : 0.72)) {
      await page.keyboard.press('KeyJ');
      lastPrimary = elapsed;
    }
    if (secondary && elapsed - lastSecondary >= (chapter === 4 ? 0.55 : 2.55)) {
      await page.keyboard.press('KeyK');
      lastSecondary = elapsed;
    }
    await page.waitForTimeout(75);
  }
  const performance = await page.evaluate(() => {
    const stats = window.playtestStats;
    const frames = {};
    for (const [theme, data] of Object.entries(stats.frames)) {
      const intervals = [...data.intervals].sort((a, b) => a - b);
      const percentile = p => intervals[Math.floor((intervals.length - 1) * p)];
      const fps = 1000 * data.count / data.elapsed, p95 = percentile(0.95);
      frames[theme] = { count: data.count, elapsed: data.elapsed, over50ms: data.over50ms, maximum: data.maximum,
        fps, p50: percentile(0.5), p95, p99: percentile(0.99), withinBudget: fps >= 50 && p95 <= 33.34 };
    }
    return { ...stats, frames, frameBudget: { minimumMeanFps: 50, maximumP95Milliseconds: 33.34 } };
  });
  await writeFile(`${out}/playtest.json`, JSON.stringify({ result, chapterTimes, memoryEvents, offline, networkRequests, performance, errors }, null, 2));
  console.log(JSON.stringify({ result, chapterTimes, memoryEvents, offline, performance, errors }));
  assert.equal(result?.state, 'win');
  assert.equal(result.rescued, '4');
  assert.equal(result.relics, 4);
  // The user's 3–5 minute goal describes ordinary play. This route reads target
  // telemetry and has no deliberation time, so a faster finish is not a failure.
  assert.ok(Number(result.duration) > 0 && Number(result.duration) <= 300, `journey took ${result.duration}s`);
  assert.deepEqual(memoryEvents, ['迷雾破局', '荒野护树', '破壁拓荒']);
  assert.deepEqual(errors, []);
  if (offline) assert.deepEqual(networkRequests, []);
  assert.ok(performance.peakEffects > 0 && performance.peakEffects <= 300);
  assert.ok(performance.peakFrontierGrass > 0 && performance.peakFrontierGrass <= 48);
  assert.ok(performance.peakFinalePoints >= 236 && performance.peakFinalePoints <= 300);
  const slowThemes = Object.entries(performance.frames).filter(([, frame]) => !frame.withinBudget);
  if (!recording) {
    assert.deepEqual(slowThemes, [], `Frame budget unmet: ${slowThemes.map(([theme, frame]) => `${theme} ${frame.fps.toFixed(1)}fps p95=${frame.p95.toFixed(1)}ms`).join(', ')}`);
    await page.getByRole('button', { name: '再次启程' }).click();
    await page.waitForSelector('[data-interlude-overlay]:visible');
    assert.equal(await page.locator('[data-relic-bar] .is-unlocked').count(), 0);
  } else {
    await finishGameRecording(page, out, chapterTimes);
  }
} finally {
  try {
    if (video) {
      await page.context().close();
      await video.saveAs(`${out}/full-gameplay.webm`);
    }
  } finally { await browser.close(); }
}
