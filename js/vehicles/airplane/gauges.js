// gauges.js — speed and altitude readings with zones for the HUD. Pure.
// Speed: on takeoff green means "fast enough to lift off" (the co-pilot's "wait for the green
// zone"); on landing green is the approach speed and red is past the soft-landing limit.
// Altitude is green until the plane nears the ceiling.

import { TUNING } from './dynamics.js';
import { LANDING_TUNING } from './guidance.js';

/** @typedef {import('../../../types/contracts.js').GaugeReading} GaugeReading */
/** @typedef {import('../../../types/contracts.js').Phase} Phase */
/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').Zone} Zone */

/** Zone thresholds, provisional like TUNING and tuned in playtest. */
export const GAUGE_TUNING = Object.freeze({
  takeoffYellowFrac: 0.5, // takeoff: yellow from this fraction of the rotate speed, red below it
  ceilingYellow: 200,     // m below the ceiling where the altitude gauge turns yellow
  ceilingRed: 50,         // m below the ceiling where it turns red
});

/**
 * @param {number} speed
 * @param {Phase} phase
 * @returns {Zone}
 */
function speedZone(speed, phase) {
  if (phase === 'takeoff') {
    if (speed >= TUNING.vRotate) return 'green';
    return speed >= TUNING.vRotate * GAUGE_TUNING.takeoffYellowFrac ? 'yellow' : 'red';
  }
  if (phase === 'landing') {
    if (speed <= LANDING_TUNING.approachSpeedMax) return 'green';
    return speed <= TUNING.softSpeedMax ? 'yellow' : 'red';
  }
  return 'green';
}

/**
 * @param {number} altitude
 * @returns {Zone}
 */
function altitudeZone(altitude) {
  if (altitude >= TUNING.ceiling - GAUGE_TUNING.ceilingRed) return 'red';
  return altitude >= TUNING.ceiling - GAUGE_TUNING.ceilingYellow ? 'yellow' : 'green';
}

/**
 * @param {PlaneState} s
 * @param {Phase} phase
 * @returns {readonly GaugeReading[]}
 */
export function planeGauges(s, phase) {
  return [
    { kind: 'speed', value: s.speed, max: TUNING.vMax, zone: speedZone(s.speed, phase) },
    { kind: 'altitude', value: s.pos.y, max: TUNING.ceiling, zone: altitudeZone(s.pos.y) },
  ];
}
