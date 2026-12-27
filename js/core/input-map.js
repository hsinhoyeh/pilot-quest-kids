// input-map.js — turns raw pressed state from the adapters into a ControlInput. Pure.
// Slice 3: keyboard throttle and pitch. Slice 7 adds bank, the flaps and gear
// toggles, touch buttons with their ramp, the throttle slider and merging.

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */

/**
 * Raw pressed state recorded by the keyboard and touch adapters.
 * @typedef {object} RawControls
 * @property {readonly string[]} keys KeyboardEvent.key values currently held
 * @property {readonly ('up' | 'down' | 'left' | 'right')[]} buttons touch buttons currently held
 * @property {number | null} slider throttle slider position 0..1, or null if untouched
 */

/**
 * Throttle idle, controls centred, flaps up, gear down.
 * @type {ControlInput}
 */
export const NEUTRAL_INPUT = { throttle: 0, pitch: 0, bank: 0, flaps: false, gear: true };

/** Throttle change per second while a throttle key is held (idle to full in 2 s). */
export const THROTTLE_RATE = 0.5;

/** KeyboardEvent.key values (letters compared lower-case) for each keyboard action. */
const KEYS = Object.freeze({
  pitchUp: ['arrowup', 'w'],
  pitchDown: ['arrowdown', 's'],
  throttleUp: ['+', '=', 'pageup'],
  throttleDown: ['-', '_', 'pagedown'],
});

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * @param {ControlInput} prev the input from the previous step
 * @param {RawControls} raw
 * @param {number} dt seconds
 * @returns {ControlInput}
 */
export function mapInput(prev, raw, dt) {
  const held = new Set(raw.keys.map((k) => k.toLowerCase()));
  /** @param {readonly string[]} keys */
  const any = (keys) => (keys.some((k) => held.has(k)) ? 1 : 0);
  const pitch = any(KEYS.pitchUp) - any(KEYS.pitchDown);
  const throttleDir = any(KEYS.throttleUp) - any(KEYS.throttleDown);
  return {
    ...prev,
    throttle: clamp(prev.throttle + throttleDir * THROTTLE_RATE * dt, 0, 1),
    pitch,
  };
}
