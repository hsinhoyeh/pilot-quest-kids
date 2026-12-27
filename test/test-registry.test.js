// The ?test=1 registry override (#71): the ship can be switched on for a test only, never in
// normal play. The real registry is untouched.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY, spawnVehicle } from '../js/vehicles/registry.js';
import { testRegistry } from '../js/app/test-hook.js';

const avail = (/** @type {readonly import('../types/contracts.js').RegistryEntry[]} */ r, /** @type {string} */ id) =>
  r.find((e) => e.id === id)?.available;

test('testRegistry: ?test=1&ship=1 makes only the ship available', () => {
  const r = testRegistry(new URLSearchParams('test=1&ship=1'), REGISTRY);
  assert.equal(avail(r, 'ship'), true);
  assert.equal(avail(r, 'airplane'), true);
  assert.equal(avail(r, 'rocket'), false);
});

test('testRegistry: without ?test=1 the ship flag does nothing', () => {
  for (const q of ['ship=1', 'test=0&ship=1', 'test=1', '']) {
    assert.equal(testRegistry(new URLSearchParams(q), REGISTRY), REGISTRY, q);
  }
  assert.equal(avail(REGISTRY, 'ship'), false);
});

test('spawnVehicle: takes the registry to spawn from, defaulting to the real one', () => {
  const at = { pos: { x: 0, y: 0, z: 0 }, heading: 0, airborne: false, speed: 0 };
  assert.equal(spawnVehicle('ship', at), null);
  const r = testRegistry(new URLSearchParams('test=1&ship=1'), REGISTRY);
  assert.equal(spawnVehicle('ship', at, r)?.module.id, 'ship');
});
