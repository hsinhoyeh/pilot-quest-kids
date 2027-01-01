// #46: a bump with no checkpoint on or beside the home runway (rolling off its side edge after
// a landing, once the takeoff/landing script has finished) resets the plane ON THE GROUND at the
// runway start: level, heading down the runway, speed 0. It never lifts the plane into the air.
// Elsewhere a no-checkpoint bump still resets in place, in the air (#40, test/contact.test.js).
//
// Expected values are literals from the world's data, not read back from the code under test:
// the home runway is 45 m wide and 1,200 m long, centred on the origin and running north, its
// start is 50 m in from the south threshold (x 0, z -550), and the home field there is flat at 0 m.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission } from '../js/core/mission.js';
import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;
const RUNWAY_START = { x: 0, y: 0, z: -550 };

/**
 * A plane on the ground at (x, z), rolling at `speed` m/s on `heading`, the wheels just touched.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {number} speed
 * @returns {PlaneState}
 */
function rolling(x, z, heading, speed) {
  return { pos: { x, y: 0, z }, heading, pitch: 0, bank: 0, speed, onGround: true, tick: 9876, vs: 0, throttle: 0.4, flaps: true, gear: true };
}

/**
 * @param {PlaneState} s
 * @param {string} msg
 */
function assertOnGroundAtRunwayStart(s, msg) {
  assert.deepEqual(s.pos, RUNWAY_START, `${msg}: at the runway start, on the ground (not 300 or 430 m up)`);
  assert.equal(s.onGround, true, `${msg}: on the ground`);
  assert.equal(s.heading, 0, `${msg}: heading down the runway (north)`);
  assert.equal(s.speed, 0, `${msg}: stopped`);
  assert.equal(s.pitch, 0, `${msg}: level`);
  assert.equal(s.bank, 0, `${msg}: level`);
  assert.equal(s.vs, 0, msg);
  assert.equal(s.throttle, 0, `${msg}: throttle closed`);
  assert.equal(s.gear, true, `${msg}: gear down`);
}

// Wrecks a no-checkpoint ('none') bump can leave on or beside the runway. The side margin is
// 10 m past each 22.5 m edge, so |x| <= 32.5 m along the runway's length counts.
const GROUND_CASES = [
  { name: 'rolled off the east side edge', x: 23.2, z: 100, heading: 3 * DEG },
  { name: 'rolled off the west side edge', x: -23.0, z: -200, heading: -4 * DEG },
  { name: 'hard landing on the runway', x: 5, z: 0, heading: 0.02 },
  { name: 'beside the runway, at the margin', x: 32.5, z: 400, heading: 0 },
  { name: 'beside the runway, at the west margin', x: -32.5, z: -590, heading: 0 },
];
for (const c of GROUND_CASES) {
  test(`resetAfterBump none, ${c.name}: on the ground at the runway start, level, heading north, speed 0`, () => {
    const wreck = rolling(c.x, c.z, c.heading, 38);
    const s = AIRPLANE.resetAfterBump(wreck, 'none', WORLD);
    assertOnGroundAtRunwayStart(s, c.name);
    assert.equal(s.tick, 9876, 'ticks keep counting');
  });
}

// Outside that strip a no-checkpoint bump is a cruise bump: in place, in the air (#40).
const AIR_CASES = [
  { name: 'just past the side margin', x: 33, z: 0 },
  { name: 'past the north end of the runway', x: 0, z: 610 },
  { name: 'short of the south threshold', x: 0, z: -610 },
  { name: 'out in the hills', x: 3000, z: 4000 },
];
for (const c of AIR_CASES) {
  test(`resetAfterBump none, ${c.name}: stays a cruise reset, airborne above the wreck`, () => {
    const wreck = rolling(c.x, c.z, 1.1, 50);
    const s = AIRPLANE.resetAfterBump(wreck, 'none', WORLD);
    assert.equal(s.onGround, false);
    assert.equal(s.pos.x, c.x);
    assert.equal(s.pos.z, c.z);
    assert.equal(s.heading, 1.1);
    assert.ok(s.pos.y >= 430, `at least 50 m over the highest hill (380 m): ${s.pos.y} m`);
  });
}

test('resetAfterBump none: a world with no runway keeps the cruise reset, even at the origin', () => {
  const noRunway = { ...WORLD, runwayAt: () => null };
  const s = AIRPLANE.resetAfterBump(rolling(0, 0, 0, 40), 'none', noRunway);
  assert.equal(s.onGround, false);
  assert.equal(s.pos.y, 430);
});

/**
 * A seeded rollout after a landing: the plane rolls badly crabbed (50 to 70° off the runway line,
 * too far for the turn back to the runway direction, #271, to keep it on) from
 * somewhere on the runway's southern half, with a seeded throttle and no pitch (it never lifts
 * off), until it rolls off the side edge. Runs the composition root's step (`stepFlight`, then
 * `stepMission`), so the reset is keyed by the co-pilot exactly as in the app.
 * @param {number} seed
 * @param {CopilotState} copilot
 * @param {MissionState | null} mission
 */
function rolloutUntilBump(seed, copilot, mission) {
  // Spread the seeds: the first draws of seeds 1..12 are all near 0, which would pick one side.
  const r = rng(seed * 7919);
  const side = r() < 0.5 ? -1 : 1;
  const heading = side * (50 + 20 * r()) * DEG;
  /** @type {PlaneState} */
  let s = { ...rolling(side * 5 * r(), -500 + 200 * r(), heading, 15 + 20 * r()), tick: 600 };
  const input = { ...NEUTRAL_INPUT, throttle: 0.2 + 0.4 * r(), flaps: true };
  let cs = copilot;
  let m = mission;
  for (let i = 0; i < 60 / DT; i++) {
    const before = s;
    const flight = stepFlight(AIRPLANE, s, cs, input, CTX, m);
    m = stepMission(m, flight.state, flight.events).mission;
    if (flight.bumped) return { before, flight, mission: m };
    s = /** @type {PlaneState} */ (flight.state);
    cs = flight.copilot;
  }
  return assert.fail(`seed ${seed}: never rolled off the side edge`);
}

/**
 * From the reset, full throttle and nose up: the child can take off again.
 * @param {PlaneState} s
 * @param {CopilotState} cs
 * @param {MissionState | null} m
 */
function takeOffAgain(s, cs, m) {
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < 30 / DT; i++) {
    const flight = stepFlight(AIRPLANE, s, cs, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 }, CTX, m);
    events.push(...flight.events);
    s = /** @type {PlaneState} */ (flight.state);
    cs = flight.copilot;
  }
  return { s, events };
}

const FREE_DONE = { ...createCopilot('free', 0), stepIndex: 4 }; // the free script's 4 takeoff steps are done
const FLY_TO_TARGET = 5; // mission: 4 takeoff steps, then turnToTarget, flyToTarget, ...

for (let seed = 1; seed <= 12; seed++) {
  test(`seeded side-edge bump after landing, free fly with the script finished (seed ${seed}): on the ground at the runway start`, () => {
    const run = rolloutUntilBump(seed, FREE_DONE, null);
    assert.deepEqual(run.flight.events, [{ type: 'bump', reason: 'off-runway' }], 'the bump this run is about');
    assert.ok(Math.abs(run.before.pos.x) <= 22.5, 'it was on the runway the step before');
    assertOnGroundAtRunwayStart(/** @type {PlaneState} */ (run.flight.state), `seed ${seed}`);
    assert.deepEqual(run.flight.input, NEUTRAL_INPUT, 'the held input is let go');
    assert.equal(run.flight.copilot.stepIndex, 4, 'the finished script stays finished');
    assert.deepEqual(run.flight.lines, [], 'a finished script has no new line, so the bubble is not redrawn and the bump card stays up');
    const again = takeOffAgain(/** @type {PlaneState} */ (run.flight.state), run.flight.copilot, null);
    assert.deepEqual(again.events, [{ type: 'liftoff' }], 'it takes off again, with no second bump');
    assert.equal(again.s.onGround, false);
  });

  test(`seeded side-edge bump on a cruise step, mission in progress (seed ${seed}): on the ground, mission and co-pilot step kept`, () => {
    const mission = createMission('sydney');
    const run = rolloutUntilBump(seed, { ...createCopilot('mission', 0), stepIndex: FLY_TO_TARGET }, mission);
    assert.deepEqual(run.flight.events, [{ type: 'bump', reason: 'off-runway' }]);
    assertOnGroundAtRunwayStart(/** @type {PlaneState} */ (run.flight.state), `seed ${seed}`);
    assert.equal(run.flight.copilot.stepIndex, FLY_TO_TARGET, 'the co-pilot stays on flyToTarget');
    assert.deepEqual(run.flight.lines, [{ key: 'cp_flyToTarget', kind: 'prompt' }], 'and repeats its prompt');
    assert.deepEqual(run.mission, { target: 'sydney', flownBy: false, heading: 'landmark', awarded: null }, 'the mission survives the bump');
    const again = takeOffAgain(/** @type {PlaneState} */ (run.flight.state), run.flight.copilot, run.mission);
    assert.deepEqual(again.events, [{ type: 'liftoff' }]);
    assert.equal(again.s.onGround, false);
  });
}

test('the seeded side-edge rollouts leave by both the east and the west edge', () => {
  const edges = new Set();
  for (let seed = 1; seed <= 12; seed++) edges.add(Math.sign(rolloutUntilBump(seed, FREE_DONE, null).before.pos.x));
  assert.deepEqual([...edges].sort(), [-1, 1], 'east is +x, west is -x');
});

// The exception to "a mission in progress goes on": the stamp can be won while the co-pilot is
// still on headHome (a soft landing after the fly-by from outside the approach corridor, here
// from the north end heading south). A side-edge bump on the rollout then resets the plane to
// the runway start at speed 0, and the flight is over on that same step (main.js ends it once
// a stamp is won and flightOver holds). Under the old rule the plane went back up to 430 m and
// the flight went on.
test('stamp won on headHome, then a side-edge bump: reset to the runway start at speed 0, and the flight is over on the bump step', () => {
  const HEAD_HOME = 7; // mission: 4 takeoff steps, turnToTarget, flyToTarget, flyby, headHome
  /** @type {MissionState | null} */
  let m = { target: 'sydney', flownBy: true, heading: 'home', awarded: null };
  /** @type {CopilotState} */
  let cs = { ...createCopilot('mission', 0), stepIndex: HEAD_HOME };
  const heading = Math.PI + 30 * DEG; // south, crabbed 30° toward the west edge: too far to ease back in time (#271)
  /** @type {PlaneState} */
  let s = { pos: { x: 0, y: 0.5, z: 450 }, heading, pitch: -Math.asin(1 / 45), bank: 0, speed: 45, onGround: false, tick: 900, vs: -1, throttle: 0.3, flaps: true, gear: true };
  /** @type {string[]} */
  const order = [];
  let awardStep = -1;
  for (let i = 0; i < 60 / DT; i++) {
    const input = { ...NEUTRAL_INPUT, throttle: 0.3, flaps: true, pitch: s.onGround ? 0 : -0.1 };
    const flight = stepFlight(AIRPLANE, s, cs, input, CTX, m);
    const out = stepMission(m, flight.state, flight.events);
    m = out.mission;
    s = /** @type {PlaneState} */ (flight.state);
    cs = flight.copilot;
    if (out.award !== null) {
      order.push(`award ${out.award} on step ${cs.stepIndex}`);
      awardStep = i;
      assert.deepEqual(flight.events, [{ type: 'touchdown', soft: true }], 'a soft touchdown wins the stamp');
      assert.equal(flightOver(AIRPLANE, s), false, 'still rolling fast: not over yet');
    }
    if (flight.bumped) {
      order.push(`bump ${flight.events.map((e) => e.type === 'bump' ? e.reason : e.type).join(',')}`);
      assert.ok(awardStep >= 0 && i > awardStep, 'the bump comes after the award');
      assert.equal(cs.stepIndex, HEAD_HOME, 'the co-pilot is still on headHome');
      assertOnGroundAtRunwayStart(s, 'after the stamp');
      order.push(`flightOver ${flightOver(AIRPLANE, s)}`);
      break;
    }
  }
  assert.deepEqual(order, ['award sydney on step 7', 'bump off-runway', 'flightOver true']);
});
