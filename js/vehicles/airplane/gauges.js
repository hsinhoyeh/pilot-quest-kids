// gauges.js — speed and altitude readings with zones for the HUD. Pure.
// STUB (slice 1): both gauges always read green. Slice 8 adds the zones.

import { TUNING } from './dynamics.js';

/** @typedef {import('../../../types/contracts.js').GaugeReading} GaugeReading */
/** @typedef {import('../../../types/contracts.js').Phase} Phase */
/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */

/**
 * @param {PlaneState} s
 * @param {Phase} phase
 * @returns {readonly GaugeReading[]}
 */
export function planeGauges(s, phase) {
  void phase;
  return [
    { kind: 'speed', value: s.speed, max: TUNING.vMax, zone: 'green' },
    { kind: 'altitude', value: s.pos.y, max: TUNING.ceiling, zone: 'green' },
  ];
}
