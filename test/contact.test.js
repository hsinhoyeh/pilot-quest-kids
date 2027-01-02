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
import { bumpCheckpoint, copilotStep, createCopilot } from '../js/core/copilot.js';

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

// The reset is keyed by the checkpoint the co-pilot rewound to (#34), not by the bump reason:
// the same gear-up bump is a takeoff bump on a takeoff step and a landing bump on a landing step.
const RESET_CASES = [
  { checkpoint: /** @type {const} */ ('runway-start'), where: 'runway start' },
  { checkpoint: /** @type {const} */ ('approach-start'), where: 'approach start' },
  { checkpoint: /** @type {const} */ ('none'), where: 'same place, lifted clear of the ground' },
];
for (const c of RESET_CASES) {
  test(`resetAfterBump: checkpoint ${c.checkpoint} → a level, slow, gear-down plane at the ${c.where}`, () => {
    const wreck = { ...descending({ x: 80, sink: 9, speed: 70 }), heading: 0.7, bank: 0.3, gear: false, flaps: true, tick: 4321, onGround: true };
    const s = AIRPLANE.resetAfterBump(wreck, c.checkpoint, WORLD);
    assert.equal(s.pitch, 0, 'level pitch');
    assert.equal(s.bank, 0, 'level bank');
    assert.equal(s.vs, 0);
    assert.equal(s.gear, true, 'gear down');
    assert.equal(s.tick, 4321, 'ticks keep counting, so the co-pilot timing stays monotonic');
    if (c.checkpoint === 'runway-start') {
      assert.deepEqual(s.pos, HOME_RUNWAY_START.pos);
      assert.equal(s.heading, HOME_RUNWAY_START.heading);
      assert.equal(s.onGround, true);
      assert.equal(s.speed, 0);
    } else if (c.checkpoint === 'approach-start') {
      const at = approachStart(WORLD);
      assert.deepEqual(s.pos, at.pos);
      assert.equal(s.heading, at.heading);
      assert.equal(s.onGround, false);
      assert.ok(s.speed <= TUNING.softSpeedMax && s.speed > TUNING.vMinAir, `slow but flying: ${s.speed} m/s`);
    } else {
      // A cruise step has no checkpoint, so the co-pilot stays on it: the plane stays where it
      // was too, facing the same way, lifted back up into the air.
      assert.equal(s.pos.x, wreck.pos.x);
      assert.equal(s.pos.z, wreck.pos.z);
      assert.equal(s.pos.y, Math.max(WORLD.heightAt(wreck.pos.x, wreck.pos.z) + TUNING.recoverHeight, WORLD.maxHeight + TUNING.recoverMargin));
      assert.equal(s.heading, wreck.heading, 'same heading');
      assert.equal(s.onGround, false);
      assert.ok(s.speed <= TUNING.softSpeedMax && s.speed > TUNING.vMinAir, `slow but flying: ${s.speed} m/s`);
    }
  });
}

/**
 * Flies the sim and the co-pilot together until the first bump, then resets the way the main
 * loop does: step, co-pilot, then `resetAfterBump` at the checkpoint the co-pilot rewound to.
 * @param {PlaneState} s
 * @param {import('../types/contracts.js').CopilotState} cs
 * @param {(s: PlaneState) => import('../types/contracts.js').ControlInput} pilot
 */
function flyUntilBump(s, cs, pilot, max = 120 / DT) {
  for (let i = 0; i < max; i++) {
    const input = pilot(s);
    const out = AIRPLANE.step(s, input, CTX);
    cs = copilotStep(cs, SCRIPT, out.state, input, out.events, null).copilot;
    const hit = out.events.find((e) => e.type === 'bump');
    if (hit?.type === 'bump') {
      return { reason: hit.reason, wreck: out.state, cs, s: AIRPLANE.resetAfterBump(out.state, bumpCheckpoint(cs, SCRIPT), WORLD) };
    }
    s = out.state;
  }
  assert.fail('no bump');
}

const SCRIPT = AIRPLANE.guidance;
/** @param {import('../types/contracts.js').CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';
/** @param {string} id */
const copilotAt = (id) => ({ ...createCopilot('mission', 0), stepIndex: SCRIPT.mission.findIndex((st) => st.id === id) });

/**
 * Holds the nose at `deg` (negative = down) with a fixed throttle and gear.
 * @param {number} deg
 * @param {number} throttle
 * @param {boolean} gear
 * @returns {(s: PlaneState) => import('../types/contracts.js').ControlInput}
 */
const holdPitch = (deg, throttle, gear) => (s) => ({ ...NEUTRAL_INPUT, throttle, gear, pitch: Math.min(1, Math.max(-1, (deg * DEG - s.pitch) * 20)) });

/**
 * Takes off at full throttle, climbs to `agl` metres, then flies back down into the ground
 * holding the nose at `deg` with the gear as given (raised only once airborne).
 * @param {number} agl
 * @param {number} deg
 * @param {number} throttle
 * @param {boolean} gear
 * @returns {(s: PlaneState) => import('../types/contracts.js').ControlInput}
 */
function takeoffThenDown(agl, deg, throttle, gear) {
  let down = false;
  return (s) => {
    if (!s.onGround && s.pos.y - WORLD.heightAt(s.pos.x, s.pos.z) >= agl) down = true;
    return down ? holdPitch(deg, throttle, gear)(s) : { ...NEUTRAL_INPUT, throttle: 1, pitch: 1, gear: true };
  };
}

const PHASE_CASES = [
  { name: 'takeoff gear-up bump (gear raised after liftoff, nose pushed down)', start: () => AIRPLANE.spawn(HOME_RUNWAY_START), from: 'gearUp', pilot: takeoffThenDown(10, -1.5, 0.5, false), reason: 'gear-up', back: 'throttleUp', where: 'runway start' },
  { name: 'takeoff hard-landing bump (nose pushed down at full speed after liftoff)', start: () => AIRPLANE.spawn(HOME_RUNWAY_START), from: 'gearUp', pilot: takeoffThenDown(30, -15, 1, true), reason: 'hard-landing', back: 'throttleUp', where: 'runway start' },
  { name: 'landing gear-up bump (gear left up on final)', start: () => ({ ...AIRPLANE.spawn(approachStart(WORLD)), tick: 50 }), from: 'descend', pilot: holdPitch(-APPROACH.slopeDeg, 0.4, false), reason: 'gear-up', back: 'slowDown', where: 'approach start' },
  { name: 'landing hard-landing bump (diving at the runway)', start: () => ({ ...AIRPLANE.spawn(approachStart(WORLD)), tick: 50 }), from: 'descend', pilot: holdPitch(-15, 1, true), reason: 'hard-landing', back: 'slowDown', where: 'approach start' },
];
for (const c of PHASE_CASES) {
  test(`bump reset by checkpoint: ${c.name} → co-pilot back on ${c.back}, plane at the ${c.where}`, () => {
    const run = flyUntilBump(c.start(), copilotAt(c.from), c.pilot);
    assert.equal(run.reason, c.reason, 'the bump this case is about');
    assert.equal(stepId(run.cs), c.back, 'the co-pilot rewound to its checkpoint');
    if (c.where === 'runway start') {
      assert.equal(run.wreck.onGround, true);
      assert.ok(run.wreck.pos.z > HOME_RUNWAY_START.pos.z + 100, 'the bump happened away from the runway start');
      assert.deepEqual(run.s.pos, HOME_RUNWAY_START.pos);
      assert.equal(run.s.onGround, true);
      assert.equal(run.s.speed, 0);
    } else {
      assert.deepEqual(run.s.pos, approachStart(WORLD).pos);
      assert.equal(run.s.onGround, false);
    }
  });
}

test('bump reset by checkpoint: a cruise terrain bump leaves the co-pilot on its step and lifts the plane in place', () => {
  const cruise = { ...AIRPLANE.spawn({ pos: { x: 3000, y: 40, z: 4000 }, heading: 1.2, airborne: true, speed: 45 }), tick: 50 };
  const run = flyUntilBump(cruise, copilotAt('flyToTarget'), holdPitch(-2, 0.5, true));
  assert.equal(run.reason, 'terrain', 'a gentle contact away from the runway');
  assert.equal(stepId(run.cs), 'flyToTarget', 'a step with no checkpoint stays');
  assert.equal(run.s.onGround, false);
  assert.equal(run.s.pos.x, run.wreck.pos.x);
  assert.equal(run.s.pos.z, run.wreck.pos.z);
  assert.equal(run.s.heading, 1.2);
  assert.ok(run.s.pos.y - WORLD.heightAt(run.s.pos.x, run.s.pos.z) >= 100, 'well clear of the ground');
});

test('bumpCheckpoint: the checkpoint of the step the co-pilot is on, none once a script has finished', () => {
  assert.equal(bumpCheckpoint(copilotAt('pullUp'), SCRIPT), 'runway-start');
  assert.equal(bumpCheckpoint(copilotAt('headHome'), SCRIPT), 'none');
  assert.equal(bumpCheckpoint(copilotAt('touchdown'), SCRIPT), 'approach-start');
  assert.equal(bumpCheckpoint({ ...createCopilot('mission', 0), stepIndex: SCRIPT.mission.length }, SCRIPT), 'none');
  assert.equal(bumpCheckpoint({ ...createCopilot('free', 0), stepIndex: SCRIPT.free.length }, SCRIPT), 'none');
});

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

// #40: a cruise bump resets the plane above the ground where it hit. On a ridge rising past that,
// a reset relative to the foot of the ridge would put the plane into the slope again. A ridge
// from 0 m at z = 0 to 400 m at z = 800, then a 400 m plateau, with the terrain cap at 400 m.
test('cruise bump at the foot of a ridge: the reset plane clears the ridge, no second bump', () => {
  const ridge = {
    ...WORLD,
    heightAt: (/** @type {number} */ _x, /** @type {number} */ z) => Math.min(400, Math.max(0, z / 2)),
    runwayAt: () => null,
    maxHeight: 400,
  };
  const wreck = { ...descending({ x: 0, z: 0, agl: 0, sink: 9, speed: 70 }), gear: true, onGround: true, tick: 7 };
  let s = AIRPLANE.resetAfterBump(wreck, 'none', ridge);
  assert.ok(s.pos.y > ridge.maxHeight, `reset above the highest ground: ${s.pos.y} m`);
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < 90 / DT; i++) {
    const out = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 0.6, gear: true }, { world: ridge, dt: DT });
    events.push(...out.events);
    s = out.state;
  }
  assert.ok(s.pos.z > 800, `flew over the whole ridge: z = ${s.pos.z.toFixed(0)}`);
  assert.deepEqual(events, [], 'no second bump');
});

// The other half of the same max (#44): over ground higher than maxHeight + recoverMargin -
// recoverHeight, the reset resumes recoverHeight above the ground. Literal numbers: ground 200 m,
// so the plane resumes at 500 m (the highest-ground floor alone would put it at 250 m).
test('cruise bump on high ground: the reset resumes 300 m above the ground, not at the highest-ground floor', () => {
  const plateau = { ...WORLD, heightAt: () => 200, runwayAt: () => null, maxHeight: 200 };
  const wreck = { ...descending({ x: 5000, z: 5000, sink: 9, speed: 70 }), onGround: true };
  assert.equal(AIRPLANE.resetAfterBump(wreck, 'none', plateau).pos.y, 500);
});

// Over the sea the contact is at the drawn water plane (-1 m, WATER_LEVEL), not the -12 m sea
// floor under it (#82). The numbers are literal: the real sea at (-11500, 0) is 12 m deep.
test('over the sea a nose-down plane bumps at the drawn water (-1 m), never below it', () => {
  assert.equal(WORLD.heightAt(-11500, 0), -12, 'the ground under this point is the -12 m sea floor');
  const base = AIRPLANE.spawn({ pos: { x: -11500, y: 30, z: 0 }, heading: -Math.PI / 2, airborne: true, speed: 60 });
  let s = { ...base, pitch: -0.5, gear: true };
  const input = { ...NEUTRAL_INPUT, pitch: -1, throttle: 0.5, gear: true };
  let ticksBelowWater = 0;
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < 600 && !s.onGround; i++) {
    const out = AIRPLANE.step(s, input, CTX);
    events.push(...out.events);
    s = out.state;
    if (s.pos.y < -1) ticksBelowWater++;
  }
  assert.equal(events.length, 1, 'one contact event');
  assert.equal(events[0]?.type, 'bump');
  assert.equal(s.onGround, true);
  assert.equal(s.pos.y, -1, 'the bump is at the water plane');
  assert.equal(ticksBelowWater, 0, 'no step below the drawn water before the bump');
});

test('over land the contact is still the ground, not the water plane (-1 m)', () => {
  // Hills at 0 m and above are dry: the contact height is heightAt, which is above -1 here.
  const x = 0, z = -300;
  assert.ok(WORLD.heightAt(x, z) > -1, 'dry ground');
  const { state } = untilContact(descending({ x, z, agl: 0.5, sink: 1 }), { ...NEUTRAL_INPUT, gear: true });
  assert.equal(state.pos.y, WORLD.heightAt(x, z));
});

// The contact is the drawn water over the whole sea, not only over the flat floor (#82): a
// short descent from 0.5 m above the water down the coast slope (about -0.5 m at x = -10,990 to
// -12 m from x = -11,200, along z = 0). Each row also pins the depth of the ground under the
// CONTACT point with literal bands, so a row cannot pass by touching down somewhere else.
const SLOPE_ROWS = [
  { name: 'dry ground just inland of the water (-0.5 m): the ground', x: -10990, lo: -0.9, hi: -0.1, dry: true },
  { name: 'shallow sea (about -2.4 m): the water plane', x: -11010, lo: -3, hi: -2, dry: false },
  { name: 'sea on the slope (about -5.8 m): the water plane', x: -11050, lo: -7, hi: -5, dry: false },
  { name: 'open sea, the flat floor (-12 m): the water plane', x: -11300, lo: -12, hi: -12, dry: false },
];
for (const r of SLOPE_ROWS) {
  test(`contact on the coast slope: ${r.name}`, () => {
    const ground = WORLD.heightAt(r.x, 0);
    const y0 = r.dry ? ground + 0.5 : -0.5;
    const base = AIRPLANE.spawn({ pos: { x: r.x, y: y0, z: 0 }, heading: 0, airborne: true, speed: 45 });
    let s = { ...base, pitch: -Math.asin(3 / 45), gear: true };
    let ticksBelowWater = 0;
    /** @type {SimEvent[]} */
    const events = [];
    for (let i = 0; i < 600 && !s.onGround; i++) {
      const out = AIRPLANE.step(s, { ...NEUTRAL_INPUT, gear: true }, CTX);
      events.push(...out.events);
      s = out.state;
      if (s.pos.y < -1 && !r.dry) ticksBelowWater++;
    }
    assert.equal(s.onGround, true, 'touched down');
    assert.equal(events.length, 1, 'one contact event');
    const under = WORLD.heightAt(s.pos.x, s.pos.z);
    assert.ok(under >= r.lo && under <= r.hi, `ground under the contact point ${under} m, wanted ${r.lo}..${r.hi}`);
    assert.equal(s.pos.y, r.dry ? under : -1);
    assert.equal(ticksBelowWater, 0);
  });
}
