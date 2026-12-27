// sun.js — sun direction and sky colours over the day. Pure.
// STUB (slice 1): a fixed noon sky and a stopped clock. Slice 9 adds the day cycle.

/** @typedef {import('../../types/contracts.js').SkyState} SkyState */

/** Hours the sun icon jumps to (S4). */
export const SUN_PRESETS = /** @type {const} */ ({ morning: 7, noon: 12, sunset: 18 });

/** @type {SkyState} */
const NOON = {
  sunDir: { x: 0, y: 1, z: 0 },
  skyTop: 0x4a90d9,
  skyHorizon: 0xbfe3ff,
  sunColor: 0xffffff,
  sunIntensity: 1,
  ambient: 0.5,
};

/**
 * Sky and light at a time of day.
 * @param {number} hours 0..24
 * @returns {SkyState}
 */
export function sunAt(hours) {
  void hours;
  return NOON;
}

/**
 * Moves the day clock forward by `dt` seconds.
 * @param {number} hours
 * @param {number} dt seconds
 * @returns {number} the new time of day in hours
 */
export function advanceClock(hours, dt) {
  void dt;
  return hours;
}
