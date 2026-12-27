// Fixed-step accumulator and render interpolation (design doc, Test strategy §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DT, MAX_STEPS_PER_FRAME, accumulate, lerpState } from '../js/core/clock.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { HOME_RUNWAY_START } from '../js/world/terrain.js';

const ACC_CASES = [
  { name: 'exactly one step', acc: 0, frame: DT, steps: 1, rest: 0 },
  { name: 'short frame carries over', acc: 0, frame: 0.01, steps: 0, rest: 0.01 },
  { name: 'carry completes a step', acc: 0.01, frame: 0.01, steps: 1, rest: 0.02 - DT },
  { name: 'three steps', acc: 0, frame: 3 * DT, steps: 3, rest: 0 },
  { name: 'five and a bit', acc: 0, frame: 5.4 * DT, steps: 5, rest: 0.4 * DT },
  { name: 'capped at five, backlog dropped', acc: 0, frame: 0.1, steps: MAX_STEPS_PER_FRAME, rest: 0 },
  { name: 'long frame clamped', acc: 0, frame: 2, steps: MAX_STEPS_PER_FRAME, rest: 0 },
  { name: 'negative frame runs nothing', acc: 0.005, frame: -1, steps: 0, rest: 0.005 },
];
for (const c of ACC_CASES) {
  test(`accumulate: ${c.name}`, () => {
    const got = accumulate(c.acc, c.frame);
    assert.equal(got.steps, c.steps);
    assert.ok(Math.abs(got.acc - c.rest) < 1e-9, `rest ${got.acc} ≈ ${c.rest}`);
    assert.ok(got.acc >= 0 && got.acc < DT, 'the carry is less than one step');
  });
}

test('accumulate: a steady 60 Hz frame rate runs one step per frame over 10 s', () => {
  let acc = 0;
  let total = 0;
  for (let i = 0; i < 600; i++) {
    const r = accumulate(acc, 1 / 60);
    acc = r.acc;
    total += r.steps;
  }
  assert.ok(Math.abs(total - 600) <= 1, `${total} steps`);
});

const base = AIRPLANE.spawn(HOME_RUNWAY_START);

test('lerpState: alpha 0 is prev, 1 is next, 0.5 is halfway', () => {
  const prev = { ...base, pos: { x: 0, y: 0, z: 0 }, speed: 10, pitch: 0 };
  const next = { ...base, pos: { x: 2, y: 4, z: 6 }, speed: 20, pitch: 0.2, tick: 1 };
  assert.deepEqual(lerpState(prev, next, 0).pos, prev.pos);
  assert.deepEqual(lerpState(prev, next, 1).pos, next.pos);
  const mid = lerpState(prev, next, 0.5);
  assert.deepEqual(mid.pos, { x: 1, y: 2, z: 3 });
  assert.equal(mid.speed, 15);
  assert.ok(Math.abs(mid.pitch - 0.1) < 1e-12);
  assert.equal(mid.tick, next.tick, 'non-interpolated fields come from next');
});

test('lerpState interpolates heading across ±π', () => {
  const prev = { ...base, heading: Math.PI - 0.1 };
  const next = { ...base, heading: -Math.PI + 0.1 };
  const mid = lerpState(prev, next, 0.5).heading;
  assert.ok(Math.abs(Math.abs(mid) - Math.PI) < 1e-9, `mid heading ${mid} is ±π, not 0`);
});
