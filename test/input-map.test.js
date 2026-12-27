// Input map (design doc, component 6 and Test strategy §6): keyboard map table, the touch
// buttons' 0.3 s ramp, merging (larger magnitude wins, the slider is absolute, output
// clamped) and the flaps and gear toggles flipping once per press.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NEUTRAL_INPUT, NEUTRAL_MAP, RAMP_S, THROTTLE_RATE, mapInput, withInput } from '../js/core/input-map.js';

/** @typedef {import('../js/core/input-map.js').MapState} MapState */
/** @typedef {import('../js/core/input-map.js').RawControls} RawControls */
/** @typedef {import('../js/core/input-map.js').TouchButton} TouchButton */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */

const DT = 1 / 60;

/**
 * @param {readonly string[]} keys
 * @returns {RawControls}
 */
const held = (keys) => ({ keys, buttons: [], slider: null });

/**
 * @param {readonly TouchButton[]} buttons
 * @param {number | null} [slider]
 * @returns {RawControls}
 */
const touch = (buttons, slider = null) => ({ keys: [], buttons, slider });

/**
 * A map state whose last output was `input`, with no ramp and no toggle held.
 * @param {Partial<ControlInput>} input
 * @returns {MapState}
 */
const from = (input) => withInput(NEUTRAL_MAP, { ...NEUTRAL_INPUT, ...input });

/**
 * Feeds the same raw controls for `n` steps.
 * @param {MapState} s
 * @param {RawControls} raw
 * @param {number} n
 * @returns {MapState}
 */
function hold(s, raw, n) {
  for (let i = 0; i < n; i++) s = mapInput(s, raw, DT);
  return s;
}

const KEYBOARD_CASES = [
  { keys: [], pitch: 0, bank: 0 },
  { keys: ['ArrowUp'], pitch: 1, bank: 0 },
  { keys: ['w'], pitch: 1, bank: 0 },
  { keys: ['W'], pitch: 1, bank: 0 },
  { keys: ['ArrowDown'], pitch: -1, bank: 0 },
  { keys: ['s'], pitch: -1, bank: 0 },
  { keys: ['ArrowUp', 'ArrowDown'], pitch: 0, bank: 0 },
  { keys: ['ArrowLeft'], pitch: 0, bank: -1 },
  { keys: ['a'], pitch: 0, bank: -1 },
  { keys: ['ArrowRight'], pitch: 0, bank: 1 },
  { keys: ['D'], pitch: 0, bank: 1 },
  { keys: ['ArrowLeft', 'ArrowRight'], pitch: 0, bank: 0 },
  { keys: ['ArrowUp', 'd'], pitch: 1, bank: 1 },
];
for (const c of KEYBOARD_CASES) {
  test(`keyboard map table: [${c.keys.join(', ')}] → pitch ${c.pitch}, bank ${c.bank}`, () => {
    const got = mapInput(from({ pitch: 0.5, bank: -0.5 }), held(c.keys), DT).input;
    assert.equal(got.pitch, c.pitch);
    assert.equal(got.bank, c.bank);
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
    const got = mapInput(from({ throttle: c.from }), held(c.keys), c.dt).input.throttle;
    assert.ok(Math.abs(got - c.to) < 1e-12, `${got} ≈ ${c.to}`);
  });
}

test('keyboard: full throttle from idle takes 1 / THROTTLE_RATE seconds of holding +', () => {
  const s = hold(NEUTRAL_MAP, held(['+']), Math.ceil(60 / THROTTLE_RATE));
  assert.ok(Math.abs(s.input.throttle - 1) < 1e-9);
});

const RAMP_STEPS = Math.round(RAMP_S / DT);
const RAMP_CASES = [
  { button: /** @type {const} */ ('up'), axis: /** @type {const} */ ('pitch'), sign: 1 },
  { button: /** @type {const} */ ('down'), axis: /** @type {const} */ ('pitch'), sign: -1 },
  { button: /** @type {const} */ ('left'), axis: /** @type {const} */ ('bank'), sign: -1 },
  { button: /** @type {const} */ ('right'), axis: /** @type {const} */ ('bank'), sign: 1 },
];
for (const c of RAMP_CASES) {
  test(`a held button ramps to ±1 over 0.3 s and returns to 0 on release: ${c.button} → ${c.axis} ${c.sign > 0 ? '+' : '-'}1`, () => {
    const first = mapInput(NEUTRAL_MAP, touch([c.button]), DT).input[c.axis];
    assert.ok(Math.abs(first - c.sign * DT / RAMP_S) < 1e-12, `one step in: ${first}`);
    const half = hold(NEUTRAL_MAP, touch([c.button]), RAMP_STEPS / 2).input[c.axis];
    assert.ok(Math.abs(half - c.sign * 0.5) < 1e-9, `halfway: ${half}`);
    const almost = hold(NEUTRAL_MAP, touch([c.button]), RAMP_STEPS - 1).input[c.axis];
    assert.ok(Math.abs(almost) < 1, `still ramping one step before 0.3 s: ${almost}`);
    const full = hold(NEUTRAL_MAP, touch([c.button]), RAMP_STEPS);
    assert.ok(Math.abs(full.input[c.axis] - c.sign) < 1e-9, `full at 0.3 s: ${full.input[c.axis]}`);
    assert.equal(hold(full, touch([c.button]), 60).input[c.axis], c.sign, 'stays at ±1, clamped');
    assert.equal(mapInput(full, touch([]), DT).input[c.axis], 0, 'released: back to 0 at once');
  });
}

test('touch: reversing a held button ramps the other way from 0, and both held cancel', () => {
  const up = hold(NEUTRAL_MAP, touch(['up']), RAMP_STEPS);
  const down = mapInput(up, touch(['down']), DT).input.pitch;
  assert.ok(Math.abs(down + DT / RAMP_S) < 1e-12, `one step after reversing: ${down}`);
  assert.equal(hold(NEUTRAL_MAP, touch(['up', 'down']), 30).input.pitch, 0);
  assert.equal(hold(NEUTRAL_MAP, touch(['left', 'right']), 30).input.bank, 0);
});

test('merge: the larger magnitude wins per axis', () => {
  const ramping = mapInput(NEUTRAL_MAP, { keys: ['ArrowDown'], buttons: ['up', 'right'], slider: null }, DT);
  assert.equal(ramping.input.pitch, -1, 'the key (-1) beats a button one step into its ramp');
  assert.ok(Math.abs(ramping.input.bank - DT / RAMP_S) < 1e-12, 'no bank key: the button ramp');
  const ramped = hold(NEUTRAL_MAP, touch(['up']), RAMP_STEPS * 2);
  const both = mapInput(ramped, { keys: ['ArrowLeft'], buttons: ['up'], slider: null }, DT);
  assert.equal(both.input.pitch, 1, 'the ramped button holds pitch');
  assert.equal(both.input.bank, -1, 'the key banks');
  const after = mapInput(both, touch(['up']), DT);
  assert.equal(after.input.bank, 0, 'the key released: back to the (idle) button ramp');
});

test('merge: the throttle slider is absolute and wins over the throttle keys', () => {
  assert.equal(mapInput(from({ throttle: 0.2 }), touch([], 0.75), DT).input.throttle, 0.75);
  assert.equal(mapInput(from({ throttle: 0.9 }), touch([], 0), DT).input.throttle, 0);
  const both = mapInput(from({ throttle: 0.2 }), { keys: ['+'], buttons: [], slider: 0.6 }, DT);
  assert.equal(both.input.throttle, 0.6);
  assert.equal(mapInput(both, held([]), DT).input.throttle, 0.6, 'slider let go: the throttle stays');
  const keyed = mapInput(both, held(['+']), 0.2).input.throttle;
  assert.ok(Math.abs(keyed - (0.6 + 0.2 * THROTTLE_RATE)) < 1e-12, 'the keys carry on from the slider');
});

const CLAMP_CASES = [
  { name: 'slider above 1', slider: 1.4, throttle: 1 },
  { name: 'slider below 0', slider: -0.3, throttle: 0 },
  { name: 'slider NaN is ignored', slider: Number.NaN, throttle: 0.5 },
];
for (const c of CLAMP_CASES) {
  test(`merge: output is clamped: ${c.name}`, () => {
    const got = mapInput(from({ throttle: 0.5 }), touch([], c.slider), DT).input;
    assert.equal(got.throttle, c.throttle);
  });
}

test('merge: a long step never pushes a ramp past ±1', () => {
  const got = mapInput(NEUTRAL_MAP, touch(['down', 'left']), 5).input;
  assert.equal(got.pitch, -1);
  assert.equal(got.bank, -1);
});

const TOGGLE_CASES = [
  { name: 'F flips the flaps', raw: held(['f']), field: /** @type {const} */ ('flaps') },
  { name: 'F (shifted) flips the flaps', raw: held(['F']), field: /** @type {const} */ ('flaps') },
  { name: 'G flips the gear', raw: held(['g']), field: /** @type {const} */ ('gear') },
  { name: 'the flaps button flips the flaps', raw: touch(['flaps']), field: /** @type {const} */ ('flaps') },
  { name: 'the gear button flips the gear', raw: touch(['gear']), field: /** @type {const} */ ('gear') },
];
for (const c of TOGGLE_CASES) {
  test(`toggles: flaps and gear flip once per press, not per frame held: ${c.name}`, () => {
    const start = NEUTRAL_MAP.input[c.field];
    const pressed = mapInput(NEUTRAL_MAP, c.raw, DT);
    assert.equal(pressed.input[c.field], !start, 'flipped on the press');
    const stillHeld = hold(pressed, c.raw, 120);
    assert.equal(stillHeld.input[c.field], !start, 'holding for 2 s does not flip it back');
    const released = mapInput(stillHeld, touch([]), DT);
    assert.equal(released.input[c.field], !start, 'releasing changes nothing');
    const again = mapInput(released, c.raw, DT);
    assert.equal(again.input[c.field], start, 'the next press flips it back');
  });
}

test('toggles: the key and the button held together are one press', () => {
  const both = mapInput(NEUTRAL_MAP, { keys: ['g'], buttons: ['gear'], slider: null }, DT);
  assert.equal(both.input.gear, false);
  const keyLetGo = mapInput(both, touch(['gear']), DT);
  assert.equal(keyLetGo.input.gear, false, 'one of the two still held: no new press');
});

test('toggles: other fields pass through a toggle press unchanged', () => {
  const s = mapInput(from({ throttle: 0.4 }), held(['g']), DT).input;
  assert.equal(s.throttle, 0.4);
  assert.equal(s.flaps, false);
});

test('withInput: after a bump the held input is let go and the ramps restart', () => {
  const ramped = hold(NEUTRAL_MAP, { keys: ['g'], buttons: ['up'], slider: 0.8 }, RAMP_STEPS);
  const reset = withInput(ramped, NEUTRAL_INPUT);
  assert.deepEqual(reset.input, NEUTRAL_INPUT);
  const next = mapInput(reset, { keys: ['g'], buttons: ['up'], slider: null }, DT);
  assert.ok(Math.abs(next.input.pitch - DT / RAMP_S) < 1e-12, 'the button ramps from 0 again');
  assert.equal(next.input.gear, NEUTRAL_INPUT.gear, 'a toggle still held through the reset does not flip again');
});

test('mapInput does not mutate the previous state', () => {
  const prev = Object.freeze({ ...from({ throttle: 0.3 }), togglesHeld: Object.freeze([]) });
  const before = JSON.stringify(prev);
  const got = mapInput(prev, { keys: ['ArrowUp', '+', 'f'], buttons: ['left'], slider: null }, DT);
  assert.notEqual(got, prev);
  assert.equal(JSON.stringify(prev), before);
});

// ---- the ship's controls: throttle and rudder only (#71) ----------------------------------
// The rudder is the left/right axis, carried in ControlInput.bank (-1 left .. +1 right).

/** @type {readonly import('../types/contracts.js').ControlKind[]} */
const SHIP_CONTROLS = ['throttle', 'rudder'];

test('rudder: left and right keys (arrows and A/D) steer the ship instantly to -1 and +1', () => {
  for (const [key, want] of [['ArrowLeft', -1], ['a', -1], ['A', -1], ['ArrowRight', 1], ['d', 1]]) {
    assert.equal(mapInput(NEUTRAL_MAP, held([String(key)]), DT, SHIP_CONTROLS).input.bank, want, `${key}`);
  }
  assert.equal(mapInput(NEUTRAL_MAP, held(['a', 'd']), DT, SHIP_CONTROLS).input.bank, 0, 'both cancel');
});

test('rudder: a held touch button ramps like the bank buttons and drops to 0 on release', () => {
  let s = NEUTRAL_MAP;
  s = mapInput(s, touch(['right']), RAMP_S / 2, SHIP_CONTROLS);
  assert.ok(Math.abs(s.input.bank - 0.5) < 1e-9, 'half way after half the ramp');
  s = mapInput(s, touch(['right']), RAMP_S, SHIP_CONTROLS);
  assert.equal(s.input.bank, 1);
  s = mapInput(s, touch([]), DT, SHIP_CONTROLS);
  assert.equal(s.input.bank, 0);
});

test('ship controls: pitch keys and buttons, flaps and gear do nothing', () => {
  let s = mapInput(NEUTRAL_MAP, held(['w', 'ArrowUp']), DT, SHIP_CONTROLS);
  assert.equal(s.input.pitch, 0);
  s = mapInput(s, touch(['up', 'down']), 1, SHIP_CONTROLS);
  assert.equal(s.input.pitch, 0);
  const before = mapInput(NEUTRAL_MAP, held([]), DT, SHIP_CONTROLS).input;
  s = mapInput(NEUTRAL_MAP, { keys: ['f', 'g'], buttons: ['flaps', 'gear'], slider: null }, DT, SHIP_CONTROLS);
  assert.equal(s.input.flaps, before.flaps);
  assert.equal(s.input.gear, before.gear);
});

test('ship controls: the throttle slider and the throttle keys still work', () => {
  assert.equal(mapInput(NEUTRAL_MAP, touch([], 0.7), DT, SHIP_CONTROLS).input.throttle, 0.7);
  assert.ok(Math.abs(mapInput(NEUTRAL_MAP, held(['+']), 1, SHIP_CONTROLS).input.throttle - THROTTLE_RATE) < 1e-9);
});

test('airplane controls (the default) are unchanged: bank, pitch, flaps and gear all work', () => {
  const all = ['throttle', 'pitch', 'bank', 'flaps', 'gear'];
  assert.equal(mapInput(NEUTRAL_MAP, held(['d', 'w']), DT, /** @type {any} */ (all)).input.bank, 1);
  assert.equal(mapInput(NEUTRAL_MAP, held(['d', 'w']), DT).input.pitch, 1);
  assert.equal(mapInput(NEUTRAL_MAP, held(['f']), DT).input.flaps, true);
});
