// Ship stub (#67, ship slice 1): the contract slice registers `ship` with a module that
// returns neutral values. It stays unavailable; slice 2 (#68) replaces the stub dynamics.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY, spawnVehicle } from '../js/vehicles/registry.js';
import { SHIP } from '../js/vehicles/ship/index.js';
import { HARBOR_SPAWN, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

test('registry: ship carries the stub module and stays unavailable', () => {
  const entry = REGISTRY.find((e) => e.id === 'ship');
  assert.equal(entry?.available, false);
  assert.equal(entry?.module, SHIP);
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN), null, 'still cannot spawn from the start screen');
});

test('ship stub: id, model and controls', () => {
  assert.equal(SHIP.id, 'ship');
  assert.equal(SHIP.modelId, 'ship');
  assert.ok(SHIP.controls.includes('throttle'));
});

test('ship stub: spawns at the harbor, afloat and stopped', () => {
  const s = SHIP.spawn(HARBOR_SPAWN);
  assert.deepEqual(s.pos, HARBOR_SPAWN.pos);
  assert.equal(s.heading, HARBOR_SPAWN.heading);
  assert.equal(s.speed, 0);
  assert.equal(s.pitch, 0);
  assert.equal(s.bank, 0);
  assert.equal(s.onGround, true, 'on the water, not airborne');
  assert.equal(s.tick, 0);
});

const INPUTS = [
  { name: 'neutral', input: NEUTRAL_INPUT },
  { name: 'full throttle and a hard turn', input: { ...NEUTRAL_INPUT, throttle: 1, bank: 1, pitch: 1 } },
];
for (const c of INPUTS) {
  test(`ship stub: step with ${c.name} input stays put, counts ticks and raises no events`, () => {
    let s = SHIP.spawn(HARBOR_SPAWN);
    for (let i = 1; i <= 120; i++) {
      const out = SHIP.step(s, c.input, { world: WORLD, dt: DT });
      assert.deepEqual(out.events, []);
      assert.equal(out.state.tick, i);
      s = out.state;
    }
    assert.deepEqual(s.pos, HARBOR_SPAWN.pos);
    assert.equal(s.heading, HARBOR_SPAWN.heading);
    assert.equal(s.speed, 0);
  });
}

test('ship stub: reset after a bump is calm, where it was, at every checkpoint', () => {
  const moving = { ...SHIP.spawn(HARBOR_SPAWN), speed: 5, bank: 0.2, tick: 40 };
  for (const cp of /** @type {const} */ (['runway-start', 'approach-start', 'none'])) {
    const s = SHIP.resetAfterBump(moving, cp, WORLD);
    assert.deepEqual(s.pos, moving.pos, cp);
    assert.equal(s.heading, moving.heading, cp);
    assert.equal(s.speed, 0, cp);
    assert.equal(s.bank, 0, cp);
    assert.equal(s.tick, moving.tick, cp);
  }
});

test('ship stub: gauges read zero speed and altitude, green', () => {
  const g = SHIP.gauges(SHIP.spawn(HARBOR_SPAWN), 'takeoff');
  assert.deepEqual(g.map((r) => [r.kind, r.value, r.zone]), [['speed', 0, 'green'], ['altitude', 0, 'green']]);
  for (const r of g) assert.ok(r.max > 0, `${r.kind} has a positive max`);
});

test('ship stub: the mission script never advances on its own', () => {
  const s = SHIP.spawn(HARBOR_SPAWN);
  assert.ok(SHIP.guidance.mission.length > 0);
  for (const step of SHIP.guidance.mission) assert.equal(step.done(s, null), false, step.id);
});
