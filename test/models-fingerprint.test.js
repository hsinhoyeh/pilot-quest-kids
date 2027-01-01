// Default unchanged: the pinned fingerprint (docs/architecture/vehicle-models.md, Test strategy
// §2, M0). The golden runs (mission-golden seeds 1 to 3, ship-golden seed 1 at each ship pad)
// flown through the registry's default models must end exactly as recorded: the ship runs as on
// commit 9143a89, before the models refactor, the airplane runs as on the change that made the
// roll-out ease back to the runway direction (#271). The expected values are the literals in
// test/support/golden-fingerprint.js, recorded by tools/record-golden-fingerprint.mjs,
// never recomputed from today's code. Exact doubles, no tolerance.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, missionArrow, pickTarget } from '../js/core/mission.js';
import { REGISTRY, resolveModel } from '../js/vehicles/registry.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { LANDING_TUNING } from '../js/vehicles/airplane/guidance.js';
import { SHIP, SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { ORDER } from '../js/world/landmarks.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { missionPilot } from './support/golden-pilot.js';
import { scriptedChild } from './support/ship-child.js';
import { fingerprintRuns } from './support/golden-fingerprint-runs.js';
import { GOLDEN_FINGERPRINT } from './support/golden-fingerprint.js';

/** @type {import('./support/golden-fingerprint-runs.js').FingerprintDeps} */
const DEPS = {
  stepFlight, stepMission, flightOver, createCopilot, createMission, pickTarget, missionArrow, DT,
  AIRPLANE, SHIP, ORDER, SHIP_ORDER, shipArrowTarget, stopSpeed: LANDING_TUNING.stopSpeed,
  HOME_RUNWAY_START, HARBOR_SPAWN, WORLD, missionPilot, scriptedChild,
};

/** @param {import('../types/contracts.js').VehicleId} id */
function defaultModule(id) {
  const entry = REGISTRY.find((e) => e.id === id);
  assert.ok(entry, id);
  const model = resolveModel(entry);
  assert.ok(model, `${id}: has a default model`);
  return model.module;
}

test('the fixture covers the seven golden runs: airplane seeds 1-3, the ship at all four pads', () => {
  assert.deepEqual(GOLDEN_FINGERPRINT.map((r) => r.run), [
    'airplane seed 1', 'airplane seed 2', 'airplane seed 3',
    'ship sydney seed 1', 'ship liberty seed 1', 'ship bigben seed 1', 'ship taipei101 seed 1',
  ]);
  for (const r of GOLDEN_FINGERPRINT) assert.ok(r.awardTick > 0 && r.final.tick > r.awardTick, `${r.run}: won a stamp, then stopped`);
});

test('the default airplane and ship fly the golden runs exactly as recorded (award tick and final state, bit for bit)', () => {
  const runs = fingerprintRuns(DEPS, defaultModule('airplane'), defaultModule('ship'));
  for (const [k, want] of GOLDEN_FINGERPRINT.entries()) {
    assert.deepStrictEqual(runs[k], want, `${want.run} differs from the recorded run`);
  }
  assert.equal(runs.length, GOLDEN_FINGERPRINT.length);
});
