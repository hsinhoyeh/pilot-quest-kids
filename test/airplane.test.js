// Flight core: ground roll, liftoff and determinism (design doc, Test strategy §2).
// Assists (level, no stall, ceiling, world edge) are slice 7; ground contact is slice 11.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;

/** @type {ControlInput} */
const FULL_THROTTLE = { ...NEUTRAL_INPUT, throttle: 1 };
/** @type {ControlInput} */
const FULL_THROTTLE_UP = { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 };

/**
 * Runs `n` steps with the input chosen per step, collecting every event.
 * @param {PlaneState} s
 * @param {number} n
 * @param {(i: number, s: PlaneState) => ControlInput} inputAt
 * @returns {{ state: PlaneState; events: SimEvent[] }}
 */
function run(s, n, inputAt) {
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < n; i++) {
    const out = AIRPLANE.step(s, inputAt(i, s), CTX);
    events.push(...out.events);
    s = out.state;
  }
  return { state: s, events };
}

/**
 * A plane on the home runway rolling at `speed`.
 * @param {number} speed
 * @returns {PlaneState}
 */
function rollingAt(speed) {
  return { ...AIRPLANE.spawn(HOME_RUNWAY_START), speed };
}

/**
 * @template T
 * @param {T} v
 * @returns {T}
 */
function deepFreeze(v) {
  if (v !== null && typeof v === 'object') {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

test('full throttle on the runway reaches rotate speed within 20 s, still on the ground', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  let steps = 0;
  while (s.speed < TUNING.vRotate && steps < 20 / DT) {
    const out = AIRPLANE.step(s, FULL_THROTTLE, CTX);
    assert.deepEqual(out.events, [], 'no events during the ground roll');
    s = out.state;
    steps++;
  }
  assert.ok(s.speed >= TUNING.vRotate, `reached ${s.speed.toFixed(1)} m/s in ${(steps * DT).toFixed(1)} s`);
  assert.equal(s.onGround, true, 'neutral pitch keeps the wheels on the ground');
  assert.equal(s.pos.y, WORLD.heightAt(s.pos.x, s.pos.z));
  assert.equal(s.pitch, 0, 'nose stays level on the ground');
  assert.ok(WORLD.runwayAt(s.pos.x, s.pos.z), 'rotate speed is reached on the runway');
});

test('ground roll runs along the heading', () => {
  const CASES = [
    { name: 'heading 0 rolls toward +z', heading: 0, dx: 0, dz: 1 },
    { name: 'heading 90° rolls toward +x', heading: 90 * DEG, dx: 1, dz: 0 },
  ];
  for (const c of CASES) {
    const start = AIRPLANE.spawn({ ...HOME_RUNWAY_START, heading: c.heading });
    const { state } = run(start, 300, () => FULL_THROTTLE);
    const dx = state.pos.x - start.pos.x;
    const dz = state.pos.z - start.pos.z;
    const len = Math.hypot(dx, dz);
    assert.ok(len > 10, `${c.name}: moved ${len.toFixed(1)} m`);
    assert.ok(Math.abs(dx / len - c.dx) < 1e-9 && Math.abs(dz / len - c.dz) < 1e-9, `${c.name}: (${dx}, ${dz})`);
  }
});

const LIFTOFF_CASES = [
  { speed: 30, pitch: 1, liftoff: false },
  { speed: 40, pitch: 0, liftoff: false },
  { speed: 40, pitch: 1, liftoff: true },
  { speed: 60, pitch: 1, liftoff: true },
];
for (const c of LIFTOFF_CASES) {
  test(`liftoff table: ${c.speed} m/s, pitch ${c.pitch ? 'up' : 'neutral'} → ${c.liftoff ? 'liftoff' : 'stays down'}`, () => {
    const out = AIRPLANE.step(rollingAt(c.speed), { ...NEUTRAL_INPUT, throttle: 1, pitch: c.pitch }, CTX);
    assert.equal(out.events.some((e) => e.type === 'liftoff'), c.liftoff);
    assert.equal(out.state.onGround, !c.liftoff);
    if (!c.liftoff) assert.equal(out.state.pitch, 0, 'nose stays level below rotate speed');
  });
}

test('throttle up and pull up: the ground falls away, with exactly one liftoff', () => {
  const { state, events } = run(AIRPLANE.spawn(HOME_RUNWAY_START), 30 / DT, () => FULL_THROTTLE_UP);
  assert.deepEqual(events, [{ type: 'liftoff' }]);
  assert.equal(state.onGround, false);
  const agl = state.pos.y - WORLD.heightAt(state.pos.x, state.pos.z);
  assert.ok(agl > 50, `${agl.toFixed(1)} m above the ground after 30 s`);
  assert.ok(state.vs > 0, 'still climbing');
});

test('liftoff happens before the end of the runway', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  for (let i = 0; i < 30 / DT && s.onGround; i++) s = AIRPLANE.step(s, FULL_THROTTLE_UP, CTX).state;
  assert.equal(s.onGround, false);
  assert.ok(WORLD.runwayAt(s.pos.x, s.pos.z), `lifted off over the runway at z=${s.pos.z.toFixed(0)}`);
});

test('pitch is limited to ±15° in the air', () => {
  const up = run(AIRPLANE.spawn(HOME_RUNWAY_START), 30 / DT, () => FULL_THROTTLE_UP).state;
  assert.ok(Math.abs(up.pitch - TUNING.maxPitchDeg * DEG) < 1e-12, `nose up holds at ${up.pitch / DEG}°`);
  const down = run(up, 3 / DT, () => ({ ...FULL_THROTTLE, pitch: -1 })).state;
  assert.ok(down.pitch >= -TUNING.maxPitchDeg * DEG - 1e-12, `nose down holds at ${down.pitch / DEG}°`);
});

test('the plane never goes below the ground', () => {
  const up = run(AIRPLANE.spawn(HOME_RUNWAY_START), 15 / DT, () => FULL_THROTTLE_UP).state;
  run(up, 60 / DT, (_i, s) => {
    assert.ok(s.pos.y >= WORLD.heightAt(s.pos.x, s.pos.z), `y=${s.pos.y} at tick ${s.tick}`);
    return { ...FULL_THROTTLE, pitch: -1 };
  });
});

test('step does not mutate its arguments', () => {
  const s = deepFreeze(rollingAt(45));
  const input = deepFreeze({ ...FULL_THROTTLE_UP });
  const ctx = deepFreeze({ world: WORLD, dt: DT });
  const before = JSON.stringify({ s, input });
  const out = AIRPLANE.step(s, input, ctx);
  assert.notEqual(out.state, s, 'returns a new state');
  assert.equal(JSON.stringify({ s, input }), before);
});

/**
 * A seeded input stream: a new throttle and pitch every second, biased toward flying.
 * @param {number} seed
 * @returns {(i: number) => ControlInput}
 */
function seededPilot(seed) {
  const rand = rng(seed);
  /** @type {ControlInput} */
  let current = NEUTRAL_INPUT;
  return (i) => {
    if (i % 60 === 0) {
      current = { ...NEUTRAL_INPUT, throttle: 0.4 + 0.6 * rand(), pitch: 2 * rand() - 0.8 };
    }
    return current;
  };
}

test('deterministic: the same seeded input stream gives identical state after 36,000 steps', () => {
  const a = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(7));
  const b = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(7));
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.events, a.events);
  assert.equal(a.state.tick, 36000);
  assert.ok(a.events.some((e) => e.type === 'liftoff'), 'the stream actually flies');
  for (const [k, v] of Object.entries(a.state.pos)) assert.ok(Number.isFinite(v), `pos.${k} is finite`);
  const c = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(8));
  assert.notDeepEqual(c.state, a.state, 'a different seed gives a different flight');
});
