// Every model finishes: the "never harder" guard (docs/architecture/vehicle-models.md, Test
// strategy §3, M0). Every airplane model flies the mission with the golden pilot tuned for
// today's plane (test/support/golden-pilot.js, which never reads the model), and every ship
// model sails to all four ship pads with the scripted child (test/support/ship-child.js, which
// reads only the co-pilot's step and the HUD arrow). A model they cannot finish is harder than
// the default by definition, so the test rejects the model's tuning, not the pilot. The oracle
// is the award event and literal limits, never the model's numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, missionArrow, pickTarget } from '../js/core/mission.js';
import { REGISTRY } from '../js/vehicles/registry.js';
import { SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { ORDER } from '../js/world/landmarks.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { missionPilot } from './support/golden-pilot.js';
import { scriptedChild } from './support/ship-child.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').VehicleModule} VehicleModule */

const CTX = { world: WORLD, dt: DT };
const MAX_S = 600;           // within 10 simulated minutes
const V_MIN_AIR = 32;        // the no-stall floor, a module-wide threshold
const STOP_SPEED = 5;        // the airplane's flight is over on the ground at or below this

const models = (/** @type {import('../types/contracts.js').VehicleId} */ v) =>
  (REGISTRY.find((e) => e.id === v)?.models ?? []).map((m) => ({ id: m.spec.id, module: m.module }));
const PLANES = models('airplane');
const SHIPS = models('ship');

/**
 * A mission flight with `module`, the pilot choosing each input, in the composition root's order.
 * @param {VehicleModule} module
 * @param {BaseVehicleState} start
 * @param {MissionState} mission0
 * @param {(s: BaseVehicleState, stepId: string, mission: MissionState | null, bumps: number) => import('../types/contracts.js').ControlInput} pilot
 * @param {(s: BaseVehicleState, awarded: boolean) => boolean} over
 */
function fly(module, start, mission0, pilot, over) {
  let state = start;
  /** @type {MissionState | null} */
  let mission = mission0;
  let copilot = createCopilot('mission', state.tick);
  const stepId = () => module.guidance.mission[copilot.stepIndex]?.id ?? 'end';
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const awards = [];
  const visited = [stepId()];
  let bumps = 0;
  let minAirSpeed = Infinity;
  let i = 0;
  for (; i < MAX_S / DT; i++) {
    const flight = stepFlight(module, state, copilot, pilot(state, stepId(), mission, bumps), CTX, mission);
    state = flight.state;
    copilot = flight.copilot;
    events.push(...flight.events);
    if (flight.bumped) bumps++;
    const m = stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.award !== null) awards.push(m.award);
    if (!state.onGround) minAirSpeed = Math.min(minAirSpeed, state.speed);
    if (visited[visited.length - 1] !== stepId()) visited.push(stepId());
    if (over(state, awards.length > 0)) break;
  }
  return { state, events, awards, visited, bumps, minAirSpeed, seconds: i * DT };
}

/**
 * @param {VehicleModule} module
 * @param {number} seed
 */
function planeMission(module, seed) {
  const pilot = missionPilot(seed);
  return fly(module, module.spawn(HOME_RUNWAY_START), createMission(pickTarget([], ORDER)),
    (s, id, m) => pilot(/** @type {PlaneState} */ (s), id, m), (s, awarded) => awarded && s.onGround && s.speed <= STOP_SPEED);
}

/**
 * @param {VehicleModule} module
 * @param {number} k the ship pad's index: the pads before it are already stamped
 * @param {number} seed
 */
function shipMission(module, k, seed) {
  const child = scriptedChild(seed);
  const mission = createMission(pickTarget(SHIP_ORDER.slice(0, k), SHIP_ORDER));
  return fly(module, module.spawn(HARBOR_SPAWN), mission,
    (s, id, m) => child(id, missionArrow(m, s, shipArrowTarget)), (s, awarded) => awarded && flightOver(module, s));
}

const PLANE_DEFAULT = /** @type {VehicleModule} */ (PLANES[0]?.module);
const SHIP_DEFAULT = /** @type {VehicleModule} */ (SHIPS[0]?.module);

test('the guard runs on every model, the defaults first', () => {
  assert.equal(PLANES[0]?.id, 'airplane');
  assert.equal(SHIPS[0]?.id, 'ship');
});

for (const { id, module } of PLANES) {
  for (const seed of [1, 2, 3]) {
    test(`${id}: the default-tuned golden pilot completes takeoff → fly-by → soft landing → stamp within 10 simulated minutes: seed ${seed}`, () => {
      const run = planeMission(module, seed);
      assert.equal(run.events[0]?.type, 'liftoff');
      assert.deepEqual(run.events.filter((e) => e.type !== 'liftoff'), [{ type: 'touchdown', soft: true }], 'one soft touchdown, no bump');
      assert.equal(run.bumps, 0);
      assert.deepEqual(run.awards, [ORDER[0]], 'the target stamped once');
      assert.ok(run.seconds < MAX_S, `${run.seconds.toFixed(0)} s`);
      assert.ok(run.minAirSpeed >= V_MIN_AIR + 5, `lowest airborne speed ${run.minAirSpeed.toFixed(1)} m/s`);
    });
  }

  test(`${id}: bit for bit, the same seed flies the same mission; seeds differ`, () => {
    const a = planeMission(module, 2);
    assert.deepEqual(planeMission(module, 2).state, a.state);
    assert.notEqual(planeMission(module, 1).seconds, a.seconds);
  });

  test(`${id}: the model is the only difference: the takeoff runs through the default's co-pilot steps, in order`, () => {
    const takeoff = PLANE_DEFAULT.guidance.mission.filter((s) => s.phase === 'takeoff').map((s) => s.id);
    assert.ok(takeoff.length > 0);
    const visited = planeMission(module, 1).visited;
    assert.deepEqual(visited.slice(0, takeoff.length), takeoff);
    assert.deepEqual(visited, planeMission(PLANE_DEFAULT, 1).visited, 'the same steps as the default, in the same order');
  });
}

for (const { id, module } of SHIPS) {
  for (const [k, pad] of SHIP_PADS.entries()) {
    for (const seed of [1, 2, 3]) {
      test(`${id}: the scripted child docks softly at ${pad.landmarkId} and wins the stamp within 10 simulated minutes: seed ${seed}`, () => {
        const run = shipMission(module, k, seed);
        assert.equal(run.bumps, 0, 'no bump on the way or at the dock');
        assert.deepEqual(run.events, [{ type: 'docked', at: pad.landmarkId }], 'one soft dock, at the target');
        assert.deepEqual(run.awards, [pad.landmarkId]);
        assert.deepEqual(run.visited, [...SHIP_DEFAULT.guidance.mission.map((s) => s.id), 'end'], 'the default\'s steps, in order');
        assert.ok(run.seconds < MAX_S, `${run.seconds.toFixed(0)} s`);
      });
    }
  }

  test(`${id}: bit for bit, the same seed sails the same mission; seeds differ`, () => {
    const a = shipMission(module, 0, 1);
    assert.deepEqual(shipMission(module, 0, 1).state, a.state);
    assert.notEqual(shipMission(module, 0, 2).seconds, a.seconds);
  });

  test(`${id}: a child who comes in too fast bumps once, goes round and docks softly`, () => {
    const child = scriptedChild(2);
    const pad = /** @type {(typeof SHIP_PADS)[number]} */ (SHIP_PADS[1]);
    const run = fly(module, module.spawn(HARBOR_SPAWN), createMission(pad.landmarkId),
      (s, stepId, m, bumps) => {
        const input = child(stepId, missionArrow(m, s, shipArrowTarget));
        // The first time in, this child pushes the throttle up instead of creeping in.
        return bumps === 0 && stepId === 'dock' ? { ...input, throttle: 0.4 } : input;
      },
      (s, awarded) => awarded && flightOver(module, s));
    assert.equal(run.bumps, 1, 'one hard dock');
    assert.deepEqual(run.events.filter((e) => e.type === 'bump'), [{ type: 'bump', reason: 'dock' }]);
    assert.deepEqual(run.awards, [pad.landmarkId], 'then the stamp');
  });
}
