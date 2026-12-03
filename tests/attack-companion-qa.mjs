import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { openBrowser } from './browser-driver.mjs';

const browserName = process.env.PLAYTEST_BROWSER || 'chrome';
const out = `output/playwright/attacks-companions/${browserName}`;
await mkdir(out, { recursive: true });
const browser = await openBrowser(browserName);
try {
  const { page } = browser;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location?.().url ?? 'unknown'}`); });
  page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: '开始旅程' }).click();
  await page.locator('[data-interlude-overlay]').waitFor({ state: 'visible' });
  await page.locator('[data-interlude-overlay]').waitFor({ state: 'hidden' });
  // Controlled chapter fixtures exercise the real keyboard/renderer. They do not count as a timed playthrough.
  await page.evaluate(async () => {
    const { Game } = await import('/src/core/Game.ts');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;z-index:40';
    document.body.append(host);
    const game = new Game(host);
    await game.init();
    await game.start();
    game.loop.stop();
    window.combatQa = { game, host };
  });
  const tick = seconds => page.evaluate(seconds => {
    const { game } = window.combatQa;
    for (let i = 0; i < Math.ceil(seconds * 60); i++) game.update(1 / 60);
    game.scene.render();
  }, seconds);
  const screenshot = name => page.screenshot({ path: `${out}/${name}.png` });
  const attacks = [];
  for (const chapter of [1, 2, 3, 4]) {
    if (chapter > 1) await page.evaluate(async chapter => { await window.combatQa.game.advanceChapter(chapter); window.combatQa.game.loop.stop(); }, chapter);
    await page.evaluate(chapter => {
      const { game } = window.combatQa;
      game.scene.player.position.set(0, 0, 0);
      game.scene.player.move({ x: 1, y: 0 }, 0);
      if (chapter > 1) game.chapter.field.spawn(chapter === 2 ? 'sand' : chapter === 3 ? 'guard' : 'bug', 3, 0, 0);
    }, chapter);
    await page.keyboard.press('KeyJ');
    await tick(0.08);
    const state = await page.evaluate(() => {
      const { game } = window.combatQa, player = game.scene.player;
      return {
        form: player.currentForm, attacking: player.isAttacking, body: player.sprite.material.map.name,
        weapons: player.weaponRoot.children.filter(sprite => sprite.visible).map(sprite => sprite.material.map.name),
        effects: game.scene.world.getObjectByName('attack-effects').children.map(effect => effect.name),
      };
    });
    assert.equal(state.attacking, true);
    assert.match(state.body, /attack/);
    assert.ok(state.weapons.length > 0);
    assert.ok(state.effects.some(name => name.startsWith(state.form)));
    await screenshot(`chapter-0${chapter}-windup`);
    await tick(0.07);
    await screenshot(`chapter-0${chapter}-strike`);
    await tick(0.6);
    assert.equal(await page.evaluate(() => window.combatQa.game.scene.player.isAttacking), false);
    attacks.push(state);
  }

  const prepare = await page.evaluate(() => {
    const { game } = window.combatQa, chapter = game.chapter;
    chapter.reset();
    chapter.nextBugs = chapter.waveTimer = chapter.chargeTimer = Infinity;
    const ally = chapter.allies[0];
    ally.root.position.set(-8, 0, -4);
    ally.ai.x = -8; ally.ai.z = -4;
    game.scene.player.position.set(-8, 0, -1);
    game.scene.player.move({ x: 0, y: -1 }, 0);
    game.hitStopRemaining = 0;
    return { hp: ally.hp, state: ally.ai.state };
  });
  assert.equal(prepare.state, 'DOWNED');
  await page.keyboard.press('KeyJ');
  await tick(0.15);
  const rescue = await page.evaluate(() => {
    const { game } = window.combatQa, ally = game.chapter.allies[0];
    return { state: ally.ai.state, hp: ally.hp, pose: ally.sprite.material.map.name, weapon: game.scene.player.primaryWeapon.material.map.name };
  });
  assert.equal(rescue.hp, 30);
  assert.notEqual(rescue.state, 'DOWNED');
  assert.match(rescue.weapon, /defibrillator/);
  await screenshot('medic-rescue-chain');

  await page.evaluate(() => {
    const { game } = window.combatQa;
    game.scene.player.position.set(0, 0, 14);
    game.chapter.field.spawn('bug', -2, -4, 0);
    window.huntStart = { x: game.chapter.allies[0].root.position.x, z: game.chapter.allies[0].root.position.z };
  });
  await tick(0.75);
  const hunt = await page.evaluate(() => {
    const { game } = window.combatQa, ally = game.chapter.allies[0];
    const targets = game.chapter.field.getLivingTargets();
    game.scene.camera.position.set(0, 20, 22);
    game.scene.camera.lookAt(0, 0, 0);
    game.scene.render();
    return { state: ally.ai.state, moved: Math.hypot(ally.ai.x - window.huntStart.x, ally.ai.z - window.huntStart.z), mobs: targets.map(target => target.hp) };
  });
  assert.equal(hunt.state, 'COMBAT_MOB');
  assert.ok(hunt.moved > 1);
  await screenshot('companion-hunt');
  await tick(2.5);
  assert.equal(await page.evaluate(() => window.combatQa.game.chapter.field.getLivingTargets().length), 0);

  for (const index of [1, 2, 3]) {
    await page.evaluate(index => {
      const { game } = window.combatQa, ally = game.chapter.allies[index];
      game.scene.player.position.copy(ally.root.position).add({ x: 0, y: 0, z: 2 });
      game.scene.player.move({ x: 0, y: -1 }, 0);
    }, index);
    await page.keyboard.press('KeyJ');
    await tick(0.75);
    assert.equal(await page.evaluate(index => window.combatQa.game.chapter.allies[index].rescued, index), true);
  }
  await page.evaluate(() => {
    const { game } = window.combatQa;
    game.scene.player.position.set(0, 0, 7);
    game.chapter.bossRoot.position.set(0, 0, -2);
    game.chapter.bossShieldValue = 100;
    game.chapter.bossShield.visible = true;
    game.chapter.bossState = 'patrol';
    game.chapter.field.clear();
  });
  const shield = [100];
  let focus;
  for (let i = 0; i < 40; i++) {
    await tick(0.25);
    focus = await page.evaluate(() => {
      const { game } = window.combatQa, chapter = game.chapter;
      return { shield: chapter.bossShieldValue, state: chapter.bossState, companions: chapter.allies.map(ally => ally.ai.state), beams: game.scene.world.getObjectByName('attack-effects').children.filter(effect => /focus-beam/.test(effect.name)).length };
    });
    shield.push(focus.shield);
    if (focus.beams > 0 && focus.shield > 0) await screenshot('companion-focus-beams');
    if (focus.shield === 0) break;
  }
  assert.ok(shield.some(value => value > 0 && value < 100));
  assert.equal(focus.shield, 0);
  assert.equal(focus.state, 'stunned');
  assert.ok(focus.companions.every(state => state === 'FOCUS_BOSS'));

  await page.evaluate(() => {
    const { game } = window.combatQa, chapter = game.chapter;
    chapter.bossState = 'patrol';
    chapter.bossRoot.position.set(0, 0, 0);
    chapter.chargeTimer = chapter.waveTimer = Infinity;
    for (const [i, ally] of chapter.allies.entries()) {
      ally.ai.x = -3 + i * 2; ally.ai.z = 1;
      ally.root.position.set(ally.ai.x, 0, ally.ai.z);
      ally.ai.hp = 30;
    }
    chapter.spawnGroundWave();
  });
  await tick(0.12);
  const dodging = await page.evaluate(() => window.combatQa.game.chapter.allies.map(ally => ({ state: ally.ai.state, evading: ally.ai.evading })));
  assert.ok(dodging.every(ally => ally.evading));
  await screenshot('companion-red-circle-dodge');
  await tick(0.95);
  const safe = await page.evaluate(() => window.combatQa.game.chapter.allies.map(ally => ({ hp: ally.hp, distance: Math.hypot(ally.ai.x, ally.ai.z), x: ally.ai.x, z: ally.ai.z })));
  assert.ok(safe.every(ally => ally.hp === 30 && ally.distance > 9.5));
  await screenshot('companion-outside-blast');

  await page.evaluate(() => {
    const { game } = window.combatQa, chapter = game.chapter;
    game.scene.player.position.set(0, 0, 1);
    game.scene.player.move({ x: 0, y: -1 }, 0);
    chapter.bossRoot.position.set(0, 0, -2);
    chapter.bossShieldValue = 0;
    chapter.bossState = 'stunned';
    chapter.stateRemaining = 4;
    chapter.attackRemaining = chapter.critCooldown = 0;
  });
  await page.keyboard.press('KeyJ');
  await tick(0.18);
  const injection = await page.evaluate(() => {
    const { game } = window.combatQa;
    return { hp: game.chapter.bossHp, phase: game.chapter.phase, downed: game.chapter.allies.filter(ally => ally.ai.state === 'DOWNED').length, weapon: game.scene.player.primaryWeapon.material.map.name, attacking: game.scene.player.isAttacking, visible: game.scene.player.weaponRoot.visible };
  });
  assert.equal(injection.hp, 75);
  assert.equal(injection.phase, 2);
  assert.equal(injection.downed, 2);
  assert.match(injection.weapon, /syringe/);
  assert.equal(injection.attacking, true);
  assert.equal(injection.visible, true);
  await screenshot('medic-overdose-injection');
  await page.evaluate(() => {
    const { game } = window.combatQa, chapter = game.chapter;
    for (const ally of chapter.allies) if (!ally.rescued) chapter.rescueAlly(ally);
    chapter.breakShield();
    chapter.critCooldown = chapter.attackRemaining = 0;
    game.hitStopRemaining = 0;
    game.scene.player.position.set(0, 0, 1);
    game.scene.player.move({ x: 0, y: -1 }, 0);
  });
  await page.keyboard.press('KeyJ');
  assert.equal(await page.evaluate(() => window.combatQa.game.scene.player.isAttacking), true);
  await tick(0.45); // The 0.1s impact stop precedes the 0.25s injection animation.
  assert.ok(await page.evaluate(() => window.combatQa.game.chapter.teammates.every(ally => ally.ai.state === 'CELEBRATE')));
  await tick(4.3);
  const finale = await page.evaluate(() => {
    const chapter = window.combatQa.game.chapter;
    return chapter.teammates.map(mate => ({ state: mate.ai.state, role: mate.ai.role, distance: Math.hypot(mate.ai.x - chapter.center.x, mate.ai.z - chapter.center.z) }));
  });
  assert.ok(finale.every(ally => ally.state === 'CELEBRATE' && ally.distance < 6));
  await screenshot('companion-celebrate');

  const frozen = await page.evaluate(() => {
    const { game } = window.combatQa;
    game.dispose();
    window.combatQa.host.remove();
    delete window.combatQa;
    return true;
  });
  assert.equal(frozen, true);
  assert.deepEqual(errors, []);
  const result = { attacks, rescue, hunt, shield, focus, dodging, safe, injection, finale, errors };
  await writeFile(`${out}/verification.json`, JSON.stringify(result, null, 2));

  const screenshots = await Promise.all([1, 2, 3, 4].map(async chapter => (await readFile(`${out}/chapter-0${chapter}-strike.png`)).toString('base64')));
  const preview = await page.evaluate(async sources => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280; canvas.height = 854;
    const context = canvas.getContext('2d');
    context.fillStyle = '#12111c'; context.fillRect(0, 0, canvas.width, canvas.height);
    const labels = ['迷雾学者 · 星辉扩散', '武道家 · 前冲连打', '森林德鲁伊 · 藤蔓重砸', '战地庸医 · 除颤电击'];
    for (const [i, source] of sources.entries()) {
      const image = new Image(); image.src = `data:image/png;base64,${source}`; await image.decode();
      const x = (i % 2) * 640, y = Math.floor(i / 2) * 427;
      context.drawImage(image, x, y + 27, 640, 400);
      context.fillStyle = '#eadbbd'; context.font = '16px sans-serif'; context.fillText(labels[i], x + 18, y + 20);
    }
    return canvas.toDataURL();
  }, screenshots);
  await writeFile(`${out}/attack-preview.png`, Buffer.from(preview.split(',')[1], 'base64'));
  console.log('ATTACK_COMPANION_QA', JSON.stringify(result));
} finally {
  await browser.close();
}
