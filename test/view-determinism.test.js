// Camera views slice B (#107): the view is a camera setting only. The same inputs give the same
// flight state, co-pilot and mission in every view, and when the view is switched mid-flight:
// a mission flown by the golden pilot (takeoff, cruise, fly-by, home, landing) with the shown
// camera worked out every tick, in each fixed view and with the button pressed every 2 s,
// matches the same mission flown with no camera at all, tick by tick.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { stepFlight, stepMission } from '../js/app/flight.js';
import { followCamera, nextView } from '../js/core/camera-follow.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, missionArrow } from '../js/core/mission.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { SHIP, SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { ORDER } from '../js/world/landmarks.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { missionPilot } from './support/golden-pilot.js';
import { scriptedChild } from './support/ship-child.js';

/** @typedef {import('../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../types/contracts.js').VehicleModule} VehicleModule */
/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {(s: BaseVehicleState, stepId: string, m: MissionState | null) => ControlInput} Pilot */

const CTX = { world: WORLD, dt: DT };
const TICKS = 150 / DT; // 2.5 minutes of flight

/**
 * Flies `ticks` fixed steps; `camera` (if given) picks the view for a tick, and the shown
 * camera is worked out after every step from the state, the way the loop draws a frame.
 * @param {VehicleModule} module
 * @param {BaseVehicleState} start
 * @param {MissionState} mission0
 * @param {Pilot} pilot the airplane's pilot reads its PlaneState
 * @param {((tick: number) => CameraView) | null} camera
 */
function fly(module, start, mission0, pilot, camera) {
  let state = start;
  /** @type {MissionState | null} */
  let mission = mission0;
  let copilot = createCopilot('mission', state.tick);
  /** @type {ReturnType<typeof followCamera>['follow'] | null} */
  let follow = null;
  /** @type {CameraView | null} */
  let shown = null;
  const trace = [];
  for (let i = 0; i < TICKS; i++) {
    const stepId = module.guidance[copilot.mode][copilot.stepIndex]?.id ?? 'end';
    const flight = stepFlight(module, state, copilot, pilot(state, stepId, mission), CTX, mission);
    state = flight.state;
    copilot = flight.copilot;
    mission = stepMission(mission, state, flight.events).mission;
    if (camera) {
      const view = camera(i);
      if (view !== shown || flight.bumped) follow = null;
      shown = view;
      follow = followCamera(follow, view, state, module, WORLD, DT).follow;
    }
    trace.push(JSON.stringify({ state, copilot, mission }));
  }
  return trace;
}

/** @type {CameraView[]} */
const VIEWS = ['cockpit', 'chase', 'side', 'top-down'];

/** The button pressed every 2 s, starting from `from`. */
function cycling(/** @type {CameraView} */ from) {
  return (/** @type {number} */ tick) => {
    let v = from;
    for (let k = 0; k < Math.floor(tick / 120) % 4; k++) v = nextView(v);
    return v;
  };
}

/** The scripted child at the helm, reading the co-pilot's step and the HUD arrow (as ship-golden). */
function shipPilot(/** @type {number} */ seed) {
  const child = scriptedChild(seed);
  return (/** @type {BaseVehicleState} */ s, /** @type {string} */ stepId, /** @type {MissionState | null} */ m) =>
    child(stepId, missionArrow(m, s, shipArrowTarget));
}

const CASES = [
  { id: 'airplane', module: AIRPLANE, start: () => AIRPLANE.spawn(HOME_RUNWAY_START), target: ORDER[0], pilot: () => /** @type {Pilot} */ (/** @type {unknown} */ (missionPilot(1))) },
  { id: 'ship', module: SHIP, start: () => SHIP.spawn(HARBOR_SPAWN), target: SHIP_ORDER[0], pilot: () => shipPilot(1) },
];

for (const c of CASES) {
  test(`${c.id}: the same inputs give the same flight in every view and when switching views`, () => {
    assert.ok(c.target, 'a target');
    const mission = createMission(/** @type {import('../types/contracts.js').LandmarkId} */ (c.target));
    const base = fly(c.module, c.start(), mission, c.pilot(), null);
    const runs = [
      ...VIEWS.map((v) => ({ label: `fixed ${v}`, cam: () => v })),
      { label: 'cycling from the cockpit', cam: cycling('cockpit') },
      { label: 'cycling from chase', cam: cycling('chase') },
    ];
    for (const { label, cam } of runs) {
      const got = fly(c.module, c.start(), mission, c.pilot(), cam);
      assert.equal(got.length, base.length);
      for (let i = 0; i < base.length; i++) {
        if (got[i] !== base[i]) assert.fail(`${label}: the flight differs at tick ${i}`);
      }
    }
    // The flight really moved (not a parked vehicle).
    const first = JSON.parse(/** @type {string} */ (base[0])).state.pos;
    const last = JSON.parse(/** @type {string} */ (base[base.length - 1])).state.pos;
    assert.ok(Math.hypot(last.x - first.x, last.z - first.z) > 200, `${c.id} flew somewhere`);
  });
}
