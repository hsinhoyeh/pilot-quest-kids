// Ship guidance (#70, ship slice 4): the co-pilot's script (leave the dock, sail to the target
// landmark's dock, dock), the dock's approach and the arrow, docking contact (soft dock or a
// gentle hard bump), the dock-approach checkpoint the bump resets to, go-around, and the speed
// gauge's zones. These tests use a fake coast and fake docks, so they do not depend on where
// #69 puts the real ship pads; test/ship-docking-flight.test.js flies to the real ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createShip } from '../js/vehicles/ship/index.js';
import { TUNING } from '../js/vehicles/ship/dynamics.js';
import {
  DOCK_TUNING, approachHeading, approachHeadings, berthContact, dockApproachStart, dockArrowTarget, dockFrame, dockedAt, nearestDock, onDockApproach,
} from '../js/vehicles/ship/docking.js';
import { DOCKING_TUNING, SHIP_CRUISE_TUNING, UNDOCK_TUNING, createShipArrowTarget } from '../js/vehicles/ship/guidance.js';
import { SHIP_GAUGE_TUNING } from '../js/vehicles/ship/gauges.js';
import { bumpCheckpoint, copilotStep, createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { arrow, createMission, missionArrow, pickTarget } from '../js/core/mission.js';
import { stepFlight } from '../js/app/flight.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD, distanceToShore } from '../js/world/terrain.js';
import { EN, ZH_TW } from '../js/i18n/strings.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */
/** @typedef {import('../js/vehicles/ship/docking.js').ShipDock} ShipDock */

const DEG = Math.PI / 180;

// A fake coast: land east of x = 0, sea west of it. Two docks on it, bow in (facing east),
// 3 km apart; the ship's centre at the dock leaves its bow 20 m off the shore.
/** @type {WorldQuery} */
const COAST = { ...WORLD, isWater: (x) => x < 0, distanceToShore: (x) => Math.abs(x) };
/** @type {readonly ShipDock[]} */
const PADS = [
  { landmarkId: 'sydney', pos: { x: 200, z: 0 }, dockPos: { x: -60, z: 0 }, dockHeading: Math.PI / 2 },
  { landmarkId: 'liberty', pos: { x: 200, z: 3000 }, dockPos: { x: -60, z: 3000 }, dockHeading: Math.PI / 2 },
];
const P = /** @type {ShipDock} */ (PADS[0]);
const CTX = { world: COAST, dt: DT };
const SHIP = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (createShip(PADS));
const SCRIPT = SHIP.guidance;
const shipArrowTarget = createShipArrowTarget(PADS);

const MISSION_IDS = ['castOff', 'leaveHarbor', 'turnToTarget', 'sailToTarget', 'slowDown', 'lineUp', 'dock', 'stop'];
const DOCKING_IDS = ['slowDown', 'lineUp', 'dock', 'stop'];

/** @param {string} id */
function indexOf(id) {
  const i = SCRIPT.mission.findIndex((s) => s.id === id);
  assert.ok(i >= 0, `mission script has step ${id}`);
  return i;
}
/** @param {CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';
/**
 * @param {string} id
 * @returns {CopilotState}
 */
const copilotAt = (id) => ({ ...createCopilot('mission', 0), stepIndex: indexOf(id) });

/** @type {MissionState} */
const TO_P = createMission('sydney');
/** @type {MissionState} */
const TO_OTHER = createMission('liberty');
/** @type {MissionState} */
const NOT_A_PAD = createMission('eiffel');

/**
 * A ship at a place relative to dock P: `along` m before it on the approach line, `across` m
 * to the right, heading `offDeg` off the dock heading, at `speed`.
 * @param {{ along: number; across?: number; offDeg?: number; speed?: number; throttle?: number; pad?: ShipDock }} o
 * @returns {ShipState}
 */
function nearDock({ along, across = 0, offDeg = 0, speed = 0, throttle, pad = P }) {
  const h = pad.dockHeading;
  const x = pad.dockPos.x - Math.sin(h) * along + Math.cos(h) * across;
  const z = pad.dockPos.z - Math.cos(h) * along - Math.sin(h) * across;
  return { ...SHIP.spawn({ pos: { x, y: WATER_LEVEL, z }, heading: h + offDeg * DEG, airborne: false, speed }), throttle: throttle ?? speed / TUNING.vMax, tick: 100 };
}

/**
 * A ship at (x, z) facing `heading`.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {number} [speed]
 * @param {number} [throttle]
 * @returns {ShipState}
 */
function at(x, z, heading, speed = 0, throttle = speed / TUNING.vMax) {
  return { ...SHIP.spawn({ pos: { x, y: WATER_LEVEL, z }, heading, airborne: false, speed }), throttle, tick: 100 };
}

/**
 * @param {number} throttle
 * @param {number} rudder
 * @returns {ControlInput}
 */
const helm = (throttle, rudder) => ({ ...NEUTRAL_INPUT, throttle, bank: rudder });

const A = dockApproachStart(P, { x: -5000, z: 0 });
const R = DOCK_TUNING.berthRadius;

// ---- the script's shape -----------------------------------------------------------------

test('ship script: undock, sail, dock in order, with phases and checkpoints', () => {
  assert.deepEqual(SCRIPT.mission.map((s) => s.id), MISSION_IDS);
  assert.deepEqual(SCRIPT.mission.map((s) => s.phase), ['takeoff', 'takeoff', 'cruise', 'cruise', 'landing', 'landing', 'landing', 'landing']);
  assert.deepEqual(SCRIPT.mission.map((s) => s.checkpoint), ['none', 'none', 'none', 'none', 'dock-approach', 'dock-approach', 'dock-approach', 'dock-approach']);
  assert.deepEqual(SCRIPT.free.map((s) => s.id), ['castOff', 'leaveHarbor'], 'free sail: the undock steps, then silent');
  for (const step of [...SCRIPT.mission, ...SCRIPT.free]) {
    assert.ok(step.promptKey.startsWith('cp_ship_'), `${step.id}: a ship prompt (${step.promptKey})`);
    assert.equal(step.hintKey, `${step.promptKey}_hint`, `${step.id}: its hint`);
    assert.ok(step.hintAfterS > 0, `${step.id}: hints after a wait`);
    assert.ok(Object.hasOwn(EN, step.promptKey) && Object.hasOwn(ZH_TW, step.promptKey), step.promptKey);
  }
});

test('ship script: the thresholds are the ones #70 proposes (change them here on purpose)', () => {
  assert.deepEqual({ ...UNDOCK_TUNING }, { castOffThrottle: 0.2, clearShore: 300 });
  assert.deepEqual({ ...SHIP_CRUISE_TUNING }, { turnToTargetDeg: 20 });
  assert.deepEqual({ ...DOCKING_TUNING }, { lineUpAcrossMax: 20, lineUpHeadingMaxDeg: 15, stopSpeed: 0.5 });
  assert.deepEqual({ ...DOCK_TUNING }, {
    berthRadius: 30, softSpeedMax: 3, softAngleDeg: 20, approachDist: 250, approachAngleDeg: 10, joinMargin: 150, corridorHalfWidth: 150, leadDist: 100,
  });
  assert.deepEqual({ ...SHIP_GAUGE_TUNING }, { harborGreen: 8, harborYellow: 12, dockYellow: 5 });
});

// ---- table-driven step tests ------------------------------------------------------------

const QUAY_OUT = { x: HARBOR_SPAWN.pos.x, z: HARBOR_SPAWN.pos.z };
const shoreAt = (/** @type {number} */ x) => distanceToShore(x, QUAY_OUT.z);
assert.ok(shoreAt(QUAY_OUT.x) < UNDOCK_TUNING.clearShore, 'the harbor spawn is close to the shore');

// Scripted states and mission states → the step the co-pilot is on after one call.
/** @type {Array<{ name: string; from: string; s: ShipState; m: MissionState | null; want: string; world?: WorldQuery }>} */
const STEP_CASES = [
  { name: 'castOff: throttle idle, waits', from: 'castOff', s: at(QUAY_OUT.x, QUAY_OUT.z, HARBOR_SPAWN.heading), m: TO_P, want: 'castOff' },
  { name: 'castOff: throttle just under the cast-off mark, waits', from: 'castOff', s: at(QUAY_OUT.x, QUAY_OUT.z, HARBOR_SPAWN.heading, 0, UNDOCK_TUNING.castOffThrottle - 0.01), m: TO_P, want: 'castOff' },
  { name: 'castOff: throttle up, done', from: 'castOff', s: at(QUAY_OUT.x, QUAY_OUT.z, HARBOR_SPAWN.heading, 0, UNDOCK_TUNING.castOffThrottle), m: TO_P, want: 'leaveHarbor' },
  { name: 'castOff: free sail (no mission), still done', from: 'castOff', s: at(QUAY_OUT.x, QUAY_OUT.z, HARBOR_SPAWN.heading, 0, 0.5), m: null, want: 'leaveHarbor' },
  { name: 'leaveHarbor: at the quay, waits', from: 'leaveHarbor', s: at(QUAY_OUT.x, QUAY_OUT.z, HARBOR_SPAWN.heading, 4), m: TO_P, want: 'leaveHarbor' },
  { name: 'leaveHarbor: clear of the shore, done', from: 'leaveHarbor', s: at(QUAY_OUT.x - 400, QUAY_OUT.z, HARBOR_SPAWN.heading, 6), m: TO_P, want: 'turnToTarget' },
  { name: 'turnToTarget: arrow behind, waits', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000) + Math.PI, 8), m: TO_P, want: 'turnToTarget' },
  { name: 'turnToTarget: arrow just outside the window, waits', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000) + (SHIP_CRUISE_TUNING.turnToTargetDeg + 1) * DEG, 8), m: TO_P, want: 'turnToTarget' },
  { name: 'turnToTarget: arrow inside the window, done', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000) - (SHIP_CRUISE_TUNING.turnToTargetDeg - 1) * DEG, 8), m: TO_P, want: 'sailToTarget' },
  { name: 'turnToTarget: facing the other dock\'s approach, waits', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(-510 + 3000, 3000 + 2000), 8), m: TO_P, want: 'turnToTarget' },
  { name: 'turnToTarget: no mission, waits', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000), 8), m: null, want: 'turnToTarget' },
  { name: 'turnToTarget: target is not a ship pad, waits', from: 'turnToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000), 8), m: NOT_A_PAD, want: 'turnToTarget' },
  { name: 'sailToTarget: far away, waits', from: 'sailToTarget', s: at(-3000, -2000, Math.atan2(A.x + 3000, A.z + 2000), 12), m: TO_P, want: 'sailToTarget' },
  { name: 'sailToTarget: just short of the approach (out to sea), waits', from: 'sailToTarget', s: at(A.x - DOCK_TUNING.joinMargin - 1, A.z, Math.PI / 2, 12), m: TO_P, want: 'sailToTarget' },
  { name: 'sailToTarget: just beside the approach, waits', from: 'sailToTarget', s: nearDock({ along: 300, across: DOCK_TUNING.corridorHalfWidth + 1, speed: 12 }), m: TO_P, want: 'sailToTarget' },
  { name: 'sailToTarget: joining the approach from the side at its start, done', from: 'sailToTarget', s: nearDock({ along: DOCK_TUNING.approachDist, across: -DOCK_TUNING.corridorHalfWidth + 1, offDeg: 90, speed: 12 }), m: TO_P, want: 'slowDown' },
  { name: 'sailToTarget: on the approach, done', from: 'sailToTarget', s: nearDock({ along: 300, across: 40, speed: 12 }), m: TO_P, want: 'slowDown' },
  { name: 'sailToTarget: on the other dock\'s approach, waits', from: 'sailToTarget', s: nearDock({ along: 300, speed: 12, pad: /** @type {ShipDock} */ (PADS[1]) }), m: TO_P, want: 'sailToTarget' },
  { name: 'sailToTarget: no mission, waits', from: 'sailToTarget', s: nearDock({ along: 300, speed: 12 }), m: null, want: 'sailToTarget' },
  { name: 'slowDown: cruising, waits', from: 'slowDown', s: nearDock({ along: 400, speed: 12 }), m: TO_P, want: 'slowDown' },
  { name: 'slowDown: just over the soft speed, waits', from: 'slowDown', s: nearDock({ along: 400, speed: DOCK_TUNING.softSpeedMax + 0.01 }), m: TO_P, want: 'slowDown' },
  { name: 'slowDown: at the soft speed, done', from: 'slowDown', s: nearDock({ along: 400, speed: DOCK_TUNING.softSpeedMax }), m: TO_P, want: 'lineUp' },
  { name: 'lineUp: off the line, waits', from: 'lineUp', s: nearDock({ along: 300, across: DOCKING_TUNING.lineUpAcrossMax + 1, speed: 2 }), m: TO_P, want: 'lineUp' },
  { name: 'lineUp: on the line but turned away, waits', from: 'lineUp', s: nearDock({ along: 300, offDeg: DOCKING_TUNING.lineUpHeadingMaxDeg + 1, speed: 2 }), m: TO_P, want: 'lineUp' },
  { name: 'lineUp: on the line facing back out, waits', from: 'lineUp', s: nearDock({ along: 300, offDeg: 180, speed: 2 }), m: TO_P, want: 'lineUp' },
  { name: 'lineUp: on the line and lined up, done', from: 'lineUp', s: nearDock({ along: 300, across: -10, offDeg: 10, speed: 2 }), m: TO_P, want: 'dock' },
  { name: 'lineUp: lined up with the other dock, waits', from: 'lineUp', s: nearDock({ along: 300, speed: 2, pad: /** @type {ShipDock} */ (PADS[1]) }), m: TO_P, want: 'lineUp' },
  { name: 'lineUp: already docked softly (catch up), done', from: 'lineUp', s: nearDock({ along: 5, across: 25, offDeg: 5, speed: 1 }), m: TO_P, want: 'dock' },
  { name: 'dock: on the approach, waits', from: 'dock', s: nearDock({ along: 100, speed: 2 }), m: TO_P, want: 'dock' },
  { name: 'dock: in the berth but too fast, waits', from: 'dock', s: nearDock({ along: 10, speed: DOCK_TUNING.softSpeedMax + 0.5 }), m: TO_P, want: 'dock' },
  { name: 'dock: in the berth at a steep angle, waits', from: 'dock', s: nearDock({ along: 10, offDeg: DOCK_TUNING.softAngleDeg + 1, speed: 1 }), m: TO_P, want: 'dock' },
  { name: 'dock: in the berth, slow and lined up, done', from: 'dock', s: nearDock({ along: R - 1, speed: 2 }), m: TO_P, want: 'stop' },
  { name: 'dock: docked at the other dock, waits', from: 'dock', s: nearDock({ along: 5, speed: 1, pad: /** @type {ShipDock} */ (PADS[1]) }), m: TO_P, want: 'dock' },
  { name: 'dock: no mission, waits', from: 'dock', s: nearDock({ along: 5, speed: 1 }), m: null, want: 'dock' },
  { name: 'stop: docked but still moving, waits', from: 'stop', s: nearDock({ along: 5, speed: 1 }), m: TO_P, want: 'stop' },
  { name: 'stop: stopped in the berth, done → finished', from: 'stop', s: nearDock({ along: 5, speed: DOCKING_TUNING.stopSpeed }), m: TO_P, want: 'end' },
  { name: 'stop: stopped short of the berth, waits', from: 'stop', s: nearDock({ along: R + 20, speed: 0 }), m: TO_P, want: 'stop' },
];
for (const c of STEP_CASES) {
  test(`ship script: ${c.name}`, () => {
    const out = copilotStep(copilotAt(c.from), SCRIPT, c.s, NEUTRAL_INPUT, [], c.m);
    assert.equal(stepId(out.copilot), c.want);
    if (c.want !== c.from && c.want !== 'end' && indexOf(c.want) > indexOf(c.from)) {
      const next = SCRIPT.mission[indexOf(c.want)];
      assert.deepEqual(out.lines.map((l) => l.key), ['cp_praise', next?.promptKey], 'praise, then the next prompt');
    }
  });
}

test('ship script: too fast on the dock step says so (wrong), and never moves the step', () => {
  const step = SCRIPT.mission[indexOf('dock')];
  assert.ok(step?.wrong, 'dock has a wrong detector');
  const fast = nearDock({ along: 150, speed: DOCK_TUNING.softSpeedMax + 1 });
  assert.equal(step.wrong(fast, helm(0.5, 0)), 'cp_ship_tooFast');
  assert.equal(step.wrong(nearDock({ along: 150, speed: 2 }), helm(0.1, 0)), null);
  const out = copilotStep(copilotAt('dock'), SCRIPT, fast, helm(0.5, 0), [], TO_P);
  assert.equal(stepId(out.copilot), 'dock');
  assert.deepEqual(out.lines.map((l) => l.key), ['cp_ship_tooFast']);
});

// ---- go-around (back hook) -------------------------------------------------------------

test('go-around: leaving the approach on dock or stop goes back to lineUp; on it, it stays', () => {
  for (const id of ['dock', 'stop']) {
    const away = copilotStep(copilotAt(id), SCRIPT, at(A.x - 900, A.z + 600, 0, 6), NEUTRAL_INPUT, [], TO_P);
    assert.equal(stepId(away.copilot), 'lineUp', `${id}: off the approach → lineUp`);
    assert.deepEqual(away.lines.map((l) => l.key), ['cp_ship_lineUp']);
    const past = copilotStep(copilotAt(id), SCRIPT, nearDock({ along: -R - 30, across: 0, speed: 2 }), NEUTRAL_INPUT, [], TO_P);
    assert.equal(stepId(past.copilot), 'lineUp', `${id}: sailed past the berth → lineUp`);
    const on = copilotStep(copilotAt(id), SCRIPT, nearDock({ along: 200, speed: 2 }), NEUTRAL_INPUT, [], TO_P);
    assert.equal(stepId(on.copilot), id, `${id}: on the approach, stays`);
  }
  for (const id of ['castOff', 'leaveHarbor', 'turnToTarget', 'sailToTarget', 'slowDown', 'lineUp']) {
    assert.equal(SCRIPT.mission[indexOf(id)]?.back, undefined, `${id} has no go-around`);
  }
});

// ---- the dock's approach and the arrow ---------------------------------------------------

test('dock frame: along is metres before the dock on its approach, across to the right facing it', () => {
  const f = dockFrame({ x: -360, z: -50 }, Math.PI / 2 + 0.1, P);
  assert.ok(Math.abs(f.along - 300) < 1e-9);
  assert.ok(Math.abs(f.across - 50) < 1e-9, 'south of an east-facing dock line is to its right');
  assert.ok(Math.abs(f.headingErr - 0.1) < 1e-9);
  assert.ok(Math.hypot(A.x - (P.dockPos.x - DOCK_TUNING.approachDist), A.z - P.dockPos.z) < 1e-9, 'the approach start');
  assert.equal(onDockApproach(nearDock({ along: 300, across: 140 }), P), true);
  assert.equal(onDockApproach(nearDock({ along: 300, across: 160 }), P), false);
  assert.equal(onDockApproach(nearDock({ along: -5 }), P), false, 'past the dock');
  assert.equal(onDockApproach(nearDock({ along: DOCK_TUNING.approachDist + DOCK_TUNING.joinMargin + 1 }), P), false);
  assert.equal(nearestDock({ x: -500, z: 2000 }, PADS)?.landmarkId, 'liberty');
  assert.equal(nearestDock({ x: 0, z: 0 }, []), null);
});

test('approach heading: bow in, straight in; alongside, from the nearer end of the quay, 10° off it from the sea side', () => {
  assert.deepEqual(approachHeadings(P), [P.dockHeading], 'bow in (the landmark ahead): one approach, straight in');
  assert.equal(approachHeading(P, { x: -2000, z: 5000 }), P.dockHeading);
  /** @type {ShipDock} */
  const eastLand = { landmarkId: 'bigben', pos: { x: 250, z: 0 }, dockPos: { x: 0, z: 0 }, dockHeading: 0 };
  const [north, south] = approachHeadings(eastLand).map((h) => h / DEG);
  assert.ok(Math.abs((north ?? 0) - 10) < 1e-9, 'land to starboard: sailing north, turned 10° toward it (from the south-west)');
  assert.ok(Math.abs((south ?? 0) - 170) < 1e-9, 'or sailing south, turned 10° toward it (from the north-west)');
  assert.ok(Math.abs(approachHeading(eastLand, { x: -500, z: -800 }) - 10 * DEG) < 1e-9, 'a ship to the south comes in northward');
  assert.ok(Math.abs(approachHeading(eastLand, { x: -500, z: 800 }) - 170 * DEG) < 1e-9, 'a ship to the north comes in southward');
  /** @type {ShipDock} */
  const westLand = { ...eastLand, pos: { x: -250, z: 0 } };
  assert.ok(Math.abs(approachHeading(westLand, { x: 500, z: -800 }) + 10 * DEG) < 1e-9, 'land to port: from the south-east');
  for (const from of [{ x: -500, z: -800 }, { x: -500, z: 800 }]) {
    const a = dockApproachStart(eastLand, from);
    assert.ok(a.x < 0 && Math.sign(a.z) === Math.sign(from.z), `the approach starts out to sea, on the ship's side (${a.x.toFixed(0)}, ${a.z.toFixed(0)})`);
    assert.ok(Math.abs(Math.hypot(a.x, a.z) - DOCK_TUNING.approachDist) < 1e-9);
    // Lined up on that approach, a ship meets the berth 10° off the quay's line: a soft contact either way.
    const s = at(a.x * 0.05, a.z * 0.05, approachHeading(eastLand, from), 2);
    assert.equal(dockedAt(s, eastLand), true);
  }
  assert.equal(dockedAt(at(0, -10, 0.5 * Math.PI, 1), eastLand), false, 'broadside on: not docked');
  assert.equal(dockedAt(at(0, -10, Math.PI, 1), P), false, 'bow in, backwards: not docked');
});

/** @type {Array<{ name: string; s: ShipState; want: { x: number; z: number } }>} */
const ARROW_CASES = [
  { name: 'far out at sea: the approach start', s: at(-4000, -3000, 0), want: A },
  { name: 'past the dock, beside it: the approach start (go round)', s: nearDock({ along: -R - 10, across: 200 }), want: A },
  { name: 'on the approach: the line, leadDist ahead', s: nearDock({ along: 350, across: 60 }), want: { x: P.dockPos.x - 250, z: P.dockPos.z } },
  { name: 'on the approach, facing away: still the line ahead', s: nearDock({ along: 350, offDeg: 180 }), want: { x: P.dockPos.x - 250, z: P.dockPos.z } },
  { name: 'the last leadDist: the dock', s: nearDock({ along: 80, across: 10 }), want: P.dockPos },
  { name: 'in the berth: the dock', s: nearDock({ along: -10 }), want: P.dockPos },
];
for (const c of ARROW_CASES) {
  test(`arrow (ship): ${c.name}`, () => {
    const got = dockArrowTarget(c.s, P);
    assert.ok(Math.hypot(got.x - c.want.x, got.z - c.want.z) < 1e-6, `(${got.x.toFixed(1)}, ${got.z.toFixed(1)})`);
    const viaMission = shipArrowTarget(TO_P, c.s);
    assert.deepEqual([viaMission.x, viaMission.z], [got.x, got.z], 'the mission arrow target is the target dock\'s');
    assert.equal(missionArrow(TO_P, c.s, shipArrowTarget), arrow(c.s, got), 'missionArrow takes the ship\'s target');
  });
}

test('arrow (ship): free sail has none, the other target points at its own dock', () => {
  assert.equal(missionArrow(null, at(-4000, 0, 0), shipArrowTarget), null);
  const s = at(-4000, 1500, 0);
  const t = shipArrowTarget(TO_OTHER, s);
  const other = dockApproachStart(/** @type {ShipDock} */ (PADS[1]), { x: -5000, z: 3000 });
  assert.deepEqual([t.x, t.z], [other.x, other.z]);
});

test('target choice: pickTarget over the ship pads\' landmarks, one stamp per landmark across vehicles', () => {
  const order = PADS.map((p) => p.landmarkId);
  assert.equal(pickTarget([], order), 'sydney');
  assert.equal(pickTarget(['eiffel', 'taipei101'], order), 'sydney', 'airplane-only stamps do not count');
  assert.equal(pickTarget(['sydney'], order), 'liberty', 'a sydney stamp from the plane counts for the ship too');
});

// ---- docking contact -------------------------------------------------------------------

/** @type {Array<{ name: string; s: ShipState; input: ControlInput; want: 'soft' | 'hard' | null }>} */
const CONTACT_CASES = [
  { name: 'slow and lined up', s: nearDock({ along: R + 0.01, speed: 2 }), input: helm(2 / TUNING.vMax, 0), want: 'soft' },
  { name: 'at the soft speed limit', s: nearDock({ along: R + 0.02, speed: DOCK_TUNING.softSpeedMax }), input: helm(DOCK_TUNING.softSpeedMax / TUNING.vMax, 0), want: 'soft' },
  { name: 'a little off the dock heading', s: nearDock({ along: R + 0.01, offDeg: DOCK_TUNING.softAngleDeg - 2, speed: 2 }), input: helm(2 / TUNING.vMax, 0), want: 'soft' },
  { name: 'too fast', s: nearDock({ along: R + 0.01, speed: 6 }), input: helm(6 / TUNING.vMax, 0), want: 'hard' },
  { name: 'at full speed', s: nearDock({ along: R + 0.01, speed: TUNING.vMax }), input: helm(1, 0), want: 'hard' },
  { name: 'slow but at a steep angle', s: nearDock({ along: R + 0.01, offDeg: 45, speed: 2 }), input: helm(2 / TUNING.vMax, 0), want: 'hard' },
  { name: 'still outside the berth', s: nearDock({ along: R + 20, speed: 2 }), input: helm(2 / TUNING.vMax, 0), want: null },
  { name: 'already inside the berth', s: nearDock({ along: R - 5, speed: 2 }), input: helm(2 / TUNING.vMax, 0), want: null },
];
for (const c of CONTACT_CASES) {
  test(`docking contact: ${c.name} → ${c.want ?? 'no contact'}`, () => {
    const out = SHIP.step(c.s, c.input, CTX);
    if (c.want === 'soft') {
      assert.deepEqual(out.events, [{ type: 'docked', at: 'sydney' }]);
      assert.equal(dockedAt(out.state, P), true);
    } else if (c.want === 'hard') {
      assert.deepEqual(out.events, [{ type: 'bump', reason: 'dock' }]);
      assert.deepEqual([out.state.pos.x, out.state.pos.z], [c.s.pos.x, c.s.pos.z], 'stops where it was, outside the berth');
      assert.equal(out.state.speed, 0);
    } else {
      assert.deepEqual(out.events, []);
    }
    const contact = berthContact(c.s, out.state, PADS);
    if (c.want === 'hard') assert.equal(contact, null, 'the bumped state never entered the berth');
  });
}

test('docking contact: sailing on through the berth into the shore is a shore bump', () => {
  // Bow-in, the ship already in the berth, its bow 2 cm off the shore.
  const s = nearDock({ along: -19.98, speed: 3 });
  const out = SHIP.step(s, helm(0.2, 0), CTX);
  assert.deepEqual(out.events, [{ type: 'bump', reason: 'shore' }]);
});

// ---- bump and reset by checkpoint (sim, co-pilot and reset together) -----------------

test('hard dock: bump → co-pilot back to slowDown, ship at the approach start, facing the dock, stopped (go around)', () => {
  const s = nearDock({ along: R + 0.01, speed: 6, throttle: 0.4 });
  const flight = stepFlight(SHIP, s, copilotAt('dock'), helm(0.4, 0.3), CTX, TO_P);
  assert.equal(flight.bumped, true);
  assert.deepEqual(flight.events, [{ type: 'bump', reason: 'dock' }]);
  assert.equal(stepId(flight.copilot), 'slowDown');
  assert.equal(bumpCheckpoint(flight.copilot, SCRIPT), 'dock-approach');
  assert.deepEqual(flight.lines.map((l) => l.key), ['cp_ship_slowDown']);
  const r = /** @type {ShipState} */ (flight.state);
  assert.ok(Math.hypot(r.pos.x - A.x, r.pos.z - A.z) < 1e-9, 'at the approach start');
  assert.equal(r.heading, P.dockHeading);
  assert.deepEqual([r.speed, r.throttle, r.rudder, r.pitch, r.bank], [0, 0, 0, 0, 0]);
  assert.equal(r.pos.y, WATER_LEVEL);
  assert.equal(r.tick, s.tick + 1, 'the tick carries on');
  assert.equal(flight.input, NEUTRAL_INPUT, 'the held input is let go');
});

test('shore bump on a docking step resets at the approach start of the mission\'s target dock, even when another dock is nearer', () => {
  const s = nearDock({ along: 60, across: 0, offDeg: 90, speed: 0 });
  const nearLiberty = { ...s, pos: { x: -30, y: WATER_LEVEL, z: 2900 } };
  const r = SHIP.resetAfterBump(nearLiberty, 'dock-approach', COAST, TO_P);
  assert.ok(Math.hypot(r.pos.x - A.x, r.pos.z - A.z) < 1e-9, 'sydney\'s approach start: the target, not the nearest dock');
  assert.equal(r.heading, P.dockHeading, 'facing in');
  const toLiberty = SHIP.resetAfterBump({ ...s, pos: { x: -30, y: WATER_LEVEL, z: 100 } }, 'dock-approach', COAST, TO_OTHER);
  const libertyStart = dockApproachStart(/** @type {ShipDock} */ (PADS[1]), { x: -5000, z: 3000 });
  assert.ok(Math.hypot(toLiberty.pos.x - libertyStart.x, toLiberty.pos.z - libertyStart.z) < 1e-9, 'liberty\'s approach start when liberty is the target');
  // No target dock (no mission, or a landmark the ship does not visit): the nearest dock.
  for (const m of [null, NOT_A_PAD, undefined]) {
    const n = SHIP.resetAfterBump(nearLiberty, 'dock-approach', COAST, m);
    assert.ok(Math.hypot(n.pos.x - libertyStart.x, n.pos.z - libertyStart.z) < 1e-9, `no target dock (${m?.target ?? m}): the nearest dock`);
  }
  for (const id of DOCKING_IDS) {
    const out = copilotStep(copilotAt(id), SCRIPT, s, NEUTRAL_INPUT, [{ type: 'bump', reason: 'shore' }], TO_P);
    assert.equal(stepId(out.copilot), 'slowDown', `${id} → slowDown`);
  }
});

test('a bump on an undock or cruise step keeps the step and resets in place (checkpoint none)', () => {
  /** @type {SimEvent[]} */
  const events = [{ type: 'bump', reason: 'shore' }];
  for (const id of ['castOff', 'leaveHarbor', 'turnToTarget', 'sailToTarget']) {
    const out = copilotStep(copilotAt(id), SCRIPT, at(-3000, 0, 0), NEUTRAL_INPUT, events, TO_P);
    assert.equal(stepId(out.copilot), id);
    assert.equal(bumpCheckpoint(out.copilot, SCRIPT), 'none');
  }
  // A hard dock while still sailing (no docking step yet) is a bump in place, not a teleport.
  const s = nearDock({ along: R + 0.01, speed: 8 });
  const flight = stepFlight(SHIP, s, copilotAt('sailToTarget'), helm(0.5, 0), CTX, TO_P);
  assert.equal(flight.bumped, true);
  assert.equal(stepId(flight.copilot), 'sailToTarget');
  assert.ok(Math.hypot(flight.state.pos.x - s.pos.x, flight.state.pos.z - s.pos.z) < 500, 'stays near the dock');
});

test('reset: the home checkpoints still go to the harbor spawn, none stays near', () => {
  const s = at(-3000, 0, 0, 8);
  const home = SHIP.resetAfterBump(s, 'runway-start', WORLD);
  assert.deepEqual(home.pos, HARBOR_SPAWN.pos);
  const none = SHIP.resetAfterBump(s, 'none', COAST);
  assert.ok(Math.hypot(none.pos.x - s.pos.x, none.pos.z - s.pos.z) < 500);
  const noDocks = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (createShip([]));
  assert.deepEqual(noDocks.resetAfterBump(s, 'dock-approach', WORLD).pos, HARBOR_SPAWN.pos, 'no docks at all: home');
});

// ---- no failure --------------------------------------------------------------------------

test('no failure: random states, inputs and events never end, skip or wrongly rewind the script', () => {
  const rand = rng(70);
  const missions = [TO_P, TO_OTHER, NOT_A_PAD, null];
  /** @type {readonly SimEvent[][]} */
  const eventSets = [[], [], [{ type: 'bump', reason: 'shore' }], [{ type: 'bump', reason: 'dock' }], [{ type: 'docked', at: 'sydney' }]];
  for (let k = 0; k < 2000; k++) {
    const fromIndex = Math.floor(rand() * MISSION_IDS.length);
    const from = MISSION_IDS[fromIndex] ?? 'castOff';
    const near = rand() < 0.5;
    const s = near
      ? nearDock({ along: -100 + 800 * rand(), across: -300 + 600 * rand(), offDeg: 360 * rand(), speed: TUNING.vMax * rand(), throttle: rand() })
      : at(-11000 + 11000 * rand(), -11000 + 22000 * rand(), 2 * Math.PI * rand(), TUNING.vMax * rand(), rand());
    const m = missions[Math.floor(rand() * missions.length)] ?? null;
    const events = eventSets[Math.floor(rand() * eventSets.length)] ?? [];
    const input = helm(rand() * 1.2 - 0.1, rand() * 2.4 - 1.2);
    const out = copilotStep(copilotAt(from), SCRIPT, s, input, events, m);
    const to = out.copilot.stepIndex;
    const ok = to === fromIndex || to === fromIndex + 1
      || (to < fromIndex && ['slowDown', 'lineUp'].includes(stepId(out.copilot)));
    assert.ok(ok, `${from} → ${stepId(out.copilot)}`);
    if (stepId(out.copilot) === 'end') assert.equal(from, 'stop', 'only stopping at the dock finishes the script');
    if (m === null && fromIndex >= indexOf('turnToTarget')) assert.ok(to <= fromIndex, 'no mission: the sail and dock steps never advance');
    for (const l of out.lines) assert.ok(Object.hasOwn(EN, l.key), l.key);
  }
});

test('no failure: random helm on the fake coast for 20 simulated minutes: every tick moves one step on, stays, or goes round', () => {
  for (const seed of [1, 2, 3]) {
    const rand = rng(seed + 700);
    let s = at(-2000, 1500, 0);
    let cs = createCopilot('mission', s.tick);
    let input = helm(0, 0);
    for (let i = 0; i < (20 * 60) / DT && stepId(cs) !== 'end'; i++) {
      if (i % 180 === 0) input = helm(rand(), rand() * 2 - 1);
      const flight = stepFlight(SHIP, s, cs, input, CTX, TO_P);
      const from = cs.stepIndex;
      s = /** @type {ShipState} */ (flight.state);
      cs = flight.copilot;
      const to = cs.stepIndex;
      assert.ok(to === from || to === from + 1 || (to < from && ['slowDown', 'lineUp'].includes(stepId(cs))), `seed ${seed} at ${i}: ${MISSION_IDS[from]} → ${stepId(cs)}`);
      if (stepId(cs) === 'end') assert.equal(dockedAt(s, P), true, 'finished only when docked at the target');
      assert.ok(Number.isFinite(s.pos.x) && Number.isFinite(s.pos.z) && Number.isFinite(s.heading));
    }
  }
});

// ---- gauges --------------------------------------------------------------------------------

/** @type {Array<{ phase: import('../types/contracts.js').Phase; speed: number; zone: string }>} */
const GAUGE_CASES = [
  { phase: 'takeoff', speed: 0, zone: 'green' },
  { phase: 'takeoff', speed: SHIP_GAUGE_TUNING.harborGreen, zone: 'green' },
  { phase: 'takeoff', speed: SHIP_GAUGE_TUNING.harborGreen + 0.1, zone: 'yellow' },
  { phase: 'takeoff', speed: SHIP_GAUGE_TUNING.harborYellow, zone: 'yellow' },
  { phase: 'takeoff', speed: SHIP_GAUGE_TUNING.harborYellow + 0.1, zone: 'red' },
  { phase: 'cruise', speed: TUNING.vMax, zone: 'green' },
  { phase: 'cruise', speed: 0, zone: 'green' },
  { phase: 'landing', speed: DOCK_TUNING.softSpeedMax, zone: 'green' },
  { phase: 'landing', speed: DOCK_TUNING.softSpeedMax + 0.1, zone: 'yellow' },
  { phase: 'landing', speed: SHIP_GAUGE_TUNING.dockYellow, zone: 'yellow' },
  { phase: 'landing', speed: SHIP_GAUGE_TUNING.dockYellow + 0.1, zone: 'red' },
  { phase: 'done', speed: 10, zone: 'green' },
];
for (const c of GAUGE_CASES) {
  test(`gauges: ${c.phase} at ${c.speed} m/s is ${c.zone}`, () => {
    const g = SHIP.gauges(at(-3000, 0, 0, c.speed), c.phase);
    assert.deepEqual(g.map((r) => [r.kind, r.value, r.max, r.zone]), [['speed', c.speed, TUNING.vMax, c.zone], ['altitude', 0, 1, 'green']]);
  });
}

test('gauges: green on the docking steps is exactly a soft dock\'s speed', () => {
  assert.equal(SHIP.gauges(at(0, 0, 0, DOCK_TUNING.softSpeedMax), 'landing')[0]?.zone, 'green');
  assert.ok(SHIP_GAUGE_TUNING.dockYellow > DOCK_TUNING.softSpeedMax);
});
