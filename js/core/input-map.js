// input-map.js — turns raw pressed state from the adapters into a ControlInput. Pure.
// STUB (slice 1): returns the previous input unchanged. Slice 7 implements the map.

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

/**
 * @param {ControlInput} prev the input from the previous step
 * @param {RawControls} raw
 * @param {number} dt seconds
 * @returns {ControlInput}
 */
export function mapInput(prev, raw, dt) {
  void raw; void dt;
  return prev;
}
