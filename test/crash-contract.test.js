// The building-crash contract (docs/architecture/building-crash.md, slice C0): what every later
// slice builds on. Nothing here says which buildings are solid (C1), what hits (C2), where a
// restart goes (C3) or when a flight crashes (C4); it pins the seams those slices fill.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFlightEvents } from '../js/app/flight-events.js';
import { stepFlight } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { bodyOf, firstHit } from '../js/core/collide.js';
import { copilotAfterCrash, createCopilot } from '../js/core/copilot.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createMission } from '../js/core/mission.js';
import { EN, ZH_TW } from '../js/i18n/strings.js';
import { CHARS, isHan } from '../js/i18n/zhuyin.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { REGISTRY } from '../js/vehicles/registry.js';
import { buildingsFor } from '../js/world/buildings.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';

/** @typedef {import('../types/contracts.js').Building} Building */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').VehicleModule} VehicleModule */

const VEHICLES = /** @type {const} */ (['airplane', 'ship', 'rocket']);

/** Every model of every registry vehicle that has a module. */
const MODELS = REGISTRY.flatMap((e) => (e.models ?? []).map((m) => ({ id: e.id, modelId: m.spec.id, mod: m.module })));

/** @type {Building} a box 20 × 100 × 20 m on the ground */
const TOWER = {
  id: 'taipei101', name: 'taipei101', crashKey: 'crash_taipei101',
  pos: { x: 0, y: 0, z: 0 }, bound: { r: 15, top: 100 },
  solids: [{ kind: 'box', c: { x: 0, y: 50, z: 0 }, half: { x: 10, y: 50, z: 10 } }],
};

test('world: WORLD.buildings is buildingsFor, and each vehicle gets the same frozen list on every call', () => {
  assert.equal(WORLD.buildings, buildingsFor);
  for (const id of VEHICLES) {
    const list = buildingsFor(id);
    assert.ok(Array.isArray(list) && Object.isFrozen(list), `${id}: a frozen list`);
    assert.equal(buildingsFor(id), list, `${id}: the same list`);
  }
});

test('world: the rocket, which has no module, has no solid building', () => {
  assert.deepEqual(buildingsFor('rocket'), []);
});

test("collide: every model's body is a finite box at the vehicle, and an empty list is never hit", () => {
  for (const { id, modelId, mod } of MODELS) {
    const s = mod.spawn(id === 'ship' ? WORLD.harborSpawn : HOME_RUNWAY_START);
    assert.ok(mod.cameraOffsets, modelId);
    const { min, max } = mod.cameraOffsets.bounds;
    const body = bodyOf({ min, max }, s);
    assert.deepEqual(body.half, { x: (max.x - min.x) / 2, y: (max.y - min.y) / 2, z: (max.z - min.z) / 2 }, modelId);
    assert.equal(body.axes.length, 3);
    for (const v of [body.c, ...body.axes]) {
      assert.ok([v.x, v.y, v.z].every(Number.isFinite), `${modelId}: finite`);
    }
    for (const a of body.axes) assert.ok(Math.abs(Math.hypot(a.x, a.y, a.z) - 1) < 1e-9, `${modelId}: unit axes`);
    assert.equal(firstHit([], body), null, modelId);
  }
});

test('restart: every airplane and ship model has restartAfterCrash, giving a finite state that keeps the tick', () => {
  assert.ok(MODELS.some((m) => m.id === 'airplane') && MODELS.some((m) => m.id === 'ship'));
  for (const { id, modelId, mod } of MODELS) {
    assert.ok(mod.restartAfterCrash, `${modelId}: has restartAfterCrash`);
    const s = { ...mod.spawn(id === 'ship' ? WORLD.harborSpawn : HOME_RUNWAY_START), tick: 1234 };
    const solid = TOWER.solids[0];
    assert.ok(solid);
    const building = { ...TOWER, pos: { x: s.pos.x + 20, y: 0, z: s.pos.z } };
    const hit = { building, solid, at: building.pos };
    for (const mission of [undefined, null, createMission('sydney')]) {
      const r = mod.restartAfterCrash(s, hit, WORLD, mission);
      assert.deepEqual(Object.keys(r).sort(), Object.keys(s).sort(), `${modelId}: the vehicle's own state`);
      for (const n of [r.pos.x, r.pos.y, r.pos.z, r.heading, r.pitch, r.bank, r.speed]) assert.ok(Number.isFinite(n), modelId);
      assert.equal(r.tick, 1234, `${modelId}: ticks keep counting`);
    }
  }
});

test('co-pilot: after a crash it stays on its step, with the wait and the hints started again, and says the prompt', () => {
  const script = AIRPLANE.guidance;
  const before = { ...createCopilot('mission', 0), stepIndex: 2, hintLevel: /** @type {const} */ (2), wrongKey: /** @type {const} */ ('cp_waitForGreen') };
  const out = copilotAfterCrash(before, script, 900);
  assert.deepEqual(out.copilot, { mode: 'mission', stepIndex: 2, enteredTick: 900, hintLevel: 0, wrongKey: null });
  assert.deepEqual(out.lines, [{ key: script.mission[2]?.promptKey, kind: 'prompt' }]);
});

test('co-pilot: after a crash with the script finished there is no prompt to repeat', () => {
  const end = AIRPLANE.guidance.mission.length;
  const out = copilotAfterCrash({ ...createCopilot('mission', 0), stepIndex: end }, AIRPLANE.guidance, 900);
  assert.equal(out.copilot.stepIndex, end);
  assert.deepEqual(out.lines, []);
});

test('flight: a step that hits no building has crash null, with or without a bump', () => {
  const s = AIRPLANE.spawn(HOME_RUNWAY_START);
  const ctx = { world: WORLD, dt: DT };
  /** @type {VehicleModule} */
  const bumping = { ...AIRPLANE, step: () => ({ state: s, events: [{ type: 'bump', reason: 'terrain' }] }) };
  const calm = stepFlight(AIRPLANE, s, createCopilot('free', 0), NEUTRAL_INPUT, ctx, null);
  const bump = stepFlight(bumping, s, createCopilot('free', 0), NEUTRAL_INPUT, ctx, null);
  assert.deepEqual([calm.bumped, calm.crash], [false, null]);
  assert.deepEqual([bump.bumped, bump.crash], [true, null]);
});

test('flight events: a listener gets every event of its type once, in order, and nothing else', () => {
  const bus = createFlightEvents();
  /** @type {SimEvent[]} */
  const crashes = [];
  /** @type {string[]} */
  const order = [];
  bus.on('crash', (e) => { crashes.push(e); order.push('first'); });
  bus.on('crash', () => order.push('second'));
  bus.on('bump', (e) => order.push(e.reason));
  /** @type {SimEvent} */
  const a = { type: 'crash', what: 'lighthouse', at: { x: 1, y: 2, z: 3 } };
  /** @type {SimEvent} */
  const b = { type: 'crash', what: 'fuji', at: { x: 4, y: 5, z: 6 } };
  bus.emit([a, { type: 'liftoff' }, { type: 'bump', reason: 'shore' }, b]);
  bus.emit([]);
  assert.deepEqual(crashes, [a, b]);
  assert.deepEqual(order, ['first', 'second', 'shore', 'first', 'second']);
});

test('flight events: an event nobody listens to is fine', () => {
  createFlightEvents().emit([{ type: 'liftoff' }, { type: 'touchdown', soft: true }]);
});

/** The "oops" lines, one per building name. */
const OOPS = /** @type {const} */ ([
  ['crash_taipei101', 'Oops! We hit Taipei 101!', '哎呀！撞到台北101了！'],
  ['crash_eiffel', 'Oops! We hit the Eiffel Tower!', '哎呀！撞到艾菲爾鐵塔了！'],
  ['crash_pyramids', 'Oops! We hit the pyramids!', '哎呀！撞到金字塔了！'],
  ['crash_liberty', 'Oops! We hit the Statue of Liberty!', '哎呀！撞到自由女神像了！'],
  ['crash_fuji', 'Oops! We hit Mt. Fuji!', '哎呀！撞到富士山了！'],
  ['crash_greatwall', 'Oops! We hit the Great Wall!', '哎呀！撞到萬里長城了！'],
  ['crash_sydney', 'Oops! We hit the Sydney Opera House!', '哎呀！撞到雪梨歌劇院了！'],
  ['crash_bigben', 'Oops! We hit Big Ben!', '哎呀！撞到大笨鐘了！'],
  ['crash_terminal', 'Oops! We hit the harbor building!', '哎呀！撞到碼頭大樓了！'],
  ['crash_lighthouse', 'Oops! We hit the lighthouse!', '哎呀！撞到燈塔了！'],
]);

test('strings: one "oops" line per building, at most 7 English words and 10 Han characters, every one with zhuyin', () => {
  assert.deepEqual(Object.keys(EN).filter((k) => k.startsWith('crash_')).sort(), OOPS.map(([k]) => k).sort());
  for (const [key, en, zh] of OOPS) {
    assert.equal(EN[key], en);
    assert.equal(ZH_TW[key], zh);
    assert.ok(en.split(' ').length <= 7, `${key}: ${en}`);
    const han = [...zh].filter(isHan);
    assert.ok(han.length <= 10, `${key}: ${han.length} characters`);
    for (const ch of han) assert.ok(CHARS[ch], `${key}: ${ch} has zhuyin`);
  }
  assert.deepEqual([CHARS['哎'], CHARS['呀'], CHARS['撞'], CHARS['燈']], ['ㄞ', 'ㄧㄚ', 'ㄓㄨㄤˋ', 'ㄉㄥ']);
});
