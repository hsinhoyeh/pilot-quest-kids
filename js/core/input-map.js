// input-map.js — turns raw pressed state from the adapters into a ControlInput. Pure.
// Design doc, component 6: keyboard keys are instant ±1, a held touch button ramps to ±1
// over 0.3 s and drops to 0 on release, the larger magnitude wins per axis, the throttle
// slider is absolute, and flaps and gear flip once per press (key or button), not per step.

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').ControlKind} ControlKind */

/** @typedef {'up' | 'down' | 'left' | 'right' | 'flaps' | 'gear'} TouchButton */
/** @typedef {'flaps' | 'gear'} Toggle */

/**
 * Raw pressed state recorded by the keyboard and touch adapters. A press that started and
 * ended between two reads is still reported once, so a quick tap is never lost.
 * @typedef {object} RawControls
 * @property {readonly string[]} keys KeyboardEvent.key values held (or tapped) since the last read
 * @property {readonly TouchButton[]} buttons touch buttons held (or tapped) since the last read
 * @property {number | null} slider throttle slider position 0..1 set since the last read, or null if untouched
 */

/**
 * What the map carries from one step to the next.
 * @typedef {object} MapState
 * @property {ControlInput} input the input given to the vehicle on the last step
 * @property {number} pitchRamp the touch buttons' pitch ramp, -1..1
 * @property {number} bankRamp the touch buttons' bank ramp, -1..1
 * @property {readonly Toggle[]} togglesHeld toggles whose key or button was down on the last step
 */

/**
 * Throttle idle, controls centred, flaps up, gear down.
 * @type {ControlInput}
 */
export const NEUTRAL_INPUT = { throttle: 0, pitch: 0, bank: 0, flaps: false, gear: true };

/** @type {MapState} */
export const NEUTRAL_MAP = { input: NEUTRAL_INPUT, pitchRamp: 0, bankRamp: 0, togglesHeld: [] };

/** The airplane's controls: everything. A ship offers only ['throttle', 'rudder']. */
export const ALL_CONTROLS = /** @type {readonly ControlKind[]} */ (['throttle', 'pitch', 'bank', 'flaps', 'gear']);

/** Throttle change per second while a throttle key is held (idle to full in 2 s). */
export const THROTTLE_RATE = 0.5;

/** Seconds for a held touch button to ramp from 0 to ±1. */
export const RAMP_S = 0.3;

/** KeyboardEvent.key values (letters compared lower-case) for each keyboard action. */
export const KEYS = Object.freeze({
  pitchUp: ['arrowup', 'w'],
  pitchDown: ['arrowdown', 's'],
  bankLeft: ['arrowleft', 'a'],
  bankRight: ['arrowright', 'd'],
  throttleUp: ['+', '=', 'pageup'],
  throttleDown: ['-', '_', 'pagedown'],
  flaps: ['f'],
  gear: ['g'],
});

/** KeyboardEvent.key values (lower-case) that move the camera to the next view (#107). */
export const VIEW_KEYS = Object.freeze(['v']);

/**
 * Whether the view key is down (or was tapped) in a keyboard read. It changes the camera
 * only, never a control: mapInput ignores it. The caller flips the view once per press.
 * @param {readonly string[]} keys KeyboardEvent.key values, as RawControls.keys
 * @returns {boolean}
 */
export function viewKeyDown(keys) {
  return keys.some((k) => VIEW_KEYS.includes(k.toLowerCase()));
}

/** @type {readonly Toggle[]} */
const TOGGLES = ['flaps', 'gear'];

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * One step of a touch ramp: toward `target` (-1, 0 or 1), from 0 again when reversed,
 * straight to 0 on release.
 * @param {number} ramp
 * @param {number} target
 * @param {number} dt
 * @returns {number}
 */
function stepRamp(ramp, target, dt) {
  if (target === 0) return 0;
  const from = Math.sign(ramp) === target ? Math.abs(ramp) : 0;
  return target * Math.min(from + dt / RAMP_S, 1);
}

/**
 * @param {number} a
 * @param {number} b
 * @returns {number} whichever has the larger magnitude (`a` on a tie)
 */
const larger = (a, b) => (Math.abs(b) > Math.abs(a) ? b : a);

/**
 * @param {MapState} prev the state after the previous step
 * @param {RawControls} raw
 * @param {number} dt seconds
 * @param {readonly ControlKind[]} [controls] what the vehicle offers; the rest stay neutral.
 *   The rudder is the left/right axis and travels in `bank`.
 * @returns {MapState}
 */
export function mapInput(prev, raw, dt, controls = ALL_CONTROLS) {
  const has = (/** @type {ControlKind} */ k) => controls.includes(k);
  const steers = has('bank') || has('rudder');
  const held = new Set(raw.keys.map((k) => k.toLowerCase()));
  /** @param {readonly string[]} keys */
  const key = (keys) => (keys.some((k) => held.has(k)) ? 1 : 0);
  const buttons = new Set(raw.buttons);
  /** @param {TouchButton} b */
  const button = (b) => (buttons.has(b) ? 1 : 0);

  const pitchRamp = has('pitch') ? stepRamp(prev.pitchRamp, button('up') - button('down'), dt) : 0;
  const bankRamp = steers ? stepRamp(prev.bankRamp, button('right') - button('left'), dt) : 0;
  const pitch = has('pitch') ? larger(key(KEYS.pitchUp) - key(KEYS.pitchDown), pitchRamp) : 0;
  const bank = steers ? larger(key(KEYS.bankRight) - key(KEYS.bankLeft), bankRamp) : 0;

  const throttleDir = key(KEYS.throttleUp) - key(KEYS.throttleDown);
  const slider = raw.slider !== null && Number.isFinite(raw.slider) ? raw.slider : null;
  const throttle = slider ?? prev.input.throttle + throttleDir * THROTTLE_RATE * dt;

  const togglesHeld = TOGGLES.filter((t) => has(t) && (key(KEYS[t]) || button(t)));
  /** @param {Toggle} t */
  const flipped = (t) => togglesHeld.includes(t) && !prev.togglesHeld.includes(t);

  return {
    input: {
      throttle: clamp(throttle, 0, 1),
      pitch: clamp(pitch, -1, 1),
      bank: clamp(bank, -1, 1),
      flaps: flipped('flaps') ? !prev.input.flaps : prev.input.flaps,
      gear: flipped('gear') ? !prev.input.gear : prev.input.gear,
    },
    pitchRamp,
    bankRamp,
    togglesHeld,
  };
}

/**
 * The map state after the input was replaced from outside (a bump lets the held input go):
 * the ramps start again from 0, and a toggle still held does not count as a new press.
 * @param {MapState} prev
 * @param {ControlInput} input
 * @returns {MapState}
 */
export function withInput(prev, input) {
  return { input, pitchRamp: 0, bankRamp: 0, togglesHeld: prev.togglesHeld };
}
