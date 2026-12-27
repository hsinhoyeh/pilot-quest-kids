// gauges.js — the ship's speed and altitude readings with zones for the HUD (#70). Pure.
// Speed: leaving the harbor (takeoff phase) green is a harbor speed and red is racing past
// the quay; at sea (cruise) every speed is green; on the docking steps (landing phase) green
// is a soft dock's speed (DOCK_TUNING.softSpeedMax), yellow a little over and red a hard bump.
// A ship floats, so its altitude reads zero and stays green.

import { TUNING } from './dynamics.js';
import { DOCK_TUNING } from './docking.js';

/** @typedef {import('../../../types/contracts.js').GaugeReading} GaugeReading */
/** @typedef {import('../../../types/contracts.js').Phase} Phase */
/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').Zone} Zone */

/** Zone thresholds in m/s, provisional like TUNING and tuned in playtest. */
export const SHIP_GAUGE_TUNING = Object.freeze({
  harborGreen: 8,   // leaving the harbor: green up to this
  harborYellow: 12, // ...yellow up to this, red above
  dockYellow: 5,    // docking: green up to the soft dock speed, yellow up to this, red above
});

/**
 * @param {number} speed
 * @param {Phase} phase
 * @returns {Zone}
 */
function speedZone(speed, phase) {
  if (phase === 'takeoff') {
    if (speed <= SHIP_GAUGE_TUNING.harborGreen) return 'green';
    return speed <= SHIP_GAUGE_TUNING.harborYellow ? 'yellow' : 'red';
  }
  if (phase === 'landing') {
    if (speed <= DOCK_TUNING.softSpeedMax) return 'green';
    return speed <= SHIP_GAUGE_TUNING.dockYellow ? 'yellow' : 'red';
  }
  return 'green';
}

/**
 * @param {ShipState} s
 * @param {Phase} phase
 * @returns {readonly GaugeReading[]}
 */
export function shipGauges(s, phase) {
  return [
    { kind: 'speed', value: s.speed, max: TUNING.vMax, zone: speedZone(s.speed, phase) },
    { kind: 'altitude', value: 0, max: 1, zone: 'green' },
  ];
}
