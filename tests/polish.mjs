import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
import { Group, PerspectiveCamera } from 'three';

// Canvas rasterization is browser-verified; these checks exercise real gameplay and Three ownership without a GPU.
const gradient = { addColorStop() {} };
const context = new Proxy({ createRadialGradient: () => gradient, createLinearGradient: () => gradient }, {
  get: (target, name) => target[name] ?? (() => {}), set: (target, name, value) => (target[name] = value, true),
});
globalThis.document = { createElement: () => ({ width: 16, height: 16, getContext: () => context }) };
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
after(() => server.close());
const { PlayerGrowth } = await server.ssrLoadModule('/src/core/PlayerGrowth.ts');
const { Player } = await server.ssrLoadModule('/src/entities/Player.ts');
const { SoundManager } = await server.ssrLoadModule('/src/core/SoundManager.ts');
const { Chapter1System } = await server.ssrLoadModule('/src/systems/Chapter1System.ts');
const { Chapter2System } = await server.ssrLoadModule('/src/systems/Chapter2System.ts');
const { Chapter3System } = await server.ssrLoadModule('/src/systems/Chapter3System.ts');
const { Chapter4System } = await server.ssrLoadModule('/src/systems/Chapter4System.ts');
const { FinaleSystem } = await server.ssrLoadModule('/src/systems/FinaleSystem.ts');
const { EnvironmentRenderer } = await server.ssrLoadModule('/src/visual/EnvironmentRenderer.ts');
const { FragmentVFX } = await server.ssrLoadModule('/src/visual/FragmentVFX.ts');

function fixture(System) {
  const growth = new PlayerGrowth();
  const player = new Player();
  const scene = { player, world: new Group(), camera: new PerspectiveCamera(), canvas: { closest: () => null },
    setTheme() {}, setRevealRadius() {}, setRedFogZone() {}, clearFog() {}, goldBurst() {}, redBurst() {},
    burstAt() {}, shake() {}, zoomOutPulse() {} };
  const input = { getMoveVector: () => ({ x: 0, y: 0 }), isActionPrimaryPressed: () => false };
  const events = { complete: 0 };
  const callbacks = new Proxy({ onComplete: () => events.complete++ }, { get: (target, name) => target[name] ?? (() => {}) });
  const system = new System(scene, growth, new SoundManager(), input, callbacks);
  return { system, growth, scene, events, dispose() { system.dispose(); player.dispose(); } };
}

test('chapter one cannot break through on 15 shards; the 24th opens the next act', () => {
  const f = fixture(Chapter1System);
  for (const shard of f.system.fragments.slice(0, 15)) f.system.collectFragment(shard);
  assert.equal(f.system.isComplete, false);
  assert.equal(f.growth.value.legacy.breakthrough, false);
  for (const shard of f.system.fragments.slice(15, 24)) f.system.collectFragment(shard);
  assert.equal(f.system.isComplete, true);
  assert.equal(f.growth.value.legacy.breakthrough, true);
  f.dispose();
});

test('size alone cannot bypass the four charged martial punches', () => {
  const f = fixture(Chapter2System);
  f.system.reset(); f.system.chooseRoute('self-taught'); f.growth.setSize(3);
  f.system.update(0.02);
  assert.equal(f.system.isComplete, false);
  for (let i = 0; i < 4; i++) { f.growth.addFistCharge(4); f.system.primaryAction(); }
  assert.equal(f.system.isComplete, true);
  f.dispose();
});

test('shortcut locks after 15 seconds and requires all four corner repairs', () => {
  const f = fixture(Chapter2System);
  f.system.chooseRoute('shortcut');
  assert.equal(f.growth.value.routeLocked, false);
  for (let i = 0; i < 320; i++) f.system.updateRouteLock(0.05);
  assert.equal(f.growth.value.routeLocked, true);
  for (const ball of f.system.repairBalls.slice(0, 3)) f.system.collectRepairBall(ball);
  assert.equal(f.growth.value.routeLocked, true);
  f.system.collectRepairBall(f.system.repairBalls[3]);
  assert.equal(f.growth.value.routeLocked, false);
  assert.equal(f.growth.value.route, 'self-taught');
  f.dispose();
});

test('a fully grown tree needs three charged impacts to open the boundary', () => {
  const f = fixture(Chapter3System);
  for (const nutrient of f.system.nutrients) f.system.collectNutrient(nutrient);
  assert.equal(f.growth.value.nutrients, 20);
  f.system.breakWall(); assert.equal(f.system.isComplete, false);
  f.system.breakWall(); assert.equal(f.system.isComplete, false);
  f.system.breakWall(); assert.equal(f.system.isComplete, true);
  f.dispose();
});

test('root protection followed by a charged dash still moves the tree forward', () => {
  const f = fixture(Chapter3System);
  f.system.secondaryAction();
  f.system.primaryAction();
  f.system.input.isActionPrimaryPressed = () => true;
  for (let i = 0; i < 38; i++) f.system.update(0.05);
  assert.ok(f.scene.player.position.z < -4, `charged dash stopped at ${f.scene.player.position.z}`);
  f.dispose();
});

test('the first poison removes half HP and re-shields two downed allies; the second finishes', () => {
  const f = fixture(Chapter4System);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  f.system.poisonBoss();
  assert.equal(f.system.bossHp, 75);
  assert.equal(f.system.bossShieldValue, 100);
  assert.equal(f.system.allies.filter(a => !a.rescued).length, 2);
  assert.equal(f.system.isComplete, false);
  for (const ally of f.system.allies.filter(a => !a.rescued)) f.system.rescueAlly(ally);
  f.system.poisonBoss();
  assert.equal(f.system.bossHp, 0);
  assert.equal(f.system.isComplete, true);
  assert.equal(f.growth.value.legacy.alliesSaved, 4);
  f.dispose();
});

test('a player who exhausts smoke energy can recover enough for another tactical attempt', () => {
  const f = fixture(Chapter4System);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  f.growth.spendEnergy(100);
  for (let i = 0; i < 120; i++) f.system.update(0.05);
  assert.ok(f.growth.value.energy >= 20, 'no renewable smoke energy remains after all rescues');
  f.dispose();
});

test('fragment disposal releases both instanced render allocations', () => {
  const group = new Group(), vfx = new FragmentVFX(group);
  let released = 0;
  for (const child of group.children) if (child.isInstancedMesh) child.addEventListener('dispose', () => released++);
  vfx.dispose();
  assert.equal(released, 2);
  assert.equal(group.children.length, 0);
});

test('the memory finale keeps the result closed until 5.8 seconds and completes once', () => {
  const f = fixture(Chapter4System);
  let completions = 0;
  const finale = new FinaleSystem(f.scene, () => completions++, () => {}, new SoundManager(), f.system.getAllyPositions());
  finale.update(4.7);
  assert.equal(completions, 0);
  finale.update(1.1);
  assert.equal(completions, 1);
  finale.update(1);
  assert.equal(completions, 1);
  finale.dispose(); f.dispose();
});

test('changing worlds disposes shared ground and textures once and removes old props', () => {
  const group = new Group(), environment = new EnvironmentRenderer(group);
  environment.setTheme('ruins');
  const oldGround = group.children.find(child => child.name === 'ground-ruins');
  let geometries = 0, textures = 0;
  oldGround.geometry.addEventListener('dispose', () => geometries++);
  oldGround.material.map.addEventListener('dispose', () => textures++);
  environment.setTheme('dojo');
  assert.equal(geometries, 1); assert.equal(textures, 1);
  assert.equal(oldGround.parent, null);
  assert.ok(group.children.some(child => child.name === 'ground-dojo'));
  environment.dispose(); assert.equal(group.children.length, 0);
});
