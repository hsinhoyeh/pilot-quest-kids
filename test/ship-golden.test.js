// Full ship mission golden test (#72, ship slice 6): in Node, the seeded scripted child
// (test/support/ship-child.js, the one the docking flight test sails with) sails a whole ship
// mission from the harbor start: undock, sail, dock softly at the target's ship pad, stamp.
// The loop is the composition root's step order (main.js run): stepFlight, then stepMission,
// then on an award saveStamp, and the flight ends once flightOver says the ship has stopped
// after the stamp. The child reads only the co-pilot's step and the HUD arrow
// (missionArrow(mission, state, shipArrowTarget), what main.js draws); the target comes from
// the app's own pickTarget over the stored stamps, so every ship pad is reached as a target by
// what the save already holds, not by setting the mission by hand.
//
// The stamp rule (#80 judgment, N1): `docked{at}` fires on every soft berth entry at any ship
// pad, so the award is only for `at` equal to the mission's target, once per flight; a
// non-target dock, free sail and a second entry at the target award nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { saveStamp } from '../js/app/stamp.js';
import { createStorage, loadSave } from '../js/app/storage.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { arrow, createMission, missionArrow, pickTarget, stampAward } from '../js/core/mission.js';
import { SAVE_KEY } from '../js/core/save.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { LANDING_TUNING } from '../js/vehicles/airplane/guidance.js';
import { SHIP, SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { DOCK_TUNING, dockApproachStart, dockArrowTarget, dockedAt, approachHeading } from '../js/vehicles/ship/docking.js';
import { DOCKING_TUNING } from '../js/vehicles/ship/guidance.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { scriptedChild } from './support/ship-child.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {(typeof SHIP_PADS)[number]} Pad */

const CTX = { world: WORLD, dt: DT };
const MAX_S = 600; // "within 10 simulated minutes"
const MISSION_IDS = SHIP.guidance.mission.map((s) => s.id);

/** A Storage-shaped Map standing in for the page's localStorage, counting writes to the save. */
function memoryBacking() {
  /** @type {Map<string, string>} */
  const m = new Map();
  const backing = {
    map: m,
    saveWrites: 0,
    getItem: (/** @type {string} */ k) => m.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { if (k === SAVE_KEY) backing.saveWrites++; m.set(k, v); },
  };
  return backing;
}

/**
 * A save that already holds `stamps` (an earlier flight's, by any vehicle).
 * @param {readonly string[]} stamps
 */
function backingWith(stamps) {
  const b = memoryBacking();
  b.map.set(SAVE_KEY, JSON.stringify({ v: 1, lang: null, stamps }));
  return b;
}

/**
 * Sails one ship mission the way main.js runs it: the target picked from the stored stamps,
 * the scripted child at the helm, until the ship has stopped after the stamp (flightOver).
 * @param {number} seed
 * @param {ReturnType<typeof memoryBacking>} backing
 */
function sailMission(seed, backing) {
  const port = createStorage(backing);
  const child = scriptedChild(seed);
  /** @type {BaseVehicleState} */
  let state = SHIP.spawn(HARBOR_SPAWN);
  /** @type {MissionState | null} */
  let mission = createMission(pickTarget(loadSave(port).save.stamps, SHIP_ORDER));
  const target = mission.target;
  let copilot = createCopilot('mission', state.tick);
  const stepId = () => SHIP.guidance.mission[copilot.stepIndex]?.id ?? 'end';
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const awards = [];
  const visited = [stepId()];
  let bumps = 0;
  let over = false;
  let i = 0;
  for (; i < MAX_S / DT && !over; i++) {
    const input = child(stepId(), missionArrow(mission, state, shipArrowTarget));
    const flight = stepFlight(SHIP, state, copilot, input, CTX, mission);
    state = flight.state;
    copilot = flight.copilot;
    events.push(...flight.events);
    if (flight.bumped) bumps++;
    const m = stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.award !== null) { awards.push(m.award); saveStamp(port, m.award); }
    if (awards.length > 0 && flightOver(SHIP, state)) over = true;
    if (visited[visited.length - 1] !== stepId()) visited.push(stepId());
  }
  return { target, state, mission, copilot, events, awards, visited, bumps, over, seconds: i * DT, port };
}

// ---- the golden mission: every ship pad as the target, seeds 1 to 3 ------------------------

for (const [k, pad] of SHIP_PADS.entries()) {
  for (const seed of [1, 2, 3]) {
    test(`ship golden: harbor → undock → sail → dock at ${pad.landmarkId} → stamp, by the arrow and the prompts: seed ${seed}`, () => {
      // The ship landmarks before this one are already stamped, so the app's pickTarget picks this pad.
      const before = SHIP_ORDER.slice(0, k);
      const backing = backingWith(before);
      const run = sailMission(seed, backing);
      assert.equal(run.target, pad.landmarkId, 'pickTarget picked this pad from the stored stamps');
      assert.deepEqual(run.visited.slice(0, 2), ['castOff', 'leaveHarbor'], 'undocked first');
      assert.deepEqual(run.visited, [...MISSION_IDS, 'end'], 'every step in order, then finished');
      assert.equal(run.bumps, 0, 'no bump on the way or at the dock');
      assert.deepEqual(run.events, [{ type: 'docked', at: pad.landmarkId }], 'one soft dock, at the target');
      assert.deepEqual(run.awards, [pad.landmarkId], 'the target stamped once');
      assert.equal(run.mission?.awarded, pad.landmarkId);
      assert.equal(run.over, true, 'the flight is over: stopped after the stamp');
      assert.ok(run.seconds < MAX_S, `within 10 simulated minutes (${run.seconds.toFixed(0)} s)`);
      assert.equal(dockedAt(run.state, pad), true, 'stopped in the target berth, lined up');
      assert.ok(run.state.speed <= DOCKING_TUNING.stopSpeed);
      // Saved through the storage port (addStamp → writeSave), once, and still there after a reload.
      assert.equal(backing.saveWrites, 1, 'one write of the save');
      const stored = backing.map.get(SAVE_KEY);
      assert.ok(stored, 'the save was written');
      assert.deepEqual(JSON.parse(stored).stamps, [...before, pad.landmarkId]);
      assert.deepEqual(loadSave(createStorage(backing)).save.stamps, [...before, pad.landmarkId], 'a fresh load (a reload) still has it');
    });
  }
}

test('ship golden: the same seed sails the same mission, bit for bit; seeds differ', () => {
  const a = sailMission(1, memoryBacking());
  const b = sailMission(1, memoryBacking());
  assert.deepEqual(b.state, a.state);
  assert.equal(b.seconds, a.seconds);
  assert.notEqual(sailMission(2, memoryBacking()).seconds, a.seconds);
});

test('ship golden: one stamp per landmark across vehicles: an airplane stamp is kept, and the ship moves on past it', () => {
  // The airplane already stamped Sydney (its inland pad): the ship offers the next coastal landmark.
  const backing = backingWith(['taipei101', 'sydney']);
  const run = sailMission(2, backing);
  const next = SHIP_ORDER.find((id) => id !== 'sydney' && id !== 'taipei101');
  assert.equal(run.target, next);
  assert.deepEqual(run.awards, [next]);
  assert.deepEqual(loadSave(createStorage(backing)).save.stamps, ['taipei101', 'sydney', next], 'nothing dropped, no duplicate');
});

test('ship golden: a second mission stamps the next ship landmark and keeps the first', () => {
  const backing = memoryBacking();
  sailMission(3, backing);
  const second = sailMission(3, backing);
  assert.deepEqual(second.awards, [SHIP_ORDER[1]]);
  assert.deepEqual(loadSave(createStorage(backing)).save.stamps, [SHIP_ORDER[0], SHIP_ORDER[1]]);
});

// ---- the stamp rule: only the target, only once, never in free sail ------------------------

/**
 * Creeps a ship into `pad`'s berth from its approach start, the way the child does on the
 * dock step (creep throttle, rudder by the bearing to the dock), running the app's step order
 * with `mission` and `copilot`. Returns every event, every award and the save writes.
 * @param {Pad} pad
 * @param {MissionState | null} mission
 * @param {CopilotState} copilot
 * @param {ReturnType<typeof memoryBacking>} backing
 * @param {ShipState} [from] where to start (the approach start, facing in, by default)
 */
function creepInto(pad, mission, copilot, backing, from) {
  const port = createStorage(backing);
  const child = scriptedChild(1);
  const side = { x: pad.dockPos.x - 2000, z: pad.dockPos.z - 2000 };
  const start = dockApproachStart(pad, side);
  /** @type {BaseVehicleState} */
  let state = from ?? { ...SHIP.spawn(HARBOR_SPAWN), pos: { x: start.x, y: 0, z: start.z }, heading: approachHeading(pad, side) };
  let cs = copilot;
  let m = mission;
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const awards = [];
  for (let i = 0; i < 400 / DT && !events.some((e) => e.type === 'docked'); i++) {
    const input = child('dock', arrow(state, dockArrowTarget(state, pad)));
    const flight = stepFlight(SHIP, state, cs, input, CTX, m);
    state = flight.state;
    cs = flight.copilot;
    events.push(...flight.events);
    const out = stepMission(m, state, flight.events);
    m = out.mission;
    if (out.award !== null) { awards.push(out.award); saveStamp(port, out.award); }
  }
  return { state: /** @type {ShipState} */ (state), copilot: cs, mission: m, events, awards };
}

test('stamp rule: free sail docking softly at a ship pad gives a docked event and no stamp', () => {
  const backing = memoryBacking();
  const pad = /** @type {Pad} */ (SHIP_PADS[0]);
  const run = creepInto(pad, null, createCopilot('free', 0), backing);
  assert.deepEqual(run.events, [{ type: 'docked', at: pad.landmarkId }], 'the ship really docked');
  assert.deepEqual(run.awards, [], 'free sail: no stamp');
  assert.equal(run.mission, null);
  assert.equal(backing.saveWrites, 0, 'nothing written');
});

test('stamp rule: a soft dock at a pad that is not the mission target gives no stamp', () => {
  const backing = memoryBacking();
  const target = /** @type {LandmarkId} */ (SHIP_ORDER[2]);
  const other = /** @type {Pad} */ (SHIP_PADS[1]);
  assert.notEqual(other.landmarkId, target);
  const cs = { ...createCopilot('mission', 0), stepIndex: MISSION_IDS.indexOf('sailToTarget') };
  const run = creepInto(other, createMission(target), cs, backing);
  assert.deepEqual(run.events, [{ type: 'docked', at: other.landmarkId }], 'docked at the other pad');
  assert.deepEqual(run.awards, [], 'not the target: no stamp');
  assert.equal(run.mission?.awarded, null, 'the mission still waits for its target');
  assert.equal(backing.saveWrites, 0);
});

test('stamp rule: docking at the target again (back at the approach start after a bump) gives no second stamp', () => {
  const backing = memoryBacking();
  const pad = /** @type {Pad} */ (SHIP_PADS[3]);
  const cs = { ...createCopilot('mission', 0), stepIndex: MISSION_IDS.indexOf('dock') };
  const first = creepInto(pad, createMission(pad.landmarkId), cs, backing);
  assert.deepEqual(first.awards, [pad.landmarkId], 'the first soft dock at the target stamps');
  // The ship leaves the berth: a bump on the docking steps resets at the target's approach
  // start (checkpoint dock-approach, the app's own reset), and the child creeps in again.
  const out = SHIP.resetAfterBump(first.state, 'dock-approach', WORLD, first.mission);
  assert.ok(Math.hypot(out.pos.x - pad.dockPos.x, out.pos.z - pad.dockPos.z) > DOCK_TUNING.berthRadius, 'out of the berth');
  const again = creepInto(pad, first.mission, first.copilot, backing, out);
  assert.deepEqual(again.events, [{ type: 'docked', at: pad.landmarkId }], 'a second soft dock at the target');
  assert.deepEqual(again.awards, [], 'awarded once per flight');
  assert.equal(backing.saveWrites, 1, 'the save written once');
  assert.deepEqual(loadSave(createStorage(backing)).save.stamps, [pad.landmarkId]);
});

test('stamp rule: stampAward and stepMission on docked events', () => {
  const ship = /** @type {BaseVehicleState} */ (SHIP.spawn(HARBOR_SPAWN));
  const m = createMission('bigben');
  /** @param {LandmarkId} at */
  const docked = (at) => [/** @type {SimEvent} */ ({ type: 'docked', at })];
  assert.equal(stampAward(m, docked('bigben')), 'bigben', 'docked at the target: the target');
  assert.equal(stampAward(m, docked('liberty')), null, 'another pad');
  assert.equal(stampAward(m, []), null, 'no dock');
  assert.equal(stampAward(null, docked('bigben')), null, 'free sail');
  assert.equal(stampAward({ ...m, awarded: 'bigben' }, docked('bigben')), null, 'awarded once');
  // Two docked{target} events, a step apart: one stamp.
  const one = stepMission(m, ship, docked('bigben'));
  assert.equal(one.award, 'bigben');
  assert.equal(one.mission?.awarded, 'bigben');
  assert.equal(stepMission(one.mission, ship, docked('bigben')).award, null);
  assert.deepEqual(stepMission(null, ship, docked('bigben')), { mission: null, flyby: null, award: null });
  // The ship never flies by: no fly-by celebration on a ship mission.
  assert.equal(one.flyby, null);
});

test('stamp rule: the airplane\'s award is unchanged (a touchdown after a fly-by, never a docked event)', () => {
  const flown = { ...createMission('sydney'), flownBy: true, heading: /** @type {const} */ ('home') };
  assert.equal(stampAward(flown, [{ type: 'touchdown', soft: true }]), 'sydney');
  assert.equal(stampAward(createMission('sydney'), [{ type: 'touchdown', soft: true }]), null, 'no fly-by, no stamp');
});

// ---- the end of the flight ------------------------------------------------------------------

test('flightOver: the ship is over once stopped (≤ the stop step\'s speed); the airplane on the ground at its stop speed', () => {
  const ship = /** @type {BaseVehicleState} */ (SHIP.spawn(HARBOR_SPAWN));
  assert.equal(flightOver(SHIP, { ...ship, speed: 0 }), true);
  assert.equal(flightOver(SHIP, { ...ship, speed: DOCKING_TUNING.stopSpeed }), true);
  assert.equal(flightOver(SHIP, { ...ship, speed: DOCKING_TUNING.stopSpeed + 0.1 }), false, 'still gliding into the berth');
  assert.equal(flightOver(SHIP, { ...ship, speed: DOCK_TUNING.softSpeedMax }), false, 'docking speed is not stopped');
  const plane = /** @type {BaseVehicleState} */ (AIRPLANE.spawn(HOME_RUNWAY_START));
  assert.equal(flightOver(AIRPLANE, { ...plane, onGround: true, speed: LANDING_TUNING.stopSpeed }), true);
  assert.equal(flightOver(AIRPLANE, { ...plane, onGround: true, speed: LANDING_TUNING.stopSpeed + 1 }), false);
  assert.equal(flightOver(AIRPLANE, { ...plane, onGround: false, speed: 0 }), false, 'in the air is never over');
});
