import { createServer } from 'vite';
import { Group, PerspectiveCamera, Vector3 } from 'three';
import { mkdir, writeFile } from 'node:fs/promises';

let canvases = 0;
const gradient = { addColorStop() {} };
const context = new Proxy({ createRadialGradient: () => gradient, createLinearGradient: () => gradient }, {
  get: (target, name) => target[name] ?? (() => {}), set: (target, name, value) => (target[name] = value, true),
});
globalThis.document = { createElement: () => { canvases++; return { width: 32, height: 32, getContext: () => context }; } };
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
try {
  const { AttackVFX } = await server.ssrLoadModule('/src/systems/AttackVFX.ts');
  const world = new Group(), vfx = new AttackVFX(world);
  const origin = new Vector3(), target = new Vector3(5, 0, -4), geometryIds = new Set(), textureIds = new Set();
  const started = performance.now();
  for (let cycle = 0; cycle < 100; cycle++) {
    for (const form of ['traveler', 'fighter', 'frontier', 'medic']) vfx.play(form, origin, { x: 1, y: 0 });
    for (const role of ['swordsman', 'hunter', 'scholar', 'dancer']) {
      vfx.companionShot(role, origin, target, false);
      vfx.companionShot(role, origin, target, true);
    }
    world.traverse(object => {
      if (object.geometry) geometryIds.add(object.geometry.uuid);
      if (object.material?.map) textureIds.add(object.material.map.uuid);
    });
    vfx.update(1);
  }
  const attackMilliseconds = performance.now() - started;
  const attackCanvases = canvases;
  vfx.dispose();
  const { Player } = await server.ssrLoadModule('/src/entities/Player.ts');
  const { EquipmentSystem } = await server.ssrLoadModule('/src/core/EquipmentSystem.ts');
  const { PlayerGrowth } = await server.ssrLoadModule('/src/core/PlayerGrowth.ts');
  const { SoundManager } = await server.ssrLoadModule('/src/core/SoundManager.ts');
  const { Chapter4System } = await server.ssrLoadModule('/src/systems/Chapter4System.ts');
  const player = new Player(), counters = { snapshots: 0, hudCallbacks: 0 };
  const scene = { player, world: new Group(), camera: new PerspectiveCamera(), canvas: { closest: () => null },
    playAttack(mode, direction) { player.startAttack(mode, direction); }, playCompanionAttack() {},
    setTheme() {}, setRevealRadius() {}, setRedFogZone() {}, clearFog() {}, goldBurst() {}, redBurst() {}, burstAt() {}, hitSparks() {}, shake() {}, zoomOutPulse() {} };
  const equipment = new EquipmentSystem(scene), growth = new PlayerGrowth(), sound = new SoundManager();
  const callbacks = new Proxy({}, { get: () => () => { counters.hudCallbacks++; } });
  const chapter = new Chapter4System(scene, growth, sound, { getMoveVector: () => ({ x: 0, y: 0 }) }, callbacks, equipment);
  chapter.nextBugs = chapter.waveTimer = chapter.chargeTimer = Infinity;
  for (const ally of chapter.allies) chapter.rescueAlly(ally);
  const snapshot = chapter.field.getLivingTargets.bind(chapter.field);
  chapter.field.getLivingTargets = (...args) => { counters.snapshots++; return snapshot(...args); };
  counters.hudCallbacks = 0;
  const aiStarted = performance.now();
  for (let frame = 0; frame < 600; frame++) chapter.update(1 / 60);
  const aiMilliseconds = performance.now() - aiStarted;
  chapter.dispose(); equipment.dispose(); player.dispose(); sound.dispose();
  const result = {
    scope: 'Actual Three.js effect creation and simulation, without a browser/GPU; Canvas drawing calls are stubbed. This is not FPS evidence.',
    node: process.version, effectCycles: 100, effectInvocations: 1200, canvases: attackCanvases,
    uniqueGeometries: geometryIds.size, uniqueTextures: textureIds.size, attackMilliseconds,
    simulationFrames: 600, ...counters, aiMilliseconds,
  };
  await mkdir('output/playwright/performance', { recursive: true });
  const file = process.argv[2] ?? 'latest';
  await writeFile(`output/playwright/performance/${file}.json`, JSON.stringify(result, null, 2));
  console.log('RUNTIME_PROFILE', JSON.stringify(result));
} finally { await server.close(); }
