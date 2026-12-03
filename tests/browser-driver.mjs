import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { once } from 'node:events';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const keyValue = key => ({ Escape: '\uE00C', ArrowLeft: '\uE012', ArrowUp: '\uE013', ArrowRight: '\uE014', ArrowDown: '\uE015', Space: ' ' })[key] ?? key.replace(/^Key/, '').toLowerCase();

// Only the DOM operations used by these game checks are shared. Inputs always go
// through the browser's automation protocol rather than dispatchEvent/click().
class Locator {
  constructor(page, query) { this.page = page; this.query = query; }
  evaluate(fn, arg) { return this.page.evaluate(({ query, source, arg }) => {
    const nodes = query.selector ? [...document.querySelectorAll(query.selector.replace(/:visible/g, ''))] : [...document.querySelectorAll('button')].filter(el => (el.getAttribute('aria-label') || el.textContent.trim()) === query.name);
    const node = query.selector?.includes(':visible') ? nodes.find(el => el.getClientRects().length) : nodes[0];
    return (0, eval)(`(${source})`)(node, arg);
  }, { query: this.query, source: fn.toString(), arg }); }
  evaluateAll(fn) { return this.page.evaluate(({ query, source }) => {
    const nodes = [...document.querySelectorAll(query.selector.replace(/:visible/g, ''))].filter(el => !query.selector.includes(':visible') || el.getClientRects().length);
    return (0, eval)(`(${source})`)(nodes);
  }, { query: this.query, source: fn.toString() }); }
  isVisible() { return this.evaluate(el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }
  textContent() { return this.evaluate(el => el?.textContent ?? null); }
  getAttribute(name) { return this.evaluate((el, name) => el?.getAttribute(name) ?? null, name); }
  count() { return this.evaluateAll(nodes => nodes.length); }
  async click() {
    await this.waitFor({ state: 'visible' });
    const point = await this.evaluate(el => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await this.page.mouse.click(point.x, point.y);
  }
  async waitFor({ state = 'visible', timeout = 15000 } = {}) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const visible = await this.isVisible();
      if (visible === (state === 'visible')) return;
      await delay(50);
    }
    throw new Error(`Timed out waiting for ${JSON.stringify(this.query)} to be ${state}`);
  }
}

class FirefoxPage {
  constructor(socket, process) {
    this.socket = socket; this.process = process; this.nextId = 0; this.pending = new Map(); this.handlers = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id !== undefined) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        clearTimeout(pending.timer); this.pending.delete(message.id);
        message.type === 'error' ? pending.reject(new Error(`${message.error}: ${message.message}`)) : pending.resolve(message.result);
      } else if (message.method === 'log.entryAdded') {
        const entry = message.params;
        if (entry.type === 'javascript') this.emit('pageerror', new Error(entry.text));
        else this.emit('console', { type: () => entry.level, text: () => entry.text });
      } else if (message.method === 'network.beforeRequestSent') {
        const { request, isBlocked } = message.params;
        this.emit('request', { url: () => request.url });
        if (isBlocked) void this.command('network.failRequest', { request: request.request }).catch(error => this.emit('pageerror', error));
      }
    });
    socket.addEventListener('close', () => {
      for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('Firefox connection closed')); }
      this.pending.clear();
    });
    this.keyboard = {
      down: key => this.actions('key', 'keyboard', [{ type: 'keyDown', value: keyValue(key) }]),
      up: key => this.actions('key', 'keyboard', [{ type: 'keyUp', value: keyValue(key) }]),
      press: key => this.actions('key', 'keyboard', [{ type: 'keyDown', value: keyValue(key) }, { type: 'keyUp', value: keyValue(key) }]),
    };
    const button = name => ({ left: 0, middle: 1, right: 2 })[name ?? 'left'];
    this.mouse = {
      move: (x, y) => this.actions('pointer', 'mouse', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport' }]),
      down: options => this.actions('pointer', 'mouse', [{ type: 'pointerDown', button: button(options?.button) }]),
      up: options => this.actions('pointer', 'mouse', [{ type: 'pointerUp', button: button(options?.button) }]),
      click: (x, y, options) => this.actions('pointer', 'mouse', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport' }, { type: 'pointerDown', button: button(options?.button) }, { type: 'pointerUp', button: button(options?.button) }]),
    };
    this.touchscreen = {
      down: (x, y) => this.actions('pointer', 'touch', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport' }, { type: 'pointerDown', button: 0 }]),
      up: () => this.actions('pointer', 'touch', [{ type: 'pointerUp', button: 0 }]),
      tap: (x, y) => this.actions('pointer', 'touch', [{ type: 'pointerMove', x: Math.round(x), y: Math.round(y), duration: 0, origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }]),
    };
  }
  on(name, fn) { const list = this.handlers.get(name) ?? []; list.push(fn); this.handlers.set(name, list); }
  emit(name, value) { for (const fn of this.handlers.get(name) ?? []) fn(value); }
  command(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Firefox ${method} timed out`)); }, 30000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  actions(type, id, actions) { return this.command('input.performActions', { context: this.context, actions: [{ type, id, ...(type === 'pointer' ? { parameters: { pointerType: id === 'touch' ? 'touch' : 'mouse' } } : {}), actions }] }); }
  async evaluate(fn, arg) {
    const expression = `(async () => JSON.stringify(await (${fn.toString()})(${arg === undefined ? 'undefined' : JSON.stringify(arg)})))()`;
    const result = await this.command('script.evaluate', { expression, target: { context: this.context }, awaitPromise: true });
    if (result.type === 'exception') throw new Error(result.exceptionDetails.text);
    return result.result.type === 'undefined' ? undefined : JSON.parse(result.result.value);
  }
  goto(url) { return this.command('browsingContext.navigate', { context: this.context, url, wait: 'complete' }); }
  addInitScript(fn) { return this.command('script.addPreloadScript', { functionDeclaration: fn.toString(), contexts: [this.context] }); }
  goBack() { return this.command('browsingContext.traverseHistory', { context: this.context, delta: -1 }); }
  reload() { return this.command('browsingContext.reload', { context: this.context, wait: 'complete' }); }
  setViewportSize(viewport) { return this.command('browsingContext.setViewport', { context: this.context, viewport }); }
  waitForTimeout(ms) { return delay(ms); }
  locator(selector) { return new Locator(this, { selector }); }
  getByRole(role, { name }) { if (role !== 'button') throw new Error('Game test locators only support buttons'); return new Locator(this, { name }); }
  waitForSelector(selector) { return this.locator(selector).waitFor(); }
  async screenshot({ path }) { const { data } = await this.command('browsingContext.captureScreenshot', { context: this.context, origin: 'viewport' }); await writeFile(path, Buffer.from(data, 'base64')); }
  async close() { try { await this.command('browser.close'); } finally { this.socket.close(); if (this.process.exitCode === null) this.process.kill(); } }
}

export async function openBrowser(name = 'chrome', { viewport = { width: 1280, height: 800 }, deviceScaleFactor = 1, offline = false, hasTouch = false, recordVideo } = {}) {
  if (name !== 'firefox') {
    if (!['chrome', 'edge', 'chromium'].includes(name)) throw new Error(`Unknown test browser: ${name}`);
    const require = createRequire(import.meta.url);
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
    const browser = await chromium.launch({ headless: process.env.PLAYTEST_HEADED !== '1', ...(name === 'chromium' ? {} : { channel: name === 'edge' ? 'msedge' : 'chrome' }) });
    try {
      const context = await browser.newContext({ viewport, deviceScaleFactor, offline, hasTouch, ...(recordVideo ? { recordVideo } : {}) });
      if (offline) await context.route(/^https?:/, route => route.abort('internetdisconnected'));
      const page = await context.newPage();
      if (hasTouch) {
        const cdp = await context.newCDPSession(page);
        page.touchscreen.down = (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
        page.touchscreen.up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      return { page, close: () => browser.close(), version: browser.version() };
    } catch (error) { await browser.close(); throw error; }
  }
  await mkdir('output/playwright', { recursive: true });
  const profile = await mkdtemp(resolve('output/playwright/firefox-profile-'));
  const executable = process.env.FIREFOX_EXECUTABLE || 'C:/Program Files/Mozilla Firefox/firefox.exe';
  const browserProcess = spawn(executable, ['--no-remote', ...(process.env.PLAYTEST_HEADED === '1' ? [] : ['--headless']), '--profile', profile, '--remote-debugging-port', '0', 'about:blank'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const cleanup = async () => {
    if (browserProcess.pid && browserProcess.exitCode === null && browserProcess.signalCode === null) {
      const exited = once(browserProcess, 'exit');
      browserProcess.kill();
      await Promise.race([exited, delay(5000)]);
      if (browserProcess.exitCode === null && browserProcess.signalCode === null) throw new Error('Firefox did not exit; profile retained');
    }
    if (dirname(resolve(profile)) !== resolve('output/playwright')) throw new Error('Unexpected Firefox test profile location');
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  };
  let page;
  try {
  const endpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { browserProcess.kill(); reject(new Error('Firefox did not expose a BiDi endpoint')); }, 15000);
    const read = chunk => { const match = String(chunk).match(/WebDriver BiDi listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timer); resolve(`${match[1]}/session`); } };
    browserProcess.stderr.on('data', read); browserProcess.stdout.on('data', read);
    browserProcess.once('error', error => { clearTimeout(timer); reject(error); });
    browserProcess.once('exit', code => { clearTimeout(timer); reject(new Error(`Firefox exited before connection (${code})`)); });
  });
    const socket = new WebSocket(endpoint);
    await once(socket, 'open');
    page = new FirefoxPage(socket, browserProcess);
    const session = await page.command('session.new', { capabilities: {} });
    const { context } = await page.command('browsingContext.create', { type: 'tab' });
    page.context = context;
    await page.command('session.subscribe', { events: ['log.entryAdded', 'network.beforeRequestSent'], contexts: [context] });
    await page.command('browsingContext.setViewport', { context, viewport, devicePixelRatio: deviceScaleFactor });
    if (offline) await page.command('network.addIntercept', { contexts: [context], phases: ['beforeRequestSent'], urlPatterns: [{ type: 'pattern', protocol: 'http' }, { type: 'pattern', protocol: 'https' }] });
    return { page, close: async () => { try { await page.close(); } finally { await cleanup(); } }, version: session.capabilities.browserVersion };
  } catch (error) { if (page) page.socket.close(); await cleanup(); throw error; }
}
