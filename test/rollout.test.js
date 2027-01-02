// #271: after a soft touchdown the plane gently turns back to the runway direction by itself, so a
// landing a few degrees off the runway heading stops on the runway instead of rolling off its side
// (owner's decision on the issue: no new control). Expected values are literals: the home runway is
// 45 m wide and 1,200 m long, centred on the origin and running north, and a roll-out is over at 5 m/s.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE, AIRPLANE_MODELS } from '../js/vehicles/airplane/index.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createCopilot } from '../js/core/copilot.js';
import { stepFlight } from '../js/app/flight.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').VehicleModule} VehicleModule */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;

/**
 * Lands `off` degrees clockwise of the runway direction `along` (0 north, 180 south) at x, then
 * rolls out at idle through the app's own step until 5 m/s, a bump or 120 s.
 * @param {VehicleModule} module
 * @param {{ along: 0 | 180; off: number; x: number; bank?: number }} o
 */
function landAndRoll(module, { along, off, x, bank = 0 }) {
  const heading = (along === 0 ? off : off > 0 ? off - 180 : off + 180) * DEG;
  const z = along === 0 ? -400 : 400;
  /** @type {PlaneState} */
  let s = { ...AIRPLANE.spawn({ pos: { x, y: 0.2, z }, heading, airborne: true, speed: 46 }), pitch: -Math.asin(1 / 46) };
  let copilot = { ...createCopilot('mission', 0), stepIndex: module.guidance.mission.findIndex((g) => g.id === 'touchdown') };
  /** @type {SimEvent[]} */
  const events = [];
  /** @type {number[]} degrees off the runway direction, one per step on the ground */
  const errors = [];
  let widest = 0;
  let bumped = false;
  for (let i = 0; i < 120 / DT && !bumped && !(s.onGround && s.speed <= 5); i++) {
    const input = { ...NEUTRAL_INPUT, flaps: true, gear: true, bank: s.onGround ? bank : 0 };
    const flight = stepFlight(module, s, copilot, input, CTX, null);
    s = /** @type {PlaneState} */ (flight.state);
    copilot = flight.copilot;
    events.push(...flight.events);
    bumped = flight.bumped;
    if (s.onGround && !bumped) {
      const d = s.heading / DEG - along;
      errors.push(d < -180 ? d + 360 : d);
      widest = Math.max(widest, Math.abs(s.pos.x));
    }
  }
  return { s, events, errors, widest };
}

const LANDINGS = [
  { along: /** @type {const} */ (0), off: 3, x: 0 },
  { along: /** @type {const} */ (0), off: -5, x: 0 },
  { along: /** @type {const} */ (0), off: 10, x: 8 },
  { along: /** @type {const} */ (0), off: -10, x: -8 },
  { along: /** @type {const} */ (180), off: 5, x: 0 },
  { along: /** @type {const} */ (180), off: -10, x: 5 },
];
for (const { spec, module } of AIRPLANE_MODELS) {
  for (const c of LANDINGS) {
    test(`${spec.id}: a soft landing ${c.off}° off the ${c.along === 0 ? 'north' : 'south'} runway direction at x ${c.x} eases back and stops on the runway, no bump`, () => {
      const run = landAndRoll(module, c);
      assert.deepEqual(run.events, [{ type: 'touchdown', soft: true }], 'one soft touchdown, no bump');
      assert.ok(run.s.onGround && run.s.speed <= 5, `stopped: ${run.s.speed} m/s`);
      assert.ok(run.widest <= 22.5, `stayed on the 45 m strip: ${run.widest.toFixed(1)} m off the centreline`);
      // The A380 and the 747 roll past the far end at idle however straight they land; that is no bump.
      if (module === AIRPLANE) assert.ok(Math.abs(run.s.pos.z) <= 600, `stopped within its length: z ${run.s.pos.z.toFixed(0)}`);
      assert.ok(Math.abs(run.errors.at(-1) ?? 99) < 0.1, `along the runway at the end: ${run.errors.at(-1)}°`);
    });
  }
}

for (const off of [2, -10, 30]) {
  test(`the turn back from ${off}° is gentle: at most 10°/s, always toward the runway direction, never past it`, () => {
    const { errors } = landAndRoll(AIRPLANE, { along: 0, off, x: off > 0 ? -18 : 0 });
    assert.ok(errors.length > 60, 'rolled for at least a second');
    for (let i = 1; i < errors.length; i++) {
      const before = Math.abs(errors[i - 1] ?? 0);
      const now = errors[i] ?? 0;
      assert.ok(now * off >= 0, `step ${i}: turned past the runway direction (${now}°)`);
      assert.ok(Math.abs(now) <= before, `step ${i}: turned away (${before}° → ${now}°)`);
      assert.ok(before - Math.abs(now) <= 10 * DT + 1e-9, `step ${i}: faster than 10°/s`);
    }
  });
}

test('no new control: holding left or right on the ground changes nothing in the roll-out', () => {
  const free = landAndRoll(AIRPLANE, { along: 0, off: 5, x: 0 });
  for (const bank of [-1, 1]) {
    assert.deepEqual(landAndRoll(AIRPLANE, { along: 0, off: 5, x: 0, bank }).s, free.s, `bank ${bank}`);
  }
});

test('the takeoff roll is untouched: heading and x stay exactly 0 up to liftoff', () => {
  let s = /** @type {PlaneState} */ (AIRPLANE.spawn(HOME_RUNWAY_START));
  for (let i = 0; i < 30 / DT && s.onGround; i++) {
    s = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 }, CTX).state;
    assert.ok(s.heading === 0 && s.pos.x === 0, `tick ${s.tick}`);
  }
  assert.equal(s.onGround, false, 'lifted off');
});
