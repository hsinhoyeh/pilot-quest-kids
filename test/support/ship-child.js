// The scripted ship child (#70, shared since #72): a seeded child who does only what the
// co-pilot's current prompt says and steers only by the HUD arrow. The Node docking flight
// test, the ship golden test and the ship e2e (in the page, through the test hook) all sail
// with it. Pure: it never reads the target, the docks or the mission.

import { NEUTRAL_INPUT } from '../../js/core/input-map.js';
import { rng } from './rng.js';

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * The scripted child, seeded: how hard it pushes the throttle at sea, how much rudder it
 * gives per degree of arrow, and how slowly it comes into the dock all vary with the seed.
 * It reads only the co-pilot's current step and the HUD arrow (degrees, + = right).
 * @param {number} seed
 * @returns {(stepId: string, arrowDeg: number | null) => ControlInput}
 */
export function scriptedChild(seed) {
  const rand = rng(seed);
  rand(); // MINSTD's first draw for a small seed is near 0 for every seed: skip it
  const cruise = 0.7 + 0.3 * rand();     // throttle at sea
  const gain = 1 / (20 + 15 * rand());   // rudder per degree of arrow
  const creep = 0.08 + 0.06 * rand();    // throttle into the dock (1.3 to 2.2 m/s)
  /** @param {number | null} a */
  const steer = (a) => clamp((a ?? 0) * gain, -1, 1);
  return (stepId, arrowDeg) => {
    switch (stepId) {
      case 'castOff': return { ...NEUTRAL_INPUT, throttle: 0.4 };                // "push the throttle up a little"
      case 'leaveHarbor': return { ...NEUTRAL_INPUT, throttle: 0.6 };            // "sail straight out to sea"
      case 'turnToTarget': case 'sailToTarget': return { ...NEUTRAL_INPUT, throttle: cruise, bank: steer(arrowDeg) };
      case 'slowDown': return { ...NEUTRAL_INPUT, throttle: creep, bank: steer(arrowDeg) }; // "pull the throttle down"
      case 'lineUp': case 'dock': return { ...NEUTRAL_INPUT, throttle: creep, bank: steer(arrowDeg) };
      default: return { ...NEUTRAL_INPUT, throttle: 0, bank: steer(arrowDeg) }; // "throttle down and stop"
    }
  };
}
