// Input map, keyboard throttle and pitch only (design doc, Test strategy §6).
// Slice 7 adds bank, flaps and gear toggles, touch buttons with the ramp, the slider and merging.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NEUTRAL_INPUT, THROTTLE_RATE, mapInput } from '../js/core/input-map.js';

/**
 * @param {readonly string[]} keys
 * @returns {import('../js/core/input-map.js').RawControls}
 */
const held = (keys) => ({ keys, buttons: [], slider: null });

const PITCH_CASES = [
  { keys: [], pitch: 0 },
  { keys: ['ArrowUp'], pitch: 1 },
  { keys: ['w'], pitch: 1 },
  { keys: ['W'], pitch: 1 },
  { keys: ['ArrowDown'], pitch: -1 },
  { keys: ['s'], pitch: -1 },
  { keys: ['ArrowUp', 'ArrowDown'], pitch: 0 },
];
for (const c of PITCH_CASES) {
  test(`keyboard pitch: [${c.keys.join(', ')}] → ${c.pitch}`, () => {
    assert.equal(mapInput({ ...NEUTRAL_INPUT, pitch: 0.5 }, held(c.keys), 1 / 60).pitch, c.pitch);
  });
}

const THROTTLE_CASES = [
  { name: '+ raises the throttle', keys: ['+'], from: 0, dt: 0.5, to: 0.5 * THROTTLE_RATE },
  { name: '= (unshifted +) raises the throttle', keys: ['='], from: 0, dt: 0.5, to: 0.5 * THROTTLE_RATE },
  { name: 'PageUp raises the throttle', keys: ['PageUp'], from: 0.2, dt: 0.1, to: 0.2 + 0.1 * THROTTLE_RATE },
  { name: '- lowers the throttle', keys: ['-'], from: 1, dt: 0.5, to: 1 - 0.5 * THROTTLE_RATE },
  { name: 'PageDown lowers the throttle', keys: ['PageDown'], from: 0.5, dt: 0.1, to: 0.5 - 0.1 * THROTTLE_RATE },
  { name: 'no key holds the throttle where it is', keys: [], from: 0.7, dt: 1, to: 0.7 },
  { name: 'clamped at full', keys: ['+'], from: 0.95, dt: 10, to: 1 },
  { name: 'clamped at idle', keys: ['-'], from: 0.05, dt: 10, to: 0 },
];
for (const c of THROTTLE_CASES) {
  test(`keyboard throttle: ${c.name}`, () => {
    const got = mapInput({ ...NEUTRAL_INPUT, throttle: c.from }, held(c.keys), c.dt).throttle;
    assert.ok(Math.abs(got - c.to) < 1e-12, `${got} ≈ ${c.to}`);
  });
}

test('keyboard: full throttle from idle takes 1 / THROTTLE_RATE seconds of holding +', () => {
  let input = NEUTRAL_INPUT;
  const steps = Math.ceil(60 / THROTTLE_RATE);
  for (let i = 0; i < steps; i++) input = mapInput(input, held(['+']), 1 / 60);
  assert.ok(Math.abs(input.throttle - 1) < 1e-9);
});

test('keyboard: bank, flaps and gear pass through unchanged (slice 7)', () => {
  const prev = { ...NEUTRAL_INPUT, bank: 0.3, flaps: true, gear: false };
  const got = mapInput(prev, held(['ArrowUp', '+']), 1 / 60);
  assert.equal(got.bank, 0.3);
  assert.equal(got.flaps, true);
  assert.equal(got.gear, false);
});

test('mapInput does not mutate the previous input', () => {
  const prev = Object.freeze({ ...NEUTRAL_INPUT });
  const got = mapInput(prev, held(['ArrowUp', '+']), 1 / 60);
  assert.notEqual(got, prev);
  assert.deepEqual(prev, NEUTRAL_INPUT);
});
