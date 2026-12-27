// golden-pilot.js — the closed-loop "perfect child" controller (design doc, Test strategy §9).
// It follows the co-pilot's current step the way a child following the prompts would, and
// flies the plane with plain feedback on the real state. Pure ES module importing only js/,
// so the same file can be handed to the browser through the test hook's setPilot (slice 12).
//
// Slice 11: the landing steps, from an approach spawn. Slice 12 adds takeoff and cruise.
// It never relies on an airborne plane hanging at low speed: it holds the approach speed
// with the throttle (slice 7's vMinAir floor and nose-down assist stay out of its way),
// and it stays under the go-around throttle while it is meant to be landing.

import { TUNING, spawnPlane } from '../../js/vehicles/airplane/dynamics.js';
import { APPROACH, approachFrame, approachStart, glidePathAltitude } from '../../js/world/approach.js';
import { WORLD } from '../../js/world/terrain.js';
import { rng } from './rng.js';

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').PlaneState} PlaneState */

const DEG = Math.PI / 180;
const LANDING_ORDER = ['slowDown', 'gearDown', 'flaps', 'lineUp', 'descend', 'touchdown', 'stop'];

/** Pilot gains and targets. */
const PILOT = Object.freeze({
  approachSpeed: 46,   // m/s held on the glide path
  flareSpeed: 42,      // m/s held in the flare: above vRotate, well above vMinAir
  flareHeight: 6,      // m above the ground where the flare starts
  maxSink: 4,          // m/s, steepest descent commanded
  pathGain: 0.15,      // (m/s of climb) per metre below the glide path
  flareGain: 0.5,      // (m/s of sink) per metre above the ground in the flare
  flareSinkMin: 1,     // m/s, sink held at the bottom of the flare
  pitchLag: 0.25,      // s to close a pitch error at full pitch input rate
  throttleBase: 0.42,  // roughly what holds the approach speed on a 3° path
  throttleGain: 0.08,  // throttle per m/s of speed error
  throttleMax: 0.75,   // below the 0.8 go-around threshold
  throttleSlow: 0.1,   // while slowing down
  bankGain: 0.01,      // bank input per metre off the centreline (used once slice 7 banks)
  headingGain: 2,      // bank input per radian of heading error
});

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * The input the golden pilot gives on the landing step `stepId`.
 * @param {PlaneState} s
 * @param {string} stepId the co-pilot's current step ('end' once the script is finished)
 * @returns {ControlInput}
 */
export function landingPilot(s, stepId) {
  const rank = stepId === 'end' ? LANDING_ORDER.length : LANDING_ORDER.indexOf(stepId);
  const gear = rank >= LANDING_ORDER.indexOf('gearDown');
  const flaps = rank >= LANDING_ORDER.indexOf('flaps');
  // On the ground: idle and nose neutral, so the plane rolls out and never lifts off again.
  if (s.onGround) return { throttle: 0, pitch: 0, bank: 0, flaps, gear };

  const f = approachFrame(s.pos, s.heading);
  const agl = s.pos.y - WORLD.heightAt(s.pos.x, s.pos.z);
  const flaring = agl <= PILOT.flareHeight;

  // Vertical: level until told to descend, then the glide path (never climbing to it), then flare.
  let vsWanted = 0;
  if (rank >= LANDING_ORDER.indexOf('descend')) {
    if (flaring) {
      vsWanted = -Math.max(PILOT.flareSinkMin, PILOT.flareGain * agl);
    } else {
      const pathVs = -s.speed * Math.sin(APPROACH.slopeDeg * DEG);
      const err = glidePathAltitude(WORLD, f.toAim) - s.pos.y;
      vsWanted = clamp(pathVs + PILOT.pathGain * err, -PILOT.maxSink, 0);
    }
  }
  const pitchWanted = Math.asin(clamp(vsWanted / Math.max(s.speed, 1), -1, 1));
  const pitch = clamp((pitchWanted - s.pitch) / (TUNING.pitchRateDeg * DEG * PILOT.pitchLag), -1, 1);

  // Speed: idle-ish until slowed down, then hold the approach (or flare) speed.
  const target = flaring ? PILOT.flareSpeed : PILOT.approachSpeed;
  const throttle = rank <= LANDING_ORDER.indexOf('slowDown')
    ? PILOT.throttleSlow
    : clamp(PILOT.throttleBase + PILOT.throttleGain * (target - s.speed), 0, PILOT.throttleMax);

  // Lateral: steer onto the centreline. A no-op until slice 7 makes bank turn the plane.
  const bank = clamp(-PILOT.bankGain * f.across - PILOT.headingGain * f.headingErr, -1, 1);

  return { throttle, pitch, bank, flaps, gear };
}

/**
 * A seeded approach spawn: along the extended centreline, somewhat off the glide path and
 * too fast, as if arriving from cruise. Seeds vary the distance, the height and the speed.
 * @param {number} seed
 * @returns {PlaneState}
 */
export function spawnOnApproach(seed) {
  const rand = rng(seed);
  const base = approachStart(WORLD);
  const extra = -500 + 1000 * rand();           // m further out (or nearer)
  const toAim = APPROACH.startDistance + extra;
  const dy = -15 + 40 * rand();                 // m above (or below) the glide path
  const speed = 55 + 10 * rand();               // m/s, faster than the approach speed
  const pos = { x: 0, y: glidePathAltitude(WORLD, toAim) + dy, z: base.pos.z - extra };
  return { ...spawnPlane({ pos, heading: base.heading, airborne: true, speed }), gear: false };
}
