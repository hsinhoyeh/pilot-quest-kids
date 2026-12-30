// Default unchanged, widened (#187): the seeded random-input runs and the boundary probes of
// test/support/fuzz-fingerprint-runs.js, flown through the registry's default models, must
// reproduce exactly what commit 9143a89 produced, before the models refactor. The expected values
// are the literals in test/support/fuzz-fingerprint.js, recorded on that commit by
// tools/record-fuzz-fingerprint.mjs, never recomputed from today's code. Exact doubles and
// digests, no tolerance. The golden runs' fingerprint is test/models-fingerprint.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { stepFlight, stepMission } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { VIEWS, cameraPose } from '../js/core/camera.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, pickTarget } from '../js/core/mission.js';
import { REGISTRY, resolveModel } from '../js/vehicles/registry.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { SHIP, SHIP_ORDER } from '../js/vehicles/ship/index.js';
import { ORDER } from '../js/world/landmarks.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { SCENARIOS, boundaryProbes, fuzzRun } from './support/fuzz-fingerprint-runs.js';
import { FUZZ_FINGERPRINT } from './support/fuzz-fingerprint.js';

/** @type {import('./support/fuzz-fingerprint-runs.js').FuzzDeps} */
const DEPS = {
  stepFlight, stepMission, createCopilot, createMission, pickTarget, cameraPose, VIEWS, DT,
  AIRPLANE, SHIP, ORDER, SHIP_ORDER, HOME_RUNWAY_START, HARBOR_SPAWN, WORLD,
};

/** @param {import('../types/contracts.js').VehicleId} id */
function defaultModule(id) {
  const entry = REGISTRY.find((e) => e.id === id);
  assert.ok(entry, id);
  const model = resolveModel(entry);
  assert.ok(model, `${id}: has a default model`);
  return model.module;
}

test('the fixture holds one recorded run per scenario, in order, and every probe', () => {
  assert.deepEqual(FUZZ_FINGERPRINT.runs.map((r) => r.run), SCENARIOS.map((s) => s.run));
  assert.deepEqual(Object.keys(FUZZ_FINGERPRINT.probes), Object.keys(boundaryProbes(DEPS, AIRPLANE, SHIP)));
});

test('the recorded runs include bumps: a hard landing in the takeoff, hills and landing runs, a shore bump in the ship edge run', () => {
  /** @param {string} run */
  const events = (run) => FUZZ_FINGERPRINT.runs.find((r) => r.run === run)?.events ?? {};
  for (const run of ['airplane takeoff', 'airplane hills', 'airplane landing']) {
    assert.ok((events(run)['bump:hard-landing'] ?? 0) > 0, `${run}: a hard landing`);
  }
  assert.ok((events('ship edge')['bump:shore'] ?? 0) > 0, 'ship edge: a shore bump');
});

for (const [k, sc] of SCENARIOS.entries()) {
  test(`the default ${sc.vehicle} flies "${sc.run}" exactly as on 9143a89 (every step's record, bit for bit)`, () => {
    assert.deepStrictEqual(fuzzRun(DEPS, defaultModule(sc.vehicle), sc), FUZZ_FINGERPRINT.runs[k]);
  });
}

test('the default airplane and ship flip every probed threshold exactly where 9143a89 did', () => {
  const probes = boundaryProbes(DEPS, defaultModule('airplane'), defaultModule('ship'));
  for (const [name, want] of Object.entries(FUZZ_FINGERPRINT.probes)) {
    assert.deepStrictEqual(probes[name], want, `${name} differs from 9143a89`);
  }
});
