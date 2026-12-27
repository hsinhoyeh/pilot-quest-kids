// quality.js — picks the render tier from the first seconds of frame times. Pure.
// STUB (slice 1): always 'high'. Slice 9 implements the rule.

/** @typedef {import('../../types/contracts.js').Tier} Tier */

/**
 * @param {readonly number[]} frameTimesMs
 * @returns {Tier}
 */
export function chooseTier(frameTimesMs) {
  void frameTimesMs;
  return 'high';
}
