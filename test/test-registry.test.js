// The ?test=1 registry override (#71): the ship can be switched on for a test only, never in
// normal play. Since #72 the real registry offers the ship, so the override's safety is
// proven on a registry fixture with the ship switched off (the real one before #72).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY, spawnVehicle } from '../js/vehicles/registry.js';
import { testRegistry } from '../js/app/test-hook.js';

const avail = (/** @type {readonly import('../types/contracts.js').RegistryEntry[]} */ r, /** @type {string} */ id) =>
  r.find((e) => e.id === id)?.available;

/** The registry with the ship switched off, as it was before #72. */
const SHIP_OFF = REGISTRY.map((e) => (e.id === 'ship' ? { ...e, available: false } : e));

test('testRegistry: ?test=1&ship=1 makes only the ship available', () => {
  const r = testRegistry(new URLSearchParams('test=1&ship=1'), SHIP_OFF);
  assert.equal(avail(r, 'ship'), true);
  assert.equal(avail(r, 'airplane'), true);
  assert.equal(avail(r, 'rocket'), false);
});

test('testRegistry: without ?test=1 the ship flag does nothing', () => {
  for (const q of ['ship=1', 'test=0&ship=1', 'test=1', '']) {
    assert.equal(testRegistry(new URLSearchParams(q), SHIP_OFF), SHIP_OFF, q);
    assert.equal(avail(testRegistry(new URLSearchParams(q), SHIP_OFF), 'ship'), false, q);
    assert.equal(testRegistry(new URLSearchParams(q), REGISTRY), REGISTRY, `${q}: the real registry untouched`);
  }
  assert.equal(avail(testRegistry(new URLSearchParams('test=1&ship=1'), REGISTRY), 'rocket'), false, 'never the rocket');
});

test('spawnVehicle: takes the registry to spawn from, defaulting to the real one', () => {
  const at = { pos: { x: 0, y: 0, z: 0 }, heading: 0, airborne: false, speed: 0 };
  assert.equal(spawnVehicle('ship', at)?.module.id, 'ship', 'the real registry offers the ship (#72)');
  assert.equal(spawnVehicle('ship', at, SHIP_OFF), null, 'a registry without it does not spawn it');
  const r = testRegistry(new URLSearchParams('test=1&ship=1'), SHIP_OFF);
  assert.equal(spawnVehicle('ship', at, r)?.module.id, 'ship');
});
