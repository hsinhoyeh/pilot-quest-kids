// clock.js — the fixed-timestep accumulator and render interpolation. Pure.
// STUB (slice 1): constants are final; accumulate runs no steps and lerpState
// returns the newer state. Slice 3 implements both.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */

/** Fixed simulation timestep, in seconds. */
export const DT = 1 / 60;
/** Most fixed steps run per frame, so a slow tablet slows down instead of spiralling. */
export const MAX_STEPS_PER_FRAME = 5;
/** Longest frame time accepted, in seconds. */
export const MAX_FRAME_DT = 0.1;

/**
 * @param {number} acc seconds carried over from the last frame
 * @param {number} frameDt seconds since the last frame
 * @returns {{ readonly steps: number; readonly acc: number }}
 */
export function accumulate(acc, frameDt) {
  void frameDt;
  return { steps: 0, acc };
}

/**
 * @template {BaseVehicleState} S
 * @param {S} prev
 * @param {S} next
 * @param {number} alpha 0..1
 * @returns {S}
 */
export function lerpState(prev, next, alpha) {
  void prev; void alpha;
  return next;
}
