// Full-mission golden test (design doc, Test strategy §9, slice 12): in Node, the seeded
// golden pilot flies a whole mission from the runway start: takeoff, fly-by, soft landing,
// stamp. The loop below is the composition root's step order (main loop steps 3 to 5):
// stepFlight, then stepMission, then on an award saveStamp, so this proves "finishable"
// with the same wiring before any browser runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { stepFlight, stepMission } from '../js/app/flight.js';
import { saveStamp } from '../js/app/stamp.js';
import { createStorage, loadSave } from '../js/app/storage.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, pickTarget } from '../js/core/mission.js';
import { SAVE_KEY } from '../js/core/save.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { LANDING_TUNING } from '../js/vehicles/airplane/guidance.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { ORDER } from '../js/world/landmarks.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { missionPilot } from './support/golden-pilot.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const MAX_S = 600; // "within 10 simulated minutes"

/** A Storage-shaped Map, standing in for the page's localStorage. */
function memoryBacking() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return { getItem: (/** @type {string} */ k) => m.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { m.set(k, v); }, map: m };
}

/**
 * Flies one mission from the runway start until the plane has stopped after a stamp.
 * @param {number} seed
 * @param {ReturnType<typeof memoryBacking>} backing
 */
function flyMission(seed, backing) {
  const port = createStorage(backing);
  const pilot = missionPilot(seed);
  const spawned = AIRPLANE.spawn(HOME_RUNWAY_START);
  /** @type {BaseVehicleState} */
  let state = spawned;
  let mission = /** @type {import('../types/contracts.js').MissionState | null} */ (createMission(pickTarget(loadSave(port).save.stamps, ORDER)));
  let copilot = createCopilot('mission', state.tick);
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const phases = [];
  let flybyAt = -1;
  let awardAt = -1;
  let flybys = 0;
  /** @type {string[]} */
  const awards = [];
  let minAirSpeed = Infinity;
  let i = 0;
  const stepId = () => AIRPLANE.guidance.mission[copilot.stepIndex]?.id ?? 'end';
  for (; i < MAX_S / DT; i++) {
    const input = pilot(/** @type {PlaneState} */ (state), stepId(), mission);
    const flight = stepFlight(AIRPLANE, state, copilot, input, CTX, mission);
    state = flight.state;
    copilot = flight.copilot;
    events.push(...flight.events);
    const m = stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.flyby !== null) { flybys++; flybyAt = i; }
    if (m.award !== null) { awards.push(m.award); awardAt = i; saveStamp(port, m.award); }
    const phase = AIRPLANE.guidance.mission[copilot.stepIndex]?.phase ?? 'done';
    if (phases[phases.length - 1] !== phase) phases.push(phase);
    if (!state.onGround) minAirSpeed = Math.min(minAirSpeed, state.speed);
    if (awardAt >= 0 && state.onGround && state.speed <= LANDING_TUNING.stopSpeed) break;
  }
  return { state, mission, events, phases, flybyAt, awardAt, flybys, awards, minAirSpeed, seconds: i * DT, port };
}

for (const seed of [1, 2, 3]) {
  test(`golden pilot completes takeoff → fly-by → soft landing → stamp award within 10 simulated minutes: seed ${seed}`, () => {
    const backing = memoryBacking();
    const run = flyMission(seed, backing);
    const first = ORDER[0];
    assert.equal(run.events[0]?.type, 'liftoff', 'took off from the runway start');
    assert.equal(run.flybys, 1, 'one fly-by');
    assert.deepEqual(run.events.filter((e) => e.type !== 'liftoff'), [{ type: 'touchdown', soft: true }], 'one soft touchdown, no bump');
    assert.ok(run.flybyAt >= 0 && run.awardAt > run.flybyAt, 'the stamp comes after the fly-by');
    assert.deepEqual(run.awards, [first], 'the mission target is stamped once');
    assert.equal(run.mission?.awarded, first);
    assert.ok(run.seconds < MAX_S, `stopped after the stamp in ${run.seconds.toFixed(0)} s`);
    assert.equal(run.state.onGround, true);
    assert.ok(WORLD.runwayAt(run.state.pos.x, run.state.pos.z), 'stopped on the runway');
    assert.ok(run.minAirSpeed >= TUNING.vMinAir + 5, `lowest airborne speed ${run.minAirSpeed.toFixed(1)} m/s`);
    assert.equal(run.phases[0], 'takeoff', 'the co-pilot started on the takeoff steps');
    // The stamp reached storage (writeSave through the port), not just memory.
    const stored = backing.map.get(SAVE_KEY);
    assert.ok(stored, 'the save was written');
    assert.deepEqual(JSON.parse(stored).stamps, [first]);
    assert.deepEqual(loadSave(createStorage(backing)).save.stamps, [first], 'a fresh load (a reload) still has it');
  });
}

// #193: seed 11 to the fourth target (liberty) touched down and then rolled off the runway's side.
for (let k = 0; k < 4; k++) {
  test(`golden pilot flies to ${ORDER[k]} and rolls out with no bump, seeds 1 to 12 (#193)`, () => {
    const bumped = [];
    for (let seed = 1; seed <= 12; seed++) {
      const backing = memoryBacking();
      for (const landmark of ORDER.slice(0, k)) saveStamp(createStorage(backing), landmark);
      const run = flyMission(seed, backing);
      assert.deepEqual(run.awards, [ORDER[k]], `seed ${seed}: the target stamped`);
      if (run.events.some((e) => e.type === 'bump')) bumped.push(seed);
    }
    assert.deepEqual(bumped, [], 'seeds that bumped');
  });
}

test('full mission: the same seed flies the same mission, bit for bit; seeds differ', () => {
  const a = flyMission(2, memoryBacking());
  const b = flyMission(2, memoryBacking());
  assert.deepEqual(b.state, a.state);
  assert.equal(b.seconds, a.seconds);
  assert.notEqual(flyMission(1, memoryBacking()).seconds, a.seconds, 'seed 1 and seed 2 fly different missions');
});

test('stamp wiring: a second mission stamps the next landmark and keeps the first stamp', () => {
  const backing = memoryBacking();
  flyMission(1, backing);
  const second = flyMission(1, backing);
  assert.deepEqual(second.awards, [ORDER[1]], 'pickTarget moved on to the next landmark');
  assert.deepEqual(loadSave(createStorage(backing)).save.stamps, [ORDER[0], ORDER[1]]);
});

test('stamp wiring: an unreadable save is backed up, not overwritten, and the stamp is still added', () => {
  const backing = memoryBacking();
  backing.map.set(SAVE_KEY, '{not json');
  const port = createStorage(backing);
  const written = saveStamp(port, 'taipei101');
  assert.deepEqual(written.stamps, ['taipei101']);
  assert.equal(backing.map.get('pqk_save_bak'), '{not json', 'the unreadable value was kept in the backup set');
});

test('stamp wiring: stepMission awards only on a soft touchdown after the fly-by, and once', () => {
  const flown = { ...createMission('taipei101'), flownBy: true, heading: /** @type {const} */ ('home') };
  const ground = /** @type {BaseVehicleState} */ ({ ...AIRPLANE.spawn(HOME_RUNWAY_START) });
  const touchdown = [/** @type {SimEvent} */ ({ type: 'touchdown', soft: true })];
  assert.equal(stepMission(createMission('taipei101'), ground, touchdown).award, null, 'no fly-by, no stamp');
  const won = stepMission(flown, ground, touchdown);
  assert.equal(won.award, 'taipei101');
  assert.equal(won.mission?.awarded, 'taipei101');
  assert.equal(stepMission(won.mission, ground, touchdown).award, null, 'awarded once');
  assert.equal(stepMission(flown, ground, []).award, null, 'no touchdown, no stamp');
  assert.deepEqual(stepMission(null, ground, touchdown), { mission: null, flyby: null, award: null }, 'free fly: nothing');
});
