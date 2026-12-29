// golden-fingerprint-runs.js — the runs the pinned fingerprint records (vehicle models design,
// Test strategy §2): the mission-golden pilot, seeds 1 to 3, and the ship-golden scripted child,
// seed 1, at each of the four ship pads, each run in the composition root's step order
// (stepFlight, then stepMission) until the flight is over after the stamp. Every module the
// runs read comes in through `deps`, so the same loop runs against today's tree (the test) and
// against an older checkout (tools/record-golden-fingerprint.mjs, which recorded the fixture).
// Storage is left out: a stamp's save never feeds back into the flight.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */

/**
 * @typedef {object} FingerprintDeps
 * @property {typeof import('../../js/app/flight.js').stepFlight} stepFlight
 * @property {typeof import('../../js/app/flight.js').stepMission} stepMission
 * @property {typeof import('../../js/app/flight.js').flightOver} flightOver
 * @property {typeof import('../../js/core/copilot.js').createCopilot} createCopilot
 * @property {typeof import('../../js/core/mission.js').createMission} createMission
 * @property {typeof import('../../js/core/mission.js').pickTarget} pickTarget
 * @property {typeof import('../../js/core/mission.js').missionArrow} missionArrow
 * @property {number} DT
 * @property {VehicleModule} AIRPLANE
 * @property {VehicleModule} SHIP
 * @property {readonly import('../../types/contracts.js').LandmarkId[]} ORDER
 * @property {readonly import('../../types/contracts.js').LandmarkId[]} SHIP_ORDER
 * @property {typeof import('../../js/vehicles/ship/index.js').shipArrowTarget} shipArrowTarget
 * @property {number} stopSpeed the airplane's LANDING_TUNING.stopSpeed
 * @property {import('../../types/contracts.js').SpawnPoint} HOME_RUNWAY_START
 * @property {import('../../types/contracts.js').SpawnPoint} HARBOR_SPAWN
 * @property {import('../../types/contracts.js').WorldQuery} WORLD
 * @property {typeof import('./golden-pilot.js').missionPilot} missionPilot
 * @property {typeof import('./ship-child.js').scriptedChild} scriptedChild
 */

/**
 * @typedef {object} FingerprintRun
 * @property {string} run
 * @property {number} awardTick the vehicle's tick on the step that won the stamp
 * @property {{ readonly pos: { readonly x: number; readonly y: number; readonly z: number }; readonly heading: number; readonly speed: number; readonly tick: number }} final
 */

const MAX_S = 600;

/**
 * @param {BaseVehicleState} s
 * @returns {FingerprintRun['final']}
 */
const finalOf = (s) => ({ pos: { x: s.pos.x, y: s.pos.y, z: s.pos.z }, heading: s.heading, speed: s.speed, tick: s.tick });

/**
 * The airplane's mission-golden run for `seed` with `module` (the default airplane, or a model's).
 * @param {FingerprintDeps} d
 * @param {VehicleModule} module
 * @param {number} seed
 * @returns {FingerprintRun}
 */
export function planeRun(d, module, seed) {
  const ctx = { world: d.WORLD, dt: d.DT };
  const pilot = d.missionPilot(seed);
  /** @type {BaseVehicleState} */
  let state = module.spawn(d.HOME_RUNWAY_START);
  /** @type {MissionState | null} */
  let mission = d.createMission(d.pickTarget([], d.ORDER));
  let copilot = d.createCopilot('mission', state.tick);
  let awardTick = -1;
  for (let i = 0; i < MAX_S / d.DT; i++) {
    const stepId = module.guidance.mission[copilot.stepIndex]?.id ?? 'end';
    const flight = d.stepFlight(module, state, copilot, pilot(/** @type {PlaneState} */ (state), stepId, mission), ctx, mission);
    state = flight.state;
    copilot = flight.copilot;
    const m = d.stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.award !== null) awardTick = state.tick;
    if (awardTick >= 0 && state.onGround && state.speed <= d.stopSpeed) break;
  }
  return { run: `airplane seed ${seed}`, awardTick, final: finalOf(state) };
}

/**
 * The ship-golden run for `seed` with the pad at index `k` as the target (the pads before it
 * already stamped, so pickTarget picks it), with `module` (the default ship, or a model's).
 * @param {FingerprintDeps} d
 * @param {VehicleModule} module
 * @param {number} k
 * @param {number} seed
 * @returns {FingerprintRun}
 */
export function shipRun(d, module, k, seed) {
  const ctx = { world: d.WORLD, dt: d.DT };
  const child = d.scriptedChild(seed);
  /** @type {BaseVehicleState} */
  let state = module.spawn(d.HARBOR_SPAWN);
  /** @type {MissionState | null} */
  let mission = d.createMission(d.pickTarget(d.SHIP_ORDER.slice(0, k), d.SHIP_ORDER));
  const target = mission.target;
  let copilot = d.createCopilot('mission', state.tick);
  let awardTick = -1;
  for (let i = 0; i < MAX_S / d.DT; i++) {
    const stepId = module.guidance.mission[copilot.stepIndex]?.id ?? 'end';
    const flight = d.stepFlight(module, state, copilot, child(stepId, d.missionArrow(mission, state, d.shipArrowTarget)), ctx, mission);
    state = flight.state;
    copilot = flight.copilot;
    const m = d.stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.award !== null) awardTick = state.tick;
    if (awardTick >= 0 && d.flightOver(module, state)) break;
  }
  return { run: `ship ${target} seed ${seed}`, awardTick, final: finalOf(state) };
}

/**
 * Every fingerprint run, in the fixture's order, for the given airplane and ship modules.
 * @param {FingerprintDeps} d
 * @param {VehicleModule} [plane] defaults to d.AIRPLANE
 * @param {VehicleModule} [ship] defaults to d.SHIP
 * @returns {FingerprintRun[]}
 */
export function fingerprintRuns(d, plane = d.AIRPLANE, ship = d.SHIP) {
  return [
    ...[1, 2, 3].map((seed) => planeRun(d, plane, seed)),
    ...[0, 1, 2, 3].map((k) => shipRun(d, ship, k, 1)),
  ];
}
