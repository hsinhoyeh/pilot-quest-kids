// Ship guidance against the real world and the real ship pads (#70): every dock's approach is
// open water, the dock-approach reset is afloat, and a scripted child who does only what the
// co-pilot's prompt says and steers only by the HUD arrow sails from the harbor spawn and docks
// softly at each of the four ship pads (js/world/ship-pads.js, #69), for seeds 1 to 3. The
// flight runs through stepFlight, the app's own step (vehicle, co-pilot, bump reset), with the
// mission the app makes (createMission(pickTarget(stamps, SHIP_ORDER))). No mission-state
// workaround: the child never reads the target, the docks or the mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP, SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { TUNING, hullPoints } from '../js/vehicles/ship/dynamics.js';
import { DOCK_TUNING, approachHeading, approachHeadings, dockApproachStart, dockedAt, inBerth } from '../js/vehicles/ship/docking.js';
import { createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createMission, missionArrow, pickTarget } from '../js/core/mission.js';
import { stepFlight } from '../js/app/flight.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, WORLD } from '../js/world/terrain.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const ship = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (SHIP);
const SCRIPT = ship.guidance;
const MISSION_IDS = SCRIPT.mission.map((s) => s.id);

/** @param {CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';

/**
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {boolean} every hull point is on water
 */
const afloat = (x, z, heading) => hullPoints(x, z, heading).every(([px, pz]) => WORLD.isWater(px, pz));

// ---- the real docks --------------------------------------------------------------------

test('real docks: the ship offers the coastal four, in the ship pads\' order', () => {
  assert.deepEqual(SHIP_ORDER, SHIP_PADS.map((p) => p.landmarkId));
  assert.deepEqual([...SHIP_ORDER].sort(), ['bigben', 'liberty', 'sydney', 'taipei101']);
  // The app's choice: the first ship landmark without a stamp, one stamp per landmark across vehicles.
  assert.equal(pickTarget([], SHIP_ORDER), SHIP_ORDER[0]);
  assert.equal(pickTarget([/** @type {string} */ (SHIP_ORDER[0]), 'eiffel'], SHIP_ORDER), SHIP_ORDER[1]);
});

for (const pad of SHIP_PADS) {
  for (const h of approachHeadings(pad)) {
    const from = `the ${Math.cos(h) > 0 ? 'south' : 'north'}`;
    /** A point far out on this approach's side, to pick it with. */
    const side = { x: pad.dockPos.x - Math.sin(h) * 2000, z: pad.dockPos.z - Math.cos(h) * 2000 };

    test(`real dock ${pad.landmarkId}, from ${from}: the whole approach is open water, lined up on it, and the berth too`, () => {
      assert.equal(approachHeading(pad, side), h);
      const start = dockApproachStart(pad, side);
      for (let d = 0; d <= DOCK_TUNING.approachDist; d += 10) {
        const x = start.x + Math.sin(h) * d;
        const z = start.z + Math.cos(h) * d;
        assert.ok(afloat(x, z, h), `hull afloat ${(DOCK_TUNING.approachDist - d).toFixed(0)} m before the dock`);
      }
      assert.ok(afloat(pad.dockPos.x, pad.dockPos.z, pad.dockHeading), 'moored at the dock heading, afloat');
      assert.ok(afloat(pad.dockPos.x, pad.dockPos.z, h), 'at the dock on the approach heading, afloat');
    });

    test(`real dock ${pad.landmarkId}, from ${from}: the approach line passes no other dock's berth`, () => {
      for (const other of SHIP_PADS) {
        if (other === pad) continue;
        for (let d = 0; d <= DOCK_TUNING.approachDist + DOCK_TUNING.joinMargin; d += 5) {
          const x = pad.dockPos.x - Math.sin(h) * d;
          const z = pad.dockPos.z - Math.cos(h) * d;
          const gap = Math.hypot(x - other.dockPos.x, z - other.dockPos.z);
          assert.ok(gap > DOCK_TUNING.berthRadius + 2 * TUNING.halfBeam, `${d} m out: ${gap.toFixed(0)} m from ${other.landmarkId}'s dock`);
        }
      }
    });

    test(`real dock ${pad.landmarkId}, from ${from}: a dock-approach reset is afloat at the approach start, facing in, with sea ahead`, () => {
      const near = { x: pad.dockPos.x - Math.sin(h) * 40, z: pad.dockPos.z - Math.cos(h) * 40 };
      const s = { ...ship.spawn(HARBOR_SPAWN), pos: { x: near.x, y: 0, z: near.z }, speed: 5, throttle: 0.5, tick: 7 };
      const r = ship.resetAfterBump(s, 'dock-approach', WORLD);
      const start = dockApproachStart(pad, side);
      assert.ok(Math.hypot(r.pos.x - start.x, r.pos.z - start.z) < 1e-9, 'the approach start on the side it bumped');
      assert.equal(r.heading, h);
      assert.deepEqual([r.speed, r.throttle, r.rudder, r.tick], [0, 0, 0, 7]);
      assert.ok(afloat(r.pos.x, r.pos.z, r.heading));
      // Full ahead for 5 s from there is clear of the shore.
      let t = r;
      for (let i = 0; i < 5 / DT; i++) {
        const out = ship.step(t, { ...NEUTRAL_INPUT, throttle: 1 }, CTX);
        assert.ok(out.events.every((e) => e.type !== 'bump'), `no bump at ${i}`);
        t = out.state;
      }
    });
  }
}

test('real docks: the harbor spawn is in no berth (the first step cannot dock by accident)', () => {
  for (const pad of SHIP_PADS) assert.equal(inBerth(ship.spawn(HARBOR_SPAWN), pad), false, pad.landmarkId);
});

// ---- the scripted child ------------------------------------------------------------------

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * The scripted child, seeded: how hard it pushes the throttle at sea, how much rudder it
 * gives per degree of arrow, and how slowly it comes into the dock all vary with the seed.
 * It reads only the co-pilot's current step and the HUD arrow (degrees, + = right).
 * @param {number} seed
 * @returns {(stepId: string, arrowDeg: number | null) => ControlInput}
 */
function scriptedChild(seed) {
  const rand = rng(seed);
  rand(); // MINSTD's first draw for a small seed is near 0 for every seed: skip it
  const cruise = 0.7 + 0.3 * rand();     // throttle at sea
  const gain = 1 / (20 + 15 * rand());   // rudder per degree of arrow
  const creep = 0.08 + 0.06 * rand();    // throttle into the dock (1.3 to 2.2 m/s)
  /** @param {number | null} a */
  const steer = (a) => clamp((a ?? 0) * gain, -1, 1);
  return (stepId, arrowDeg) => {
    switch (stepId) {
      case 'castOff': return { ...NEUTRAL_INPUT, throttle: 0.4 };                // "push the throttle up a little"
      case 'leaveHarbor': return { ...NEUTRAL_INPUT, throttle: 0.6 };            // "sail straight out to sea"
      case 'turnToTarget': case 'sailToTarget': return { ...NEUTRAL_INPUT, throttle: cruise, bank: steer(arrowDeg) };
      case 'slowDown': return { ...NEUTRAL_INPUT, throttle: creep, bank: steer(arrowDeg) }; // "pull the throttle down"
      case 'lineUp': case 'dock': return { ...NEUTRAL_INPUT, throttle: creep, bank: steer(arrowDeg) };
      default: return { ...NEUTRAL_INPUT, throttle: 0, bank: steer(arrowDeg) }; // "throttle down and stop"
    }
  };
}

/**
 * Sails one mission from the harbor spawn the way the app would run it.
 * @param {LandmarkId} target
 * @param {number} seed
 */
function sail(target, seed) {
  const child = scriptedChild(seed);
  let s = ship.spawn(HARBOR_SPAWN);
  let cs = createCopilot('mission', s.tick);
  const mission = createMission(target);
  /** @type {SimEvent[]} */
  const events = [];
  const visited = [stepId(cs)];
  let bumps = 0;
  /** @type {ShipState | null} */
  let dockedState = null;
  let i = 0;
  for (; i < 900 / DT && stepId(cs) !== 'end'; i++) {
    const input = child(stepId(cs), missionArrow(mission, s, shipArrowTarget));
    const flight = stepFlight(ship, s, cs, input, CTX, mission);
    s = /** @type {ShipState} */ (flight.state);
    cs = flight.copilot;
    events.push(...flight.events);
    if (flight.bumped) bumps++;
    if (flight.events.some((e) => e.type === 'docked')) dockedState = s;
    if (visited[visited.length - 1] !== stepId(cs)) visited.push(stepId(cs));
  }
  return { s, visited, events, bumps, dockedState, seconds: i * DT };
}

for (const pad of SHIP_PADS) {
  for (const seed of [1, 2, 3]) {
    test(`scripted ship: harbor → ${pad.landmarkId} by the arrow and the prompts, docks softly: seed ${seed}`, () => {
      const run = sail(pad.landmarkId, seed);
      assert.deepEqual(run.visited, [...MISSION_IDS, 'end'], 'every step in order, then finished');
      assert.equal(run.bumps, 0, 'no bump on the way or at the dock');
      assert.deepEqual(run.events, [{ type: 'docked', at: pad.landmarkId }], 'one soft dock, at the target, and nothing else');
      const d = /** @type {ShipState} */ (run.dockedState);
      assert.ok(d.speed <= DOCK_TUNING.softSpeedMax, `docked at ${d.speed.toFixed(2)} m/s`);
      assert.equal(dockedAt(run.s, pad), true, 'stopped in the berth, lined up');
      assert.ok(run.s.speed <= 0.5);
      assert.ok(run.seconds < 600, `within 10 simulated minutes (${run.seconds.toFixed(0)} s)`);
    });
  }
}

test('scripted ship: the same seed sails the same mission, bit for bit; seeds differ', () => {
  const target = /** @type {LandmarkId} */ (SHIP_ORDER[0]);
  const a = sail(target, 1);
  const b = sail(target, 1);
  const c = sail(target, 2);
  assert.deepEqual(b.s, a.s);
  assert.notDeepEqual(c.s, a.s);
});

// ---- go-around in the real world -----------------------------------------------------------

test('go-around: a child who comes in too fast bumps gently, is put back at the approach start, then docks softly', () => {
  const pad = /** @type {(typeof SHIP_PADS)[number]} */ (SHIP_PADS[1]);
  const child = scriptedChild(2);
  let s = ship.spawn(HARBOR_SPAWN);
  let cs = createCopilot('mission', s.tick);
  const mission = createMission(pad.landmarkId);
  let bumps = 0;
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const afterBump = [];
  for (let i = 0; i < 1200 / DT && stepId(cs) !== 'end'; i++) {
    let input = child(stepId(cs), missionArrow(mission, s, shipArrowTarget));
    // The first time in, once lined up, this child pushes the throttle up instead of creeping in.
    if (bumps === 0 && stepId(cs) === 'dock') input = { ...input, throttle: 0.4 };
    const flight = stepFlight(ship, s, cs, input, CTX, mission);
    events.push(...flight.events);
    if (flight.bumped) {
      bumps++;
      const start = dockApproachStart(pad, s.pos);
      assert.deepEqual(flight.events, [{ type: 'bump', reason: 'dock' }], 'a hard dock, not a shore bump');
      assert.ok(Math.hypot(flight.state.pos.x - start.x, flight.state.pos.z - start.z) < 1e-6, 'back at the approach start');
      assert.equal(flight.state.speed, 0);
      assert.equal(stepId(flight.copilot), 'slowDown', 'the co-pilot goes round from the first docking step');
    }
    s = /** @type {ShipState} */ (flight.state);
    cs = flight.copilot;
    if (bumps > 0 && afterBump[afterBump.length - 1] !== stepId(cs)) afterBump.push(stepId(cs));
  }
  assert.equal(bumps, 1, 'one hard dock');
  assert.deepEqual(afterBump, ['slowDown', 'lineUp', 'dock', 'stop', 'end'], 'round again: every docking step, then finished');
  assert.deepEqual(events.filter((e) => e.type === 'docked'), [{ type: 'docked', at: pad.landmarkId }], 'then one soft dock');
});
