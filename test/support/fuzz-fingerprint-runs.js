// fuzz-fingerprint-runs.js — the seeded random-input runs and the boundary probes of the widened
// default-unchanged fingerprint (#187; the golden runs are in golden-fingerprint-runs.js). Each run
// flies the default airplane or ship on held random inputs in the composition root's step order
// (stepFlight, then stepMission), with whatever bumps and resets that brings, from the runway or the
// harbor or from places the golden runs never reach (the world edge, above the ceiling, near the
// stall floor, low over the hills, the approach). Every step's record (the whole vehicle state,
// the events, the co-pilot state and lines, the mission, the gauges in every phase and the camera
// pose in every view) goes into one SHA-256 digest per run. The probes bisect, down to adjacent
// doubles, where a threshold flips (a gauge zone, a co-pilot step, the edge assist, a hard
// landing), and record one edge-assist step and one cruise reset whole.
// Every module the runs read comes in through `deps` and this file imports nothing from js/, so
// the same code runs against today's tree (the test) and an older checkout
// (tools/record-fuzz-fingerprint.mjs, which recorded the fixture).

import { createHash } from 'node:crypto';

import { rng } from './rng.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */

/**
 * @typedef {object} FuzzDeps
 * @property {typeof import('../../js/app/flight.js').stepFlight} stepFlight
 * @property {typeof import('../../js/app/flight.js').stepMission} stepMission
 * @property {typeof import('../../js/core/copilot.js').createCopilot} createCopilot
 * @property {typeof import('../../js/core/mission.js').createMission} createMission
 * @property {typeof import('../../js/core/mission.js').pickTarget} pickTarget
 * @property {typeof import('../../js/core/camera.js').cameraPose} cameraPose
 * @property {readonly import('../../types/contracts.js').CameraView[]} VIEWS
 * @property {number} DT
 * @property {VehicleModule} AIRPLANE
 * @property {VehicleModule} SHIP
 * @property {readonly import('../../types/contracts.js').LandmarkId[]} ORDER
 * @property {readonly import('../../types/contracts.js').LandmarkId[]} SHIP_ORDER
 * @property {SpawnPoint} HOME_RUNWAY_START
 * @property {SpawnPoint} HARBOR_SPAWN
 * @property {import('../../types/contracts.js').WorldQuery} WORLD
 */

/**
 * @typedef {object} FuzzRun
 * @property {string} run
 * @property {number} steps
 * @property {Readonly<Record<string, number>>} events how many of each event (`bump:<reason>`, `touchdown`, ...) the run had
 * @property {string} digest SHA-256 of every step's record, hex
 * @property {unknown} final the vehicle state after the last step, every field
 */

/**
 * @typedef {object} Scenario
 * @property {string} run
 * @property {'airplane' | 'ship'} vehicle
 * @property {(d: FuzzDeps) => SpawnPoint} spawn
 * @property {'mission' | 'free'} mode
 * @property {string} [startStep] the co-pilot starts on the step with this id (default: the first); 'end' is past the last step
 * @property {boolean} mission whether the flight has a mission (the first target of the vehicle's order)
 * @property {number} seconds
 * @property {number} seed
 * @property {(r: () => number) => ControlInput} input one held input, drawn from `r`
 */

const PHASES = /** @type {const} */ (['takeoff', 'cruise', 'landing']);
/** @type {ControlInput} */
const NEUTRAL = { throttle: 0, pitch: 0, bank: 0, flaps: false, gear: true };

/**
 * JSON with every object's keys sorted, so the digest reads values, not key order.
 * @param {unknown} v
 * @returns {string}
 */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = /** @type {Record<string, unknown>} */ (v);
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** @param {() => number} r */
const sym = (r) => 2 * r() - 1;

/** @type {readonly Scenario[]} */
export const SCENARIOS = [
  {
    run: 'airplane takeoff', vehicle: 'airplane', mode: 'mission', mission: true, seconds: 120, seed: 11,
    spawn: (d) => d.HOME_RUNWAY_START,
    input: (r) => ({ throttle: 0.6 + 0.4 * r(), pitch: sym(r), bank: sym(r), flaps: r() < 0.3, gear: r() < 0.6 }),
  },
  {
    run: 'airplane hills', vehicle: 'airplane', mode: 'mission', startStep: 'turnToTarget', mission: true, seconds: 180, seed: 12,
    spawn: (d) => ({ pos: { x: -5900, y: d.WORLD.heightAt(-5900, 7300) + 80, z: 7300 }, heading: 0.7, airborne: true, speed: 60 }),
    input: (r) => ({ throttle: r(), pitch: -1 + 1.4 * r(), bank: sym(r), flaps: r() < 0.5, gear: r() < 0.5 }),
  },
  {
    run: 'airplane edge fast', vehicle: 'airplane', mode: 'free', startStep: 'end', mission: false, seconds: 90, seed: 13,
    spawn: (d) => ({ pos: { x: 300, y: 900, z: d.WORLD.halfSize - 2600 }, heading: 0.2, airborne: true, speed: 135 }),
    input: (r) => ({ throttle: 0.8 + 0.2 * r(), pitch: -0.4 + 0.6 * r(), bank: sym(r), flaps: false, gear: false }),
  },
  {
    run: 'airplane edge slow', vehicle: 'airplane', mode: 'free', startStep: 'end', mission: false, seconds: 90, seed: 14,
    spawn: (d) => ({ pos: { x: d.WORLD.halfSize - 1300, y: 1200, z: -200 }, heading: 1.4, airborne: true, speed: 60 }),
    input: (r) => ({ throttle: 0.3 + 0.4 * r(), pitch: 0.15 * sym(r), bank: sym(r), flaps: r() < 0.5, gear: r() < 0.5 }),
  },
  {
    run: 'airplane ceiling', vehicle: 'airplane', mode: 'free', startStep: 'end', mission: false, seconds: 90, seed: 15,
    spawn: () => ({ pos: { x: 2000, y: 1560, z: 1000 }, heading: -2, airborne: true, speed: 80 }),
    input: (r) => ({ throttle: 0.7 + 0.3 * r(), pitch: -0.2 + 1.2 * r(), bank: 0.5 * sym(r), flaps: false, gear: false }),
  },
  {
    run: 'airplane slow', vehicle: 'airplane', mode: 'free', startStep: 'end', mission: false, seconds: 90, seed: 16,
    spawn: () => ({ pos: { x: -3000, y: 900, z: -3000 }, heading: 2.5, airborne: true, speed: 36 }),
    input: (r) => ({ throttle: 0.45 * r(), pitch: -0.3 + 1.3 * r(), bank: sym(r), flaps: r() < 0.5, gear: r() < 0.5 }),
  },
  {
    run: 'airplane landing', vehicle: 'airplane', mode: 'mission', startStep: 'slowDown', mission: true, seconds: 240, seed: 17,
    spawn: (d) => {
      const s = d.AIRPLANE.resetAfterBump(d.AIRPLANE.spawn(d.HOME_RUNWAY_START), 'approach-start', d.WORLD, null);
      return { pos: s.pos, heading: s.heading, airborne: !s.onGround, speed: s.speed };
    },
    input: (r) => ({ throttle: 0.9 * r(), pitch: -0.7 + 0.9 * r(), bank: 0.3 * sym(r), flaps: r() < 0.8, gear: r() < 0.85 }),
  },
  {
    run: 'ship harbor', vehicle: 'ship', mode: 'mission', mission: true, seconds: 300, seed: 21,
    spawn: (d) => d.HARBOR_SPAWN,
    input: (r) => ({ throttle: r(), pitch: 0, bank: sym(r), flaps: false, gear: true }),
  },
  {
    run: 'ship edge', vehicle: 'ship', mode: 'free', startStep: 'end', mission: false, seconds: 240, seed: 22,
    spawn: (d) => ({ pos: { x: d.WORLD.halfSize - 1100, y: -1, z: 1500 }, heading: 1.2, airborne: false, speed: 10 }),
    input: (r) => ({ throttle: 0.5 + 0.5 * r(), pitch: 0, bank: sym(r), flaps: false, gear: true }),
  },
];

/**
 * One scenario, flown with the given module (the default airplane or ship).
 * @param {FuzzDeps} d
 * @param {VehicleModule} module
 * @param {Scenario} sc
 * @returns {FuzzRun}
 */
export function fuzzRun(d, module, sc) {
  const ctx = { world: d.WORLD, dt: d.DT };
  const order = sc.vehicle === 'ship' ? d.SHIP_ORDER : d.ORDER;
  const r = rng(sc.seed);
  r(); // MINSTD's first draw for a small seed is near 0 for every seed: skip it
  /** @type {BaseVehicleState} */
  let state = module.spawn(sc.spawn(d));
  /** @type {MissionState | null} */
  let mission = sc.mission ? d.createMission(d.pickTarget([], order)) : null;
  const steps = module.guidance[sc.mode];
  const start = sc.startStep === undefined ? 0 : sc.startStep === 'end' ? steps.length : steps.findIndex((s) => s.id === sc.startStep);
  if (start < 0) throw new Error(`${sc.run}: no step ${sc.startStep}`);
  /** @type {CopilotState} */
  let copilot = { ...d.createCopilot(sc.mode, state.tick), stepIndex: start };
  const hash = createHash('sha256');
  /** @type {Record<string, number>} */
  const events = {};
  let input = NEUTRAL;
  let hold = 0;
  const total = Math.round(sc.seconds / d.DT);
  for (let i = 0; i < total; i++) {
    if (hold <= 0) {
      input = sc.input(r);
      hold = 20 + Math.floor(r() * 160);
    }
    hold--;
    const flight = d.stepFlight(module, state, copilot, input, ctx, mission);
    state = flight.state;
    copilot = flight.copilot;
    const m = d.stepMission(mission, state, flight.events);
    mission = m.mission;
    for (const e of flight.events) {
      const key = e.type === 'bump' ? `bump:${e.reason}` : e.type;
      events[key] = (events[key] ?? 0) + 1;
    }
    const s = state;
    hash.update(canonical({
      input, state: s, events: flight.events, copilot, lines: flight.lines, bumped: flight.bumped, held: flight.input,
      mission, flyby: m.flyby?.id ?? null, award: m.award,
      gauges: PHASES.map((p) => module.gauges(s, p)),
      camera: d.VIEWS.map((v) => d.cameraPose(v, s, module, d.WORLD)),
    }));
    hash.update('\n');
  }
  return { run: sc.run, steps: total, events, digest: hash.digest('hex'), final: JSON.parse(canonical(state)) };
}

/**
 * The value in (lo, hi] where `pred` turns true, to adjacent doubles: pred(lo) must be false and
 * pred(hi) true, and pred must flip once in between.
 * @param {string} name
 * @param {number} lo
 * @param {number} hi
 * @param {(v: number) => boolean} pred
 * @returns {number}
 */
function bisect(name, lo, hi, pred) {
  if (pred(lo) || !pred(hi)) throw new Error(`${name}: no flip in [${lo}, ${hi}]`);
  for (;;) {
    const mid = lo + (hi - lo) / 2;
    if (mid === lo || mid === hi) return hi;
    if (pred(mid)) hi = mid;
    else lo = mid;
  }
}

/**
 * Where each threshold flips, measured through the modules' public functions.
 * @param {FuzzDeps} d
 * @param {VehicleModule} plane
 * @param {VehicleModule} ship
 * @returns {Record<string, unknown>}
 */
export function boundaryProbes(d, plane, ship) {
  const ctx = { world: d.WORLD, dt: d.DT };
  const ground = plane.spawn(d.HOME_RUNWAY_START);
  const { x: rx, z: rz } = d.HOME_RUNWAY_START.pos;
  /** @param {string} id */
  const step = (id) => {
    const found = plane.guidance.mission.find((s) => s.id === id);
    if (!found) throw new Error(`no airplane step ${id}`);
    return found;
  };
  /** @param {number} y @param {number} speed */
  const air = (y, speed) => /** @type {PlaneState} */ ({ ...ground, onGround: false, gear: false, speed, pos: { x: rx, y, z: rz } });
  /**
   * @param {number} speed
   * @returns {number} the distance north of the centre where the edge assist first banks a plane flying north
   */
  const planeEdge = (speed) => bisect(`plane edge ${speed}`, 0, d.WORLD.halfSize, (z) => {
    const s = plane.spawn({ pos: { x: 0, y: 1000, z }, heading: 0, airborne: true, speed });
    return plane.step(s, NEUTRAL, ctx).state.bank !== 0;
  });
  const gearUp = step('gearUp');
  const descend = step('descend');
  const hill = { x: -5900, z: 7300 };
  return {
    'airplane takeoff speed gauge leaves red at m/s': bisect('takeoff gauge', 0, 40, (v) =>
      plane.gauges({ ...ground, speed: v }, 'takeoff')[0]?.zone !== 'red'),
    'airplane gearUp done from agl m': bisect('gearUp', 0, 100, (h) => gearUp.done(air(d.WORLD.heightAt(rx, rz) + h, 50), null)),
    'airplane descend not done from agl m': bisect('descend', 0, 100, (h) => !descend.done(air(d.WORLD.heightAt(rx, rz) + h, 50), null)),
    'airplane edge assist from z at 60 m/s': planeEdge(60),
    'airplane edge assist from z at 135 m/s': planeEdge(135),
    // In the edge zone, 20° off the bearing to the centre: the assist's bank is proportional there.
    'airplane edge assist step 20° off the centre bearing': JSON.parse(canonical(plane.step(
      plane.spawn({ pos: { x: 1, y: 1000, z: d.WORLD.halfSize - 500 }, heading: Math.PI - 20 * Math.PI / 180, airborne: true, speed: 60 }), NEUTRAL, ctx).state)),
    'airplane hard landing from nose-down pitch rad': bisect('hard landing', 0, 0.25, (q) => {
      const s = /** @type {PlaneState} */ ({ ...ground, onGround: false, gear: true, speed: 50, pitch: -q, pos: { x: 0, y: d.WORLD.heightAt(0, 0) + 0.001, z: 0 } });
      return plane.step(s, NEUTRAL, ctx).events.some((e) => e.type === 'bump' && e.reason === 'hard-landing');
    }),
    'airplane cruise reset on the hills': JSON.parse(canonical(plane.resetAfterBump(
      plane.spawn({ pos: { x: hill.x, y: d.WORLD.heightAt(hill.x, hill.z), z: hill.z }, heading: 0.7, airborne: true, speed: 70 }), 'none', d.WORLD, null))),
    'ship edge assist from x heading east': bisect('ship edge', d.WORLD.halfSize - 1000, d.WORLD.halfSize - 150, (x) => {
      const s = ship.spawn({ pos: { x, y: -1, z: 0 }, heading: Math.PI / 2, airborne: false, speed: 5 });
      return /** @type {{ rudder?: number }} */ (ship.step(s, NEUTRAL, ctx).state).rudder !== 0;
    }),
  };
}

/**
 * The whole widened fingerprint for the given airplane and ship modules.
 * @param {FuzzDeps} d
 * @param {VehicleModule} [plane] defaults to d.AIRPLANE
 * @param {VehicleModule} [ship] defaults to d.SHIP
 * @returns {{ runs: FuzzRun[]; probes: Record<string, unknown> }}
 */
export function fuzzFingerprint(d, plane = d.AIRPLANE, ship = d.SHIP) {
  return {
    runs: SCENARIOS.map((sc) => fuzzRun(d, sc.vehicle === 'ship' ? ship : plane, sc)),
    probes: boundaryProbes(d, plane, ship),
  };
}
