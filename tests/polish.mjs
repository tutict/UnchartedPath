import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { createServer } from 'vite';
import { Box3, Group, LinearFilter, Matrix4, NearestFilter, PerspectiveCamera, Scene, Vector3 } from 'three';

// Canvas rasterization is browser-verified; these checks exercise real gameplay and Three ownership without a GPU.
const gradient = { addColorStop() {} };
const context = new Proxy({ createRadialGradient: () => gradient, createLinearGradient: () => gradient }, {
  get: (target, name) => target[name] ?? (() => {}), set: (target, name, value) => (target[name] = value, true),
});
globalThis.document = { createElement: () => ({ width: 16, height: 16, getContext: () => context }) };
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
after(() => server.close());
const { EquipmentSystem } = await server.ssrLoadModule('/src/core/EquipmentSystem.ts');
const { PlayerGrowth } = await server.ssrLoadModule('/src/core/PlayerGrowth.ts');
const { Player } = await server.ssrLoadModule('/src/entities/Player.ts');
const { SoundManager } = await server.ssrLoadModule('/src/core/SoundManager.ts');
const { Chapter1System } = await server.ssrLoadModule('/src/systems/Chapter1System.ts');
const { Chapter2System } = await server.ssrLoadModule('/src/systems/Chapter2System.ts');
const { Chapter3System } = await server.ssrLoadModule('/src/systems/Chapter3System.ts');
const { Chapter4System } = await server.ssrLoadModule('/src/systems/Chapter4System.ts');
const { EnemyField } = await server.ssrLoadModule('/src/systems/EnemyField.ts');
const { FinaleSystem } = await server.ssrLoadModule('/src/systems/FinaleSystem.ts');
const { EnvironmentRenderer } = await server.ssrLoadModule('/src/visual/EnvironmentRenderer.ts');
const { FragmentVFX } = await server.ssrLoadModule('/src/visual/FragmentVFX.ts');
const { ParticleSystem } = await server.ssrLoadModule('/src/visual/ParticleSystem.ts');
const { getScreenEdgeMarker } = await server.ssrLoadModule('/src/core/WaypointMath.ts');

function fixture(System) {
  const growth = new PlayerGrowth();
  const player = new Player();
  const scene = { player, world: new Group(), camera: new PerspectiveCamera(), canvas: { closest: () => null }, bursts: [], sparks: [], shakes: [],
    playAttack(mode, direction, target) { player.startAttack(mode, direction); this.attacks.push({ mode, direction, target }); },
    playCompanionAttack() {}, attacks: [],
    setTheme() {}, setRevealRadius() {}, setRedFogZone() {}, clearFog() {}, goldBurst() {}, redBurst() {},
    burstAt(...args) { this.bursts.push(args); }, hitSparks(...args) { this.sparks.push(args); },
    shake(...args) { this.shakes.push(args); }, zoomOutPulse() {},
    legalSpawn(x, z, target) { return target.set(Math.max(-19, Math.min(19, x)), 0, Math.max(-19, Math.min(19, z))); } };
  const input = { getMoveVector: () => ({ x: 0, y: 0 }), isActionPrimaryPressed: () => false };
  const equipment = new EquipmentSystem(scene);
  const events = { complete: 0, tree: [], hitStops: [] };
  const callbacks = new Proxy({ onComplete: () => events.complete++, onTree: (...args) => events.tree.push(args), onHitStop: seconds => events.hitStops.push(seconds) }, { get: (target, name) => target[name] ?? (() => {}) });
  const system = new System(scene, growth, new SoundManager(), input, callbacks, equipment);
  return { system, growth, scene, input, equipment, events, dispose() { system.dispose(); equipment.dispose(); player.dispose(); } };
}

function companionContext(overrides = {}) {
  return {
    enemies: [], player: { x: 0, z: 0 }, boss: { x: 0, z: -8, hp: 150, shield: 100 },
    hazards: [], allRescued: false, bounds: { minX: -15.5, maxX: 15.5, minZ: -15.5, maxZ: 15.5 },
    ...overrides,
  };
}

test('a downed companion cannot move or attack, and a rescued swordsman pursues the nearest living mob', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  const ai = new CompanionAI('swordsman', 0, { x: 0, z: 0 });
  const context = companionContext({ enemies: [{ id: 1, x: 10, z: 0, hp: 52 }, { id: 2, x: 6, z: 0, hp: 52 }, { id: 3, x: 1, z: 0, hp: 0 }] });
  assert.equal(ai.state, 'DOWNED');
  assert.equal(ai.update(0.05, context), undefined);
  assert.equal(ai.x, 0);
  ai.revive();
  const attacks = [];
  for (let i = 0; i < 90; i++) { const attack = ai.update(0.05, context); if (attack) attacks.push(attack); }
  assert.equal(ai.state, 'COMBAT_MOB');
  assert.ok(ai.x > 3 && ai.x < 6);
  assert.ok(attacks.length > 0);
  assert.ok(attacks.every(attack => attack.kind === 'mob' && attack.targetId === 2 && attack.damage > 0));
  assert.equal(context.enemies[1].hp, 52, 'AI emits intentions; the chapter owns damage');
});

test('companions use mob-first selection, but clear fields or all four rescues select boss formation and fire', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  const ai = new CompanionAI('hunter', 1, { x: 10, z: 8 });
  ai.revive();
  const mob = companionContext({ enemies: [{ id: 1, x: 5, z: 8, hp: 52 }] });
  ai.update(0.05, mob);
  assert.equal(ai.state, 'COMBAT_MOB');
  const attacks = [];
  for (let i = 0; i < 120; i++) { const attack = ai.update(0.05, { ...mob, allRescued: true }); if (attack) attacks.push(attack); }
  assert.equal(ai.state, 'FOCUS_BOSS');
  assert.ok(Math.hypot(ai.x, ai.z) < 6);
  assert.ok(attacks.some(attack => attack.kind === 'boss' && attack.damage > 0));
  ai.update(0.05, companionContext());
  assert.equal(ai.state, 'FOCUS_BOSS');
});

test('every profession can fire from a reachable formation even when the player stands at the arena edge', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  const context = companionContext({ player: { x: 15.5, z: 0 }, boss: { x: 15.5, z: -8, hp: 150, shield: 100 }, allRescued: true });
  for (const [index, role] of ['swordsman', 'hunter', 'scholar', 'dancer'].entries()) {
    const ai = new CompanionAI(role, index, { x: 0, z: 0 });
    ai.revive();
    let shots = 0;
    for (let i = 0; i < 400; i++) if (ai.update(0.05, context)?.kind === 'boss') shots++;
    assert.ok(shots > 0, `${role} is stuck at an unreachable formation point`);
    assert.ok(Math.abs(ai.x) <= 15.5 && Math.abs(ai.z) <= 15.5);
  }
});

test('the four focus positions span a semicircle', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  const positions = [], actions = [];
  for (const [index, role] of ['swordsman', 'hunter', 'scholar', 'dancer'].entries()) {
    const ai = new CompanionAI(role, index, { x: 0, z: 0 });
    ai.revive();
    for (let i = 0; i < 100; i++) { const action = ai.update(0.05, companionContext()); if (action) actions.push({ role, ...action }); }
    positions.push(ai);
  }
  assert.ok(Math.abs(positions[0].z) < 0.1 && Math.abs(positions[3].z) < 0.1);
  assert.ok(positions[0].x < -4 && positions[3].x > 4);
  assert.ok(positions[1].z < -3.5 && positions[2].z < -3.5);
});

test('the dancer restores active allies while its squad is focusing the boss', () => {
  const f = fixture(Chapter4System);
  f.system.nextBugs = f.system.waveTimer = f.system.chargeTimer = Infinity;
  f.scene.player.position.set(0, 0, 0);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  const friend = f.system.allies[0], dancer = f.system.allies[3];
  for (const ally of [friend, dancer]) { ally.ai.x = 3.63; ally.ai.z = -2.1; ally.root.position.set(3.63, 0, -2.1); }
  friend.ai.hp = 5;
  for (let i = 0; i < 15; i++) f.system.update(0.05);
  assert.ok(friend.hp > 5, 'Boss focus must preserve the dancer support role');
  assert.equal(friend.rescued, true);
  f.dispose();
});

test('a companion at the red circle center or arena edge reaches safety before detonation and stops firing while evading', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  for (const [start, center] of [[{ x: 0, z: 0 }, { x: 0, z: 0 }], [{ x: 14, z: 0 }, { x: 11, z: 0 }]]) {
    const ai = new CompanionAI('scholar', 2, start);
    ai.revive();
    const context = companionContext({ hazards: [{ ...center, radius: 9.5, seconds: 1.05 }] });
    assert.equal(ai.update(0.05, context), undefined);
    assert.equal(ai.evading, true);
    for (let i = 0; i < 19; i++) ai.update(0.05, context);
    assert.ok(Math.hypot(ai.x - center.x, ai.z - center.z) > 9.5, 'The warning must produce actual safe movement');
    assert.ok(Math.abs(ai.x) <= 15.5 && Math.abs(ai.z) <= 15.5);
  }
});

test('a dancer emits support pulses without reviving downed allies, and celebration moves toward the player without attacks', async () => {
  const { CompanionAI } = await server.ssrLoadModule('/src/entities/CompanionAI.ts');
  const ai = new CompanionAI('dancer', 3, { x: 8, z: 0 });
  ai.revive();
  const context = companionContext({ enemies: [{ id: 1, x: 4, z: 0, hp: 52 }] });
  const pulse = ai.update(0.05, context);
  assert.equal(pulse.kind, 'support');
  assert.ok(pulse.heal > 0 && pulse.speedBoost > 1);
  ai.celebrate();
  for (let i = 0; i < 90; i++) assert.equal(ai.update(0.05, companionContext({ boss: { x: 0, z: -8, hp: 0, shield: 0 } })), undefined);
  assert.equal(ai.state, 'CELEBRATE');
  assert.ok(Math.hypot(ai.x, ai.z) < 4);
  ai.down();
  const x = ai.x, z = ai.z;
  ai.update(0.1, context);
  assert.deepEqual([ai.x, ai.z, ai.state], [x, z, 'DOWNED']);
});

test('all four player attacks use separate weapons, lock their facing and finish after a quarter second', () => {
  const player = new Player();
  for (const form of ['traveler', 'fighter', 'frontier', 'medic']) {
    player.setForm(form);
    player.startAttack('primary', { x: -1, y: 0 });
    player.update(0.1, 0.1);
    assert.equal(player.isAttacking, true);
    assert.equal(player.weaponRoot.visible, true);
    assert.match(player.sprite.material.map.name, /attack/);
    assert.equal(player.sprite.material.map.repeat.x, -1);
    assert.ok(player.weaponRoot.children.some(sprite => sprite.material.map.image.width === 32));
    assert.equal(player.position.x, 0, 'The visual lunge must not teleport gameplay position');
    player.update(0.16, 0.26);
    assert.equal(player.isAttacking, false);
    assert.equal(player.weaponRoot.visible, false);
    assert.match(player.sprite.material.map.name, /idle/);
  }
  player.startAttack('inject', { x: 1, y: 0 });
  player.reset();
  assert.equal(player.isAttacking, false);
  assert.equal(player.weaponRoot.visible, false);
  player.dispose();
});

test('attack effects have distinct forms, and expire or clear their render resources', async () => {
  const { AttackVFX } = await server.ssrLoadModule('/src/systems/AttackVFX.ts');
  const world = new Group(), effects = new AttackVFX(world);
  for (const form of ['traveler', 'fighter', 'frontier', 'medic']) effects.play(form, new Vector3(), { x: 1, y: 0 }, 'primary');
  const root = world.getObjectByName('attack-effects');
  assert.equal(root.children.length, 4);
  assert.equal(new Set(root.children.map(effect => effect.name)).size, 4);
  effects.update(2);
  assert.equal(root.children.length, 0);
  effects.play('medic', new Vector3(), { x: 1, y: 0 }, 'rescue', new Vector3(4, 0, 0));
  effects.clear();
  assert.equal(root.children.length, 0);
  effects.dispose();
  assert.equal(world.children.length, 0);
});

test('repeated attacks reuse static GPU assets and release them only when their owning system is disposed', async () => {
  const { AttackVFX } = await server.ssrLoadModule('/src/systems/AttackVFX.ts');
  const world = new Group(), effects = new AttackVFX(world), origin = new Vector3(), target = new Vector3(5, 0, -4);
  const fire = () => {
    for (const form of ['traveler', 'fighter', 'frontier', 'medic']) effects.play(form, origin, { x: 1, y: 0 });
    for (const role of ['swordsman', 'hunter', 'scholar', 'dancer']) effects.companionShot(role, origin, target, false);
  };
  fire();
  const assets = new Set();
  world.traverse(object => {
    if (!object.isSprite && object.geometry?.type !== 'BufferGeometry' && object.geometry) assets.add(object.geometry);
    if (object.material?.map) assets.add(object.material.map);
  });
  const disposed = new Map([...assets].map(asset => [asset, 0]));
  for (const asset of assets) asset.addEventListener('dispose', () => disposed.set(asset, disposed.get(asset) + 1));
  effects.update(1);
  assert.ok([...disposed.values()].every(count => count === 0), 'A finished effect must not invalidate shared static GPU assets');
  const createElement = document.createElement;
  let canvases = 0;
  document.createElement = (...args) => { canvases++; return createElement(...args); };
  try {
    for (let i = 0; i < 20; i++) {
      fire();
      world.traverse(object => {
        if (object.material?.map) assert.ok(assets.has(object.material.map));
        if (!object.isSprite && object.geometry?.type !== 'BufferGeometry' && object.geometry) assert.ok(assets.has(object.geometry));
      });
      effects.update(1);
    }
    assert.equal(canvases, 0, 'Replayed attacks must reuse their 32px textures');
  } finally { document.createElement = createElement; effects.dispose(); }
  assert.ok([...disposed.values()].every(count => count === 1));
});

test('cached attack arcs still face the aim direction and simultaneous electric chains keep separate buffers', async () => {
  const { AttackVFX } = await server.ssrLoadModule('/src/systems/AttackVFX.ts');
  const world = new Group(), effects = new AttackVFX(world);
  for (const [direction, expected] of [[{ x: -1, y: 0 }, [-1, 0]], [{ x: 0, y: -1 }, [0, -1]]]) {
    effects.play('fighter', new Vector3(), direction);
    world.updateMatrixWorld(true);
    const arc = world.getObjectByName('attack-effects').children[0].children[0];
    const point = new Vector3().fromBufferAttribute(arc.geometry.getAttribute('position'), 24).applyMatrix4(arc.matrixWorld);
    assert.ok(point.x * expected[0] + point.z * expected[1] > 0.5);
    effects.clear();
  }
  effects.play('medic', new Vector3(), { x: 1, y: 0 }, 'rescue', new Vector3(4, 0, 0));
  effects.play('medic', new Vector3(), { x: -1, y: 0 }, 'rescue', new Vector3(-4, 0, 0));
  effects.update(0.1);
  const chains = world.getObjectByName('attack-effects').children.map(root => root.children[0].geometry);
  assert.notEqual(chains[0], chains[1]);
  assert.equal(chains[0].getAttribute('position').getX(8), 4);
  assert.equal(chains[1].getAttribute('position').getX(8), -4);
  let disposals = 0;
  for (const geometry of chains) geometry.addEventListener('dispose', () => disposals++);
  effects.clear();
  assert.equal(disposals, 2);
  effects.dispose();
});

test('stardust and vine rows use bounded instanced batches and release their instance buffers', async () => {
  const { AttackVFX } = await server.ssrLoadModule('/src/systems/AttackVFX.ts');
  const world = new Group(), effects = new AttackVFX(world);
  effects.play('traveler', new Vector3(), { x: 1, y: 0 });
  effects.play('frontier', new Vector3(), { x: 1, y: 0 });
  const root = world.getObjectByName('attack-effects');
  const stars = root.children[0].children.find(mesh => mesh.isInstancedMesh);
  const vines = root.children[1].children.find(mesh => mesh.isInstancedMesh);
  assert.ok(stars && vines, 'Repeated meshes should render through instanced batches');
  assert.equal(stars.count, 16);
  assert.equal(vines.count, 8);
  const first = new Matrix4();
  stars.getMatrixAt(0, first);
  const initialRadius = first.elements[12];
  effects.update(0.3);
  stars.getMatrixAt(0, first);
  assert.ok(first.elements[12] > initialRadius + 2);
  vines.getMatrixAt(7, first);
  assert.ok(first.elements[12] > 8);
  let released = 0;
  for (const mesh of [stars, vines]) mesh.addEventListener('dispose', () => released++);
  effects.clear();
  assert.equal(released, 2);
  effects.dispose();
});

test('AI combat targets provide a stable live view while diagnostic snapshots remain detached', () => {
  const f = fixture(Chapter4System), field = f.system.field;
  field.spawn('bug', 3, 0, 0);
  const view = field.getCombatTargets(), snapshot = field.getLivingTargets()[0];
  assert.equal(view, field.getCombatTargets());
  field.hitTarget(snapshot.id, 20, new Vector3(), 0x92f5a5);
  assert.equal(view[0].hp, 32);
  assert.equal(snapshot.hp, 52);
  field.enemies[0].position.x = 4;
  assert.equal(view[0].x, 4);
  f.dispose();
});

test('fourth-act updates avoid per-frame target snapshots and limit periodic HUD writes while HP events stay immediate', () => {
  const f = fixture(Chapter4System);
  let snapshots = 0, healthUpdates = 0, lastHp = 150;
  const original = f.system.field.getLivingTargets.bind(f.system.field);
  f.system.field.getLivingTargets = () => { snapshots++; return original(); };
  f.system.callbacks.onHealth = () => { healthUpdates++; };
  f.system.callbacks.onBossHealth = hp => { lastHp = hp; };
  for (let frame = 0; frame < 60; frame++) f.system.update(1 / 60);
  assert.ok(healthUpdates <= 12, `Periodic HUD wrote ${healthUpdates} times in one second`);
  assert.equal(snapshots, 0);
  f.system.bossShieldValue = 0;
  f.system.damageBoss(7);
  assert.equal(lastHp, 143);
  f.dispose();
});

test('enemy target snapshots support real companion hits and forward vine piercing without hitting side targets', () => {
  const f = fixture(Chapter3System), field = f.system.field;
  field.spawn('bug', 3, 0, 0);
  field.spawn('bug', 6, 0, 1);
  field.spawn('bug', 3, 3, 2);
  const targets = field.getLivingTargets();
  assert.equal(new Set(targets.map(target => target.id)).size, 3);
  field.hitTarget(targets[0].id, 20, new Vector3(), 0x92f5a5);
  assert.equal(field.getLivingTargets()[0].hp, 32);
  field.strikeLine(new Vector3(), { x: 1, y: 0 }, 9.5, 0.8, 12);
  assert.deepEqual(field.getLivingTargets().map(target => target.hp), [20, 40, 52]);
  field.hitTarget(targets[0].id, 100, new Vector3(), 0xffd686);
  assert.equal(field.getLivingTargets().some(target => target.id === targets[0].id), false);
  f.dispose();
});

test('the martial artist qi wave damages and launches mobs in its displayed forward reach', () => {
  const f = fixture(Chapter2System);
  f.scene.player.position.set(0, 0, 0);
  f.scene.player.move({ x: 1, y: 0 }, 0);
  f.system.field.spawn('sand', 6.5, 0, 0);
  const enemy = f.system.field.enemies[0];
  f.system.primaryAction();
  assert.ok(enemy.hp <= 0);
  assert.ok(enemy.knockback.x > 15);
  f.dispose();
});

test('rescued companions actually pursue and damage bugs, then all four form up and gradually break the boss shield', () => {
  const f = fixture(Chapter4System);
  f.system.nextBugs = f.system.waveTimer = f.system.chargeTimer = Infinity;
  f.scene.player.position.set(0, 0, 10);
  const ally = f.system.allies[0];
  f.system.rescueAlly(ally);
  f.system.field.spawn('bug', -8, -11, 0);
  const start = ally.root.position.clone();
  for (let i = 0; i < 55; i++) f.system.update(0.05);
  assert.ok(ally.root.position.distanceTo(start) > 1);
  assert.ok(f.system.field.getLivingTargets().length === 0 || f.system.field.getLivingTargets()[0].hp < 52);
  f.system.field.clear();
  for (const mate of f.system.allies) f.system.rescueAlly(mate);
  assert.equal(f.system.bossShieldValue, 100, 'Rescue count must not replace actual shield damage');
  let partial = false;
  for (let i = 0; i < 240; i++) {
    f.system.update(0.05);
    if (f.system.bossShieldValue > 0 && f.system.bossShieldValue < 100) partial = true;
  }
  assert.equal(partial, true);
  assert.equal(f.system.bossShieldValue, 0);
  assert.ok(f.system.allies.every(mate => mate.ai.state === 'FOCUS_BOSS'));
  assert.equal(f.system.bossHp, 150, 'Companion beams break shields; the player delivers the overdose');
  f.dispose();
});

test('medic A heals a forward injured ally to full, ignores a downed ally behind, and injects an exposed boss', () => {
  const f = fixture(Chapter4System);
  f.scene.player.position.set(0, 0, 0);
  const front = f.system.allies[0], back = f.system.allies[1];
  front.root.position.set(0, 0, -4);
  back.root.position.set(0, 0, 4);
  f.system.primaryAction();
  assert.equal(front.rescued, true);
  assert.equal(front.hp, 30);
  assert.equal(f.scene.attacks.at(-1).mode, 'rescue');
  front.ai.hp = 9;
  f.system.attackRemaining = 0;
  f.system.primaryAction();
  assert.equal(front.hp, 30);
  assert.equal(f.system.rescued, 1);
  f.system.attackRemaining = 0;
  f.system.primaryAction();
  assert.equal(back.rescued, false);
  f.system.bossShieldValue = 0;
  f.system.bossState = 'stunned';
  f.system.attackRemaining = 0;
  f.system.primaryAction();
  assert.equal(f.system.bossHp, 75);
  assert.equal(f.scene.player.isAttacking, true, 'The accepted injection survives the phase transition');
  assert.equal(f.scene.player.weaponRoot.visible, true);
  f.scene.player.update(0.2, 0.2);
  assert.equal(f.scene.player.isAttacking, true);
  f.scene.player.update(0.06, 0.26);
  assert.equal(f.scene.player.isAttacking, false);
  assert.equal(f.scene.attacks.at(-1).mode, 'inject');
  assert.equal(front.ai.state, 'DOWNED');
  assert.equal(f.system.bossShieldValue, 100);
  f.dispose();
});

test('partial squads emit shield-break beams only from active allies', () => {
  const f = fixture(Chapter4System);
  f.system.rescueAlly(f.system.allies[0]);
  f.system.rescueAlly(f.system.allies[3]);
  f.system.clearTransientResources();
  f.system.breakShield();
  const beams = f.system.effects.filter(effect => effect.root.children.some(mesh => mesh.geometry === f.system.beamGeometry));
  assert.equal(beams.length, 2);
  f.dispose();
});

test('the final injection finishes its quarter-second animation before starting DMW', () => {
  const f = fixture(Chapter4System);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  f.system.breakShield();
  f.system.bossHp = 75;
  f.system.poisonBoss();
  for (let i = 0; i < 12; i++) { f.system.update(1 / 60); f.scene.player.update(1 / 60, i / 60); }
  assert.equal(f.events.complete, 0, 'DMW must wait for the final quarter-second attack');
  for (let i = 0; i < 5; i++) { f.system.update(1 / 60); f.scene.player.update(1 / 60, 0.2 + i / 60); }
  assert.equal(f.events.complete, 1);
  f.dispose();
});

test('dancer pulses heal active allies and ground waves can down them without reviving untouched companions', () => {
  const f = fixture(Chapter4System);
  f.system.nextBugs = f.system.waveTimer = f.system.chargeTimer = Infinity;
  const fighter = f.system.allies[0], dancer = f.system.allies[3];
  f.system.rescueAlly(fighter);
  f.system.rescueAlly(dancer);
  for (const mate of [fighter, dancer]) { mate.ai.x = 0; mate.ai.z = 0; mate.root.position.set(0, 0, 0); }
  fighter.ai.hp = 5;
  f.system.field.spawn('bug', 4, 0, 0);
  f.system.update(0.05);
  assert.ok(fighter.hp > 5);
  assert.equal(f.system.allies[1].rescued, false);
  fighter.ai.hp = 5;
  f.system.bossRoot.position.set(0, 0, 0);
  f.system.spawnGroundWave();
  f.system.updateGroundWaves(1.1);
  assert.equal(fighter.ai.state, 'DOWNED');
  assert.equal(fighter.sprite.material.map, fighter.frames.fallen);
  f.dispose();
});

test('the four player forms switch to crisp 32px textures and walk with mirrored UVs and a grounded shadow', () => {
  const player = new Player();
  const maps = [];
  for (const chapter of [1, 2, 3, 4]) {
    player.setAppearanceByChapter(chapter);
    maps.push(player.sprite.material.map);
    assert.equal(player.sprite.material.map.image.width, 32);
    assert.equal(player.sprite.material.map.image.height, 32);
    assert.equal(player.sprite.material.map.magFilter, NearestFilter);
    assert.equal(player.sprite.material.map.minFilter, NearestFilter);
  }
  assert.equal(new Set(maps).size, 4);
  player.update(0, 0);
  const idleY = player.sprite.position.y;
  player.move({ x: -1, y: 0 }, 0.1);
  player.update(0.08, Math.PI / 28);
  assert.equal(player.sprite.material.map.repeat.x, -1);
  assert.equal(player.sprite.material.map.offset.x, 1);
  assert.ok(player.sprite.position.y >= idleY + 0.11);
  assert.equal(player.shadow.geometry.type, 'CircleGeometry');
  assert.ok(Math.abs(player.shadow.position.y - 0.02) < 1e-8);
  assert.ok(player.shadow.scale.x < 1);
  player.move({ x: 1, y: 0 }, 0.15);
  player.update(0.08, 0.2);
  assert.equal(player.sprite.material.map.repeat.x, 1);
  player.dispose();
});

test('medic allies use four different fallen sprites and regain their opaque combat pose when rescued', () => {
  const f = fixture(Chapter4System);
  const allies = f.system.allies;
  assert.ok(allies.every(ally => ally.sprite?.material.map.image.width === 32 && ally.sprite.material.opacity < 1));
  const fallen = allies.map(ally => ally.sprite.material.map);
  assert.equal(new Set(fallen).size, 4);
  for (const ally of allies) f.system.rescueAlly(ally);
  assert.ok(allies.every((ally, index) => ally.sprite.material.opacity === 1 && ally.sprite.material.map !== fallen[index]));
  f.system.breakShield();
  f.system.poisonBoss();
  assert.equal(allies[0].sprite.material.map, fallen[0]);
  assert.equal(allies[1].sprite.material.map, fallen[1]);
  assert.equal(allies[2].sprite.material.opacity, 1);
  f.dispose();
});

test('particle bursts saturate a 300-particle pool and leave room for finale layers', () => {
  const particles = new ParticleSystem(new Scene());
  const center = new Vector3();
  particles.burstAt(center, 0xffffff, 900, 4, 1);
  assert.equal(particles.geometry.drawRange.count, 300);
  particles.setCapacity(64);
  particles.burstAt(center, 0xffffff, 900, 4, 1);
  assert.equal(particles.geometry.drawRange.count, 64);
  particles.update(2);
  assert.equal(particles.geometry.drawRange.count, 0);
  particles.dispose();
});

test('arena placement stays within the current playable bounds and clears prop footprints', () => {
  const group = new Group();
  const environment = new EnvironmentRenderer(group);
  const position = new Vector3();
  for (const [theme, minZ] of [['ruins', -19], ['wilderness', -19], ['frontier', -10.6]]) {
    environment.setTheme(theme);
    for (let x = -24; x <= 24; x += 3) for (let z = -24; z <= 24; z += 3) {
      environment.legalSpawn(x, z, { minX: -19, maxX: 19, minZ, maxZ: 19 }, position, 0.6);
      assert.ok(position.x >= -18.4 && position.x <= 18.4);
      assert.ok(position.z >= minZ + 0.6 && position.z <= 18.4);
      for (const prop of group.children.slice(1)) {
        const box = new Box3().setFromObject(prop);
        if (box.min.y > 1.25 || box.max.y < 0) continue;
        assert.ok(position.x < box.min.x - 0.59 || position.x > box.max.x + 0.59
          || position.z < box.min.z - 0.59 || position.z > box.max.z + 0.59);
      }
    }
  }
  environment.dispose();
});

test('frontier grass reuses 48 slots and expires after traversal', () => {
  const f = fixture(Chapter3System);
  for (let index = 0; index < 120; index++) {
    f.scene.player.position.x = index % 2 ? 2 : -2;
    f.system.trail.update(0.025, f.scene.player.position);
  }
  assert.equal(f.system.trail.mesh.count, 48);
  f.system.trail.update(10, f.scene.player.position);
  assert.equal(f.system.trail.mesh.count, 0);
  f.dispose();
});

test('frontier nutrients land in front of the wall and return even when the player walks away', () => {
  const f = fixture(Chapter3System);
  f.system.reset();
  const requested = new Vector3(0, 0, -17);
  f.scene.legalSpawn = (_x, z, target) => target.set(0, 0, Math.max(z, f.scene.player.movementBounds.minZ + 0.6));
  f.system.dropNutrient(requested);
  assert.equal(f.system.fragmentCount, 0);
  const orb = f.system.nutrients.find(orb => orb.mesh.visible);
  assert.ok(orb.mesh.position.z >= -10);
  for (let step = 0; step < 140; step++) f.system.update(0.05);
  assert.equal(f.system.fragmentCount, 1);
  assert.equal(orb.mesh.visible, false);
  f.dispose();
});

test('critical recovery appears without a kill, restores both resources and waits for cooldown', async () => {
  const { RecoverySystem } = await server.ssrLoadModule('/src/systems/RecoverySystem.ts');
  const f = fixture(Chapter1System);
  const recovery = new RecoverySystem(f.scene, f.growth, new SoundManager(), () => {});
  f.growth.damage(84);
  f.growth.spendEnergy(100);
  for (let i = 0; i < 60; i++) recovery.update(0.05);
  assert.equal(f.growth.value.hp, 38);
  assert.equal(f.growth.value.energy, 28);
  f.growth.damage(15);
  f.growth.spendEnergy(28);
  for (let i = 0; i < 60; i++) recovery.update(0.05);
  assert.equal(f.growth.value.hp, 23);
  assert.equal(f.growth.value.energy, 0);
  recovery.dispose();
  f.dispose();
});

test('the same drop roll succeeds under critical pressure and can restore the wish tree', async () => {
  const { RecoverySystem } = await server.ssrLoadModule('/src/systems/RecoverySystem.ts');
  const f = fixture(Chapter2System);
  f.system.health = 57;
  const recovery = new RecoverySystem(f.scene, f.growth, new SoundManager(), () => {});
  const tree = { health: () => f.system.treeHealth, restore: amount => f.system.restoreTreeHealth(amount) };
  recovery.reset(tree);
  const roll = Math.random;
  Math.random = () => 0.4;
  try {
    recovery.tryDrop(f.scene.player.position);
    assert.equal(recovery.orb.visible, false);
    f.system.health = 22;
    recovery.tryDrop(f.scene.player.position);
    assert.equal(recovery.orb.visible, true);
    recovery.update(0.1);
    assert.equal(f.system.treeHealth, 40);
  } finally {
    Math.random = roll;
    recovery.dispose();
    f.dispose();
  }
});

test('chapter one awards breakthrough on the twentieth shard', () => {
  const f = fixture(Chapter1System);
  for (const shard of f.system.fragments.slice(0, 19)) f.system.collectFragment(shard);
  assert.equal(f.system.isComplete, false);
  assert.equal(f.growth.value.legacy.breakthrough, false);
  for (const shard of f.system.fragments.slice(19, 20)) f.system.collectFragment(shard);
  assert.equal(f.system.isComplete, true);
  assert.equal(f.growth.value.legacy.breakthrough, true);
  f.dispose();
});

test('chapter one shows a gold waypoint only in the final eight fragments and points at the nearest', () => {
  const f = fixture(Chapter1System);
  f.system.update(0.016);
  assert.ok(f.system.waypointArrow);
  assert.equal(f.system.waypointArrow.visible, false);
  for (const shard of f.system.fragments.slice(0, 12)) f.system.collectFragment(shard);
  f.system.elapsed = 30;
  f.system.update(0.016);
  assert.equal(f.system.waypointArrow.visible, true);
  const pointer = f.system.waypointArrow.position.clone().sub(f.scene.player.position).setY(0).normalize();
  assert.ok(pointer.dot(new Vector3(8, 0, -5).normalize()) > 0.99);
  f.system.collectFragment(f.system.fragments[12]);
  f.system.collectFragment(f.system.fragments[13]);
  f.system.collectFragment(f.system.fragments[14]);
  f.system.collectFragment(f.system.fragments[15]);
  f.system.update(0.016);
  assert.equal(f.system.waypointArrow.visible, false);
  f.dispose();
});

test('offscreen threat projections map to edge pips, visible threats produce no pip', () => {
  assert.equal(getScreenEdgeMarker(0.5, 0.2, 0), null);
  const right = getScreenEdgeMarker(1.4, 0.2, 0);
  assert.ok(right);
  assert.equal(right.edge, 'right');
  assert.ok(Math.abs(right.x - 0.94) < 1e-10);
  assert.ok(Math.abs(right.y - 0.13428571428571429) < 1e-10);
  const behind = getScreenEdgeMarker(0, 0, 1.2);
  assert.equal(behind.edge, 'top');
  assert.equal(behind.y, 0.94);
});

test('tree defense exposes live enemies to the viewport projection and skips defeated targets', () => {
  const f = fixture(Chapter2System);
  for (const [x, z] of [[0, -18], [0, -4], [18, 0], [0, 18], [-18, 0]]) {
    f.system.field.spawn('sand', x, z, 0);
  }
  f.system.field.enemies[1].hp = 0;
  const targets = f.system.getThreatPositions();
  assert.equal(targets.length, 4);
  assert.deepEqual(targets.map(target => [target.x, target.z]), [[0, -18], [18, 0], [0, 18], [-18, 0]]);
  f.dispose();
});

test('lantern burns, reveals and slows only nearby enemies until they leave the aura', () => {
  const f = fixture(Chapter1System);
  const enemy = { position: new Vector3(3, 0, 0), knockback: new Vector3(), hp: 50, speedFactor: 1, revealed: false };
  f.equipment.unlock(0);
  f.equipment.update(0.5, [enemy]);
  assert.equal(enemy.hp, 40.5);
  assert.equal(enemy.speedFactor, 0.8);
  assert.equal(enemy.revealed, true);
  enemy.position.x = 12;
  f.equipment.update(0.5, [enemy]);
  assert.equal(enemy.hp, 40.5);
  assert.equal(enemy.speedFactor, 1);
  assert.equal(enemy.revealed, false);
  f.dispose();
});

test('a struck red-fog ghost flashes white for eighty milliseconds and sheds five sparks', () => {
  const f = fixture(Chapter1System);
  const ghost = f.system.ghosts[0];
  ghost.visual.root.position.set(2, 0, 0);
  f.system.primaryAction();
  f.system.update(0.04);
  assert.equal(ghost.visual.body.material.color.getHex(), 0xffffff);
  assert.deepEqual(f.scene.sparks.at(-1).slice(1), [0xff547a, 5]);
  f.system.update(0.05);
  assert.equal(ghost.visual.body.material.color.getHex(), 0xd96a83);
  f.dispose();
});

test('lantern damage sparks are throttled while continuous burn damage remains exact', () => {
  const f = fixture(Chapter2System);
  f.equipment.unlock(0);
  const field = new EnemyField(f.scene, f.equipment);
  field.spawn('sand', 3, 0, 0);
  const enemy = field.enemies[0];
  const initialHealth = enemy.hp;
  f.equipment.update(0.1, field.enemies);
  assert.ok(Math.abs(enemy.hp - (initialHealth - 1.9)) < 1e-10);
  assert.deepEqual(f.scene.sparks.at(-1).slice(1), [0xffb44e, 5]);
  const sparkCount = f.scene.sparks.length;
  f.equipment.update(0.05, field.enemies);
  assert.ok(Math.abs(enemy.hp - (initialHealth - 2.85)) < 1e-10);
  assert.equal(f.scene.sparks.length, sparkCount);
  f.equipment.update(0.12, field.enemies);
  assert.ok(Math.abs(enemy.hp - (initialHealth - 5.13)) < 1e-10);
  assert.equal(f.scene.sparks.length, sparkCount + 1);
  field.dispose();
  f.dispose();
});

test('a gauntlet hit flashes each enemy white, recoils it, and emits five impact sparks', () => {
  const f = fixture(Chapter3System);
  f.equipment.unlock(1);
  const field = new EnemyField(f.scene, f.equipment);
  field.spawn('guard', 2, 0, 0);
  const enemy = field.enemies[0];
  enemy.hp = 140;
  const originalColor = enemy.body.material.color.getHex();
  const originalPosition = enemy.position.clone();
  field.punch({ x: 1, y: 0 });
  assert.equal(enemy.body.material.color.getHex(), 0xffffff);
  assert.equal(enemy.hitRemaining, 0.08);
  assert.deepEqual(f.scene.sparks.at(-1).slice(1), [0xff672e, 5]);
  field.update(0.04, () => f.scene.player.position, 0, () => {}, () => {});
  assert.equal(enemy.body.material.color.getHex(), 0xffffff);
  assert.ok(enemy.position.x > originalPosition.x);
  field.update(0.05, () => f.scene.player.position, 0, () => {}, () => {});
  assert.equal(enemy.hitRemaining, 0);
  assert.equal(enemy.body.material.color.getHex(), originalColor);
  field.dispose();
  f.dispose();
});

test('impact sparks spawn as five visible points around the enemy feet', () => {
  const scene = new Scene();
  const particles = new ParticleSystem(scene);
  const center = new Vector3(3, 0.04, -2);
  const first = particles.highWaterMark;
  particles.hitSparks(center, 0xff672e, 5);
  assert.equal(particles.highWaterMark - first, 5);
  for (let index = first; index < first + 5; index++) {
    const offset = index * 3;
    const dx = particles.positions[offset] - center.x;
    const dy = particles.positions[offset + 1] - center.y;
    const dz = particles.positions[offset + 2] - center.z;
    assert.ok(Math.hypot(dx, dz) >= 0.89 && Math.hypot(dx, dz) <= 1.03);
    assert.ok(Math.abs(dy) < 1e-8);
  }
  particles.dispose();
});

test('souls grow the wish tree only on arrival, and the 15th clears the arena once', () => {
  const f = fixture(Chapter2System);
  f.equipment.unlock(0);
  f.system.reset();
  f.system.sendSoul(new Vector3(2.2, 0, 0));
  f.system.update(0.4);
  assert.equal(f.system.fragmentCount, 0);
  f.system.update(0.4);
  assert.equal(f.system.fragmentCount, 1);
  assert.equal(f.events.tree.at(-1)[0], 1 / 15);
  const seedlingScale = f.system.tree.scale.y;
  for (let i = 0; i < 13; i++) f.system.sendSoul(new Vector3(1.5, 0, 0));
  f.system.update(0.73);
  assert.equal(f.system.isComplete, false);
  f.system.sendSoul(new Vector3(-3, 0, 0));
  f.system.update(0.73);
  assert.equal(f.system.isComplete, true);
  assert.equal(f.events.tree.at(-1)[0], 1);
  assert.ok(f.system.tree.scale.y > seedlingScale * 3);
  for (let i = 0; i < 50; i++) f.system.update(0.05);
  assert.equal(f.events.complete, 1);
  f.dispose();
});

test('the inherited gauntlet hits a wide forward arc, and charged wall layers each take a punch', () => {
  const f = fixture(Chapter3System);
  f.equipment.unlock(0);
  f.equipment.unlock(1);
  f.system.reset();
  const forward = { position: new Vector3(1, 0, 1), knockback: new Vector3(), hp: 75, speedFactor: 1, revealed: false };
  const behind = { ...forward, position: new Vector3(0, 0, 12), knockback: new Vector3() };
  f.equipment.punch([forward, behind], {x: 0, y: -1});
  assert.deepEqual(f.scene.shakes, [[0.15, 0.12]]);
  assert.ok(forward.hp <= 0);
  assert.ok(forward.knockback.length() > 10);
  assert.equal(behind.hp, 75);
  f.scene.player.position.z = -10;
  f.system.primaryAction();
  assert.equal(f.system.wallHits, 0);
  for (let i = 0; i < 12; i++) f.system.chargeWall(new Vector3());
  for (const z of [-10, -12, -14.7]) {
    for (let i = 0; i < 15; i++) f.system.update(0.05);
    f.scene.player.position.z = z;
    f.system.primaryAction();
  }
  assert.equal(f.system.wallHits, 3);
  assert.equal(f.system.isComplete, true);
  assert.deepEqual(f.events.hitStops, [0.1, 0.1, 0.1]);
  assert.deepEqual(f.scene.shakes.filter(([amount]) => amount === 0.45), [[0.45, 0.3], [0.45, 0.3], [0.45, 0.3]]);
  f.dispose();
});

test('full wall energy clears patrols and points at each reachable next wall until the journey leaves the chapter', () => {
  const f = fixture(Chapter3System), messages = [];
  f.system.callbacks.onMessage = message => messages.push(message);
  f.system.reset();
  f.system.field.spawn('guard', 3, 7, 0);
  for (let i = 0; i < 11; i++) f.system.chargeWall(new Vector3());
  const guide = f.scene.world.getObjectByName('wall-guide');
  assert.ok(guide);
  assert.equal(guide.visible, false);
  f.system.chargeWall(new Vector3());
  assert.equal(guide.visible, true);
  assert.equal(f.system.field.getLivingTargets().length, 0);
  const target = guide.getObjectByName('wall-guide-target');
  assert.ok(Math.abs(target.position.z + 9.6) < 1e-8);
  assert.ok(target.position.z >= f.scene.player.movementBounds.minZ);
  assert.match(messages.at(-1), /北侧.*左键/);
  const patrol = f.system.patrol;
  for (let i = 0; i < 30; i++) f.system.update(0.05);
  assert.equal(f.system.patrol, patrol);
  const arrow = guide.getObjectByName('wall-guide-arrow');
  assert.ok(arrow.position.z < f.scene.player.position.z);
  for (const [z, goal] of [[-10, -11.75], [-12, -13.9]]) {
    f.scene.player.position.set(0, 0, z);
    f.system.primaryAction();
    assert.ok(Math.abs(target.position.z - goal) < 1e-8);
    assert.ok(target.position.z >= f.scene.player.movementBounds.minZ);
    for (let i = 0; i < 15; i++) f.system.update(0.05);
  }
  f.scene.player.position.set(0, 0, -14.7);
  f.system.primaryAction();
  assert.equal(guide.visible, false);
  f.system.reset();
  assert.equal(guide.visible, false);
  f.dispose();
  assert.equal(guide.parent, null);
});

test('third-act patrols stay below six and fourth-act bug waves use two enemies with a global cap of eight', () => {
  const frontier = fixture(Chapter3System);
  frontier.system.reset();
  for (let i = 0; i < 5; i++) frontier.system.field.spawn('guard', i, 7, i);
  frontier.system.update(1);
  assert.ok(frontier.system.field.getLivingTargets().length <= 6);
  frontier.dispose();
  const battle = fixture(Chapter4System);
  battle.system.elapsed = 5;
  battle.system.updateBugs(0.01, false);
  assert.equal(battle.system.field.getLivingTargets().length, 2);
  battle.system.field.clear();
  for (let i = 0; i < 7; i++) battle.system.field.spawn('bug', i * 0.3, -2, i);
  battle.system.nextBugs = 0;
  battle.system.updateBugs(0.01, false);
  assert.equal(battle.system.field.getLivingTargets().length, 8);
  battle.dispose();
});

test('wall marker text does not require mip levels that its canvas texture never generates', () => {
  const f = fixture(Chapter3System);
  for (let i = 0; i < 12; i++) f.system.chargeWall(new Vector3());
  const target = f.scene.world.getObjectByName('wall-guide-target');
  const texture = target.children.find(mesh => mesh.material.map).material.map;
  assert.ok(texture.generateMipmaps || texture.mipmaps.length > 0 || [LinearFilter, NearestFilter].includes(texture.minFilter));
  f.dispose();
});

test('tree defense and all three wall layers remain completable with a relaxed 1.1-second attack interval', () => {
  for (const System of [Chapter2System, Chapter3System]) {
    const f = fixture(System);
    f.equipment.unlock(0);
    if (System === Chapter3System) f.equipment.unlock(1);
    f.system.reset();
    f.scene.legalSpawn = (x, z, target, margin = 0.6) => {
      const bounds = f.scene.player.movementBounds;
      return target.set(Math.max(bounds.minX + margin, Math.min(bounds.maxX - margin, x)), 0, Math.max(bounds.minZ + margin, Math.min(bounds.maxZ - margin, z)));
    };
    const axis = { x: 0, y: 0 };
    f.input.getMoveVector = () => axis;
    let nextAttack = 0;
    for (let step = 0; step < 2400 && f.events.complete === 0; step++) {
      const player = f.scene.player.position;
      const wallTarget = f.scene.world.getObjectByName('wall-guide-target');
      const target = System === Chapter3System && f.system.fragmentCount === 12
        ? wallTarget.position : f.system.field.nearest(player);
      if (target) {
        const dx = target.x - player.x, dz = target.z - player.z, distance = Math.hypot(dx, dz);
        axis.x = distance > 0.6 ? dx / distance : 0;
        axis.y = distance > 0.6 ? dz / distance : 0;
      } else axis.x = axis.y = 0;
      f.system.update(0.05);
      f.scene.player.update(0.05, step * 0.05);
      if (step * 0.05 >= nextAttack && target && player.distanceTo(target) < 8.5) {
        f.system.primaryAction();
        nextAttack = step * 0.05 + 1.1;
      }
    }
    assert.equal(f.events.complete, 1, `${System.name} stalled with the relaxed input cadence`);
    assert.equal(f.system.fragmentCount, System === Chapter2System ? 15 : 12);
    if (System === Chapter3System) assert.equal(f.system.wallHits, 3);
    f.dispose();
  }
});

test('PC mouse left and right activate A and B in either movement mode, and pointer cancellation releases both', async () => {
  const { InputManager } = await server.ssrLoadModule('/src/core/InputManager.ts');
  const previousWindow = globalThis.window;
  const host = new EventTarget(), canvas = new EventTarget();
  canvas.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0 });
  globalThis.window = host;
  const input = new InputManager(canvas, new PerspectiveCamera(), () => new Vector3());
  let buttons = 0;
  const press = (type, button, pointerType = 'mouse') => {
    const mask = button === 0 ? 1 : button === 2 ? 2 : 0;
    if (type === 'pointerdown') buttons |= mask;
    else if (type === 'pointerup') buttons &= ~mask;
    else if (type === 'pointercancel') buttons = 0;
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { button, buttons, pointerType, clientX: 0, clientY: 0 });
    (type === 'pointerdown' ? canvas : host).dispatchEvent(event);
    return event;
  };
  let primary = 0, secondary = 0;
  input.onPrimaryAction = () => primary++;
  input.onSecondaryAction = () => secondary++;
  try {
    for (const mode of ['direction', 'mouse']) {
      input.setControlMode(mode);
      input.setActive(true);
      assert.equal(press('pointerdown', 0).defaultPrevented, true);
      assert.equal(input.isActionPrimaryPressed(), true);
      press('pointerup', 0);
      assert.equal(press('pointerdown', 2).defaultPrevented, true);
      assert.equal(input.isActionSecondaryPressed(), true);
      press('pointerup', 2);
    }
    assert.deepEqual([primary, secondary], [2, 2]);
    press('pointerdown', 0);
    press('pointerdown', 2);
    press('pointercancel', -1);
    assert.equal(input.isActionPrimaryPressed(), false);
    assert.equal(input.isActionSecondaryPressed(), false);
    press('pointerdown', 0);
    assert.equal(primary, 4);
    input.setActive(false);
    press('pointerdown', 2);
    assert.equal(secondary, 3);
    press('pointerdown', 0, 'touch');
    assert.equal(primary, 4);
  } finally {
    input.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('mouse button chords fire B while A is held and release both without blocking the next click', async () => {
  const { InputManager } = await server.ssrLoadModule('/src/core/InputManager.ts');
  const previousWindow = globalThis.window, host = new EventTarget(), canvas = new EventTarget();
  canvas.getBoundingClientRect = () => ({ width: 0, height: 0, left: 0, top: 0 });
  globalThis.window = host;
  const input = new InputManager(canvas, new PerspectiveCamera(), () => new Vector3());
  const emit = (type, button, buttons) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { button, buttons, pointerType: 'mouse', clientX: 0, clientY: 0 });
    (type === 'pointerup' ? host : canvas).dispatchEvent(event);
  };
  let primary = 0, secondary = 0;
  input.onPrimaryAction = () => primary++;
  input.onSecondaryAction = () => secondary++;
  input.setActive(true);
  try {
    emit('pointerdown', 0, 1);
    emit('pointermove', 2, 3);
    assert.deepEqual([primary, secondary], [1, 1]);
    emit('pointermove', -1, 3);
    assert.deepEqual([primary, secondary], [1, 1]);
    emit('pointermove', 0, 2);
    assert.equal(input.isActionPrimaryPressed(), false);
    assert.equal(input.isActionSecondaryPressed(), true);
    emit('pointerup', 2, 0);
    assert.equal(input.isActionPrimaryPressed(), false);
    assert.equal(input.isActionSecondaryPressed(), false);
    emit('pointerdown', 0, 1);
    emit('pointerup', 0, 0);
    assert.equal(primary, 2);
    emit('pointerdown', 1, 4);
    emit('pointermove', 0, 5);
    emit('pointermove', 2, 7);
    assert.deepEqual([primary, secondary], [3, 2]);
    emit('pointerup', 1, 0);
    assert.equal(input.isActionPrimaryPressed(), false);
    assert.equal(input.isActionSecondaryPressed(), false);
  } finally {
    input.dispose();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('root armor damages enemies on its trail and grants a two-second damage reduction', () => {
  const f = fixture(Chapter4System);
  f.equipment.unlock(2);
  f.scene.player.position.set(0, 0, 0);
  f.equipment.startRootDash();
  f.scene.player.powerDash({x: 1, y: 0}, 0.2, 17);
  for (let i = 0; i < 5; i++) {
    f.scene.player.move({x: 1, y: 0}, 0.05);
    f.equipment.update(0.05, []);
  }
  const enemy = { position: new Vector3(), knockback: new Vector3(), hp: 50, speedFactor: 1, revealed: false };
  f.equipment.update(0.1, [enemy]);
  assert.equal(enemy.hp, 47.6);
  assert.equal(f.equipment.reduceDamage(10), 5);
  f.equipment.update(2.05, []);
  assert.equal(f.equipment.reduceDamage(10), 10);
  f.dispose();
});

test('each overdose removes half HP, re-shields two downed allies, and triggers a heavy hit-stop', () => {
  const f = fixture(Chapter4System);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  f.system.breakShield();
  f.system.poisonBoss();
  assert.equal(f.system.bossHp, 75);
  assert.equal(f.system.bossShieldValue, 100);
  assert.equal(f.system.allies.filter(a => !a.rescued).length, 2);
  assert.equal(f.system.isComplete, false);
  assert.equal(f.system.bossSprite.material.map, f.system.bossFrames.flash);
  assert.deepEqual(f.events.hitStops, [0.1]);
  assert.deepEqual(f.scene.shakes.filter(([amount]) => amount === 0.45), [[0.45, 0.3]]);
  f.system.update(0.05);
  assert.equal(f.system.bossSprite.material.map, f.system.bossFrames.flash);
  f.system.update(0.04);
  assert.equal(f.system.bossSprite.material.map, f.system.bossFrames.idle);
  for (const ally of f.system.allies.filter(a => !a.rescued)) f.system.rescueAlly(ally);
  f.system.breakShield();
  f.system.poisonBoss();
  assert.equal(f.system.bossHp, 0);
  assert.equal(f.system.isComplete, true);
  assert.deepEqual(f.events.hitStops, [0.1, 0.1]);
  assert.deepEqual(f.scene.shakes.filter(([amount]) => amount === 0.45), [[0.45, 0.3], [0.45, 0.3]]);
  assert.equal(f.growth.value.legacy.alliesSaved, 4);
  f.dispose();
});

test('medic guidance tracks the nearest downed ally and the injectable boss area', () => {
  const f = fixture(Chapter4System);
  f.system.update(0.016);
  assert.ok(f.system.rescueGuide);
  assert.equal(f.system.rescueGuide.visible, true);
  const firstDash = f.system.rescueGuide.children[0];
  assert.ok(firstDash.position.x < f.scene.player.position.x);
  assert.ok(firstDash.position.z < f.scene.player.position.z);
  assert.equal(f.system.injectionZone.visible, false);
  for (const ally of f.system.allies) f.system.rescueAlly(ally);
  f.system.update(0.016);
  assert.equal(f.system.rescueGuide.visible, false);
  f.system.player.position.set(0, 0, 1);
  f.system.smokeRoot.position.copy(f.system.player.position);
  f.system.smokeRemaining = 1;
  f.system.bossShieldValue = 0;
  f.system.update(0.016);
  assert.equal(f.system.injectionZone.visible, true);
  assert.equal(f.system.injectionBorder.material.color.getHex(), 0x9effda);
  f.system.player.position.set(0, 0, 6);
  f.system.smokeRoot.position.copy(f.system.player.position);
  f.system.update(0.016);
  assert.equal(f.system.injectionZone.visible, true);
  assert.equal(f.system.canPoison(), false);
  assert.ok(f.system.injectionFill.material.opacity > 0.055);
  f.system.smokeRemaining = 0;
  f.system.update(0.016);
  assert.equal(f.system.injectionZone.visible, true);
  assert.equal(f.system.injectionFill.material.opacity, 0.055);
  f.system.bossShieldValue = 100;
  f.system.update(0.016);
  assert.equal(f.system.injectionZone.visible, false);
  f.dispose();
});

test('consecutive fragment pickups raise their pitch by three percent and restart after a lull', () => {
  const sound = new SoundManager();
  const frequencies = [];
  const context = {
    state: 'running', currentTime: 0,
    close() { return Promise.resolve(); },
    createOscillator() {
      return { frequency: { setValueAtTime(value) { frequencies.push(value); }, exponentialRampToValueAtTime() {} },
        connect() {}, start() {}, stop() {}, disconnect() {} };
    },
    createGain() {
      return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    },
  };
  sound.context = context;
  sound.masterGain = { disconnect() {} };
  sound.playFragment(0);
  context.currentTime = 0.5;
  sound.playFragment(5);
  assert.ok(Math.abs(frequencies[2] / frequencies[0] - 1.03) < 0.000001);
  context.currentTime = 2.1;
  sound.playFragment(0);
  assert.equal(frequencies[4], frequencies[0]);
  sound.dispose();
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

test('the memory finale keeps the result closed until 5.5 seconds and completes once', () => {
  const f = fixture(Chapter4System);
  let completions = 0;
  const finale = new FinaleSystem(f.scene, () => completions++, () => {}, new SoundManager(), f.system.getAllyPositions());
  finale.update(5.25);
  assert.equal(completions, 0);
  finale.update(0.25);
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
  environment.setTheme('wilderness');
  assert.equal(geometries, 1); assert.equal(textures, 1);
  assert.equal(oldGround.parent, null);
  assert.ok(group.children.some(child => child.name === 'ground-wilderness'));
  environment.dispose(); assert.equal(group.children.length, 0);
});
