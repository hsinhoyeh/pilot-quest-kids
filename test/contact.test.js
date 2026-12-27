// Ground contact (design doc, component 2 and Test strategy §2): the classifyContact table,
// touchdown and bump events out of airplane.step, and resetAfterBump's checkpoints. Slice 11.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { TUNING, classifyContact } from '../js/vehicles/airplane/dynamics.js';
import { APPROACH, approachStart, glidePathAltitude } from '../js/world/approach.js';
import { HOME_RUNWAY_START, RUNWAY, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').BumpReason} BumpReason */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;
const SOFT = /** @type {const} */ ({ type: 'touchdown', soft: true });
/** @param {BumpReason} reason */
const bump = (reason) => /** @type {const} */ ({ type: 'bump', reason });

// (airborne, sink rate, gear, on runway, speed) → event. First matching row of the design
// table wins: soft, then sink (or speed) too high, then gear up, then off the runway.
const CONTACT_CASES = [
  { name: 'gentle, gear down, on the runway → soft', airborne: true, sink: 1, gear: true, onRunway: true, speed: 45, want: SOFT },
  { name: 'sink exactly at the limit → soft', airborne: true, sink: TUNING.softSinkMax, gear: true, onRunway: true, speed: 45, want: SOFT },
  { name: 'speed exactly at the limit → soft', airborne: true, sink: 1, gear: true, onRunway: true, speed: TUNING.softSpeedMax, want: SOFT },
  { name: 'sink too high → hard landing', airborne: true, sink: 3.5, gear: true, onRunway: true, speed: 45, want: bump('hard-landing') },
  { name: 'too fast → hard landing', airborne: true, sink: 1, gear: true, onRunway: true, speed: 60, want: bump('hard-landing') },
  { name: 'gear up → gear-up', airborne: true, sink: 1, gear: false, onRunway: true, speed: 45, want: bump('gear-up') },
  { name: 'sink too high and gear up → hard landing (table order)', airborne: true, sink: 6, gear: false, onRunway: true, speed: 45, want: bump('hard-landing') },
  { name: 'gentle beside the runway → terrain', airborne: true, sink: 1, gear: true, onRunway: false, speed: 45, want: bump('terrain') },
  { name: 'gear up beside the runway → gear-up (table order)', airborne: true, sink: 1, gear: false, onRunway: false, speed: 45, want: bump('gear-up') },
  { name: 'rolling on the runway → no event', airborne: false, sink: 0, gear: true, onRunway: true, speed: 30, want: null },
  { name: 'rolling off the runway → off-runway', airborne: false, sink: 0, gear: true, onRunway: false, speed: 30, want: bump('off-runway') },
];
for (const c of CONTACT_CASES) {
  test(`classifyContact table: ${c.name}`, () => {
    const { name: _name, want, ...contact } = c;
    assert.deepEqual(classifyContact(contact), want);
  });
}

/**
 * An airborne plane `agl` metres over (x, z), heading north, descending at `sink` m/s.
 * @param {{ x?: number; z?: number; agl?: number; sink?: number; speed?: number }} o
 * @returns {PlaneState}
 */
function descending({ x = 0, z = -300, agl = 0.5, sink = 1, speed = 45 }) {
  const base = AIRPLANE.spawn({ pos: { x, y: WORLD.heightAt(x, z) + agl, z }, heading: 0, airborne: true, speed });
  return { ...base, pitch: -Math.asin(sink / speed) };
}

/**
 * Steps with a fixed input until the wheels touch (or `max` steps), returning the events.
 * @param {PlaneState} s
 * @param {import('../types/contracts.js').ControlInput} input
 * @returns {{ state: PlaneState; events: SimEvent[] }}
 */
function untilContact(s, input, max = 600) {
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < max && !s.onGround; i++) {
    const out = AIRPLANE.step(s, input, CTX);
    events.push(...out.events);
    s = out.state;
  }
  return { state: s, events };
}

const STEP_CASES = [
  { name: 'gentle touchdown on the runway emits touchdown{soft}', plane: {}, gear: true, want: SOFT },
  { name: 'diving onto the runway emits bump{hard-landing}', plane: { sink: 6 }, gear: true, want: bump('hard-landing') },
  { name: 'gear-up touchdown emits bump{gear-up}', plane: {}, gear: false, want: bump('gear-up') },
  { name: 'touching down beside the runway emits bump{terrain}', plane: { x: RUNWAY.width }, gear: true, want: bump('terrain') },
];
for (const c of STEP_CASES) {
  test(`airplane.step: ${c.name}`, () => {
    const { state, events } = untilContact(descending(c.plane), { ...NEUTRAL_INPUT, throttle: 0.4, gear: c.gear });
    assert.equal(state.onGround, true, 'reached the ground');
    assert.deepEqual(events, [c.want]);
    assert.equal(state.pos.y, WORLD.heightAt(state.pos.x, state.pos.z), 'resting on the ground');
    assert.equal(state.vs, 0);
  });
}

test('airplane.step: one contact gives exactly one event, and rolling on afterwards gives none', () => {
  const { state, events } = untilContact(descending({}), { ...NEUTRAL_INPUT, throttle: 0.4 });
  assert.equal(events.length, 1);
  let s = state;
  for (let i = 0; i < 120; i++) {
    const out = AIRPLANE.step(s, NEUTRAL_INPUT, CTX);
    assert.deepEqual(out.events, [], `tick ${s.tick}`);
    s = out.state;
  }
});

test('airplane.step: a takeoff emits no contact event', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < 30 / DT; i++) {
    const out = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 }, CTX);
    events.push(...out.events);
    s = out.state;
  }
  assert.deepEqual(events, [{ type: 'liftoff' }]);
});

const RESET_CASES = [
  { reason: /** @type {const} */ ('off-runway'), where: 'runway start' },
  { reason: /** @type {const} */ ('hard-landing'), where: 'approach start' },
  { reason: /** @type {const} */ ('gear-up'), where: 'approach start' },
  { reason: /** @type {const} */ ('terrain'), where: 'approach start' },
];
for (const c of RESET_CASES) {
  test(`resetAfterBump: ${c.reason} → a level, slow, gear-down plane at the ${c.where}`, () => {
    const wreck = { ...descending({ x: 80, sink: 9, speed: 70 }), bank: 0.3, gear: false, flaps: true, tick: 4321, onGround: true };
    const s = AIRPLANE.resetAfterBump(wreck, c.reason, WORLD);
    assert.equal(s.pitch, 0, 'level pitch');
    assert.equal(s.bank, 0, 'level bank');
    assert.equal(s.vs, 0);
    assert.equal(s.gear, true, 'gear down');
    assert.equal(s.tick, 4321, 'ticks keep counting, so the co-pilot timing stays monotonic');
    if (c.where === 'runway start') {
      assert.deepEqual(s.pos, HOME_RUNWAY_START.pos);
      assert.equal(s.heading, HOME_RUNWAY_START.heading);
      assert.equal(s.onGround, true);
      assert.equal(s.speed, 0);
    } else {
      const at = approachStart(WORLD);
      assert.deepEqual(s.pos, at.pos);
      assert.equal(s.heading, at.heading);
      assert.equal(s.onGround, false);
      assert.ok(s.speed <= TUNING.softSpeedMax && s.speed > TUNING.vMinAir, `slow but flying: ${s.speed} m/s`);
    }
  });
}

test('approach start sits on the glide path, on the extended centreline, facing the runway', () => {
  const at = approachStart(WORLD);
  assert.equal(at.airborne, true);
  assert.equal(at.pos.x, 0);
  assert.ok(at.pos.z < -RUNWAY.length / 2, 'before the threshold');
  assert.equal(at.heading, 0, 'facing north, along the runway');
  const ground = WORLD.heightAt(at.pos.x, at.pos.z);
  assert.ok(Math.abs(at.pos.y - glidePathAltitude(WORLD, APPROACH.startDistance)) < 1e-9);
  assert.ok(at.pos.y - ground > 100, `${(at.pos.y - ground).toFixed(0)} m up`);
  assert.ok(Math.abs(Math.atan2(at.pos.y - ground, APPROACH.startDistance) / DEG - APPROACH.slopeDeg) < 0.5);
});
