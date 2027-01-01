// golden-pilot.js — the closed-loop "perfect child" controller (design doc, Test strategy §9).
// It follows the co-pilot's current step the way a child following the prompts would, and
// flies the plane with plain feedback on the real state. Pure ES module importing only js/,
// so the same file can be handed to the browser through the test hook's setPilot (slice 12).
//
// Slice 11: the landing steps, from an approach spawn. Slice 12 adds takeoff, cruise and the
// home leg (missionPilot), which steers by the mission (the target card's arrow) between the
// takeoff and landing steps. #58: the co-pilot reaches the landing steps as soon as the plane
// enters the approach corridor (up to 45° off the runway), so missionPilot keeps its own
// intercept steering until the plane is lined up, and only then lets landingPilot steer.
// It never relies on an airborne plane hanging at low speed: it holds the approach speed
// with the throttle (slice 7's vMinAir floor and nose-down assist stay out of its way),
// and it stays under the go-around throttle while it is meant to be landing.

import { TUNING, spawnPlane } from '../../js/vehicles/airplane/dynamics.js';
import { APPROACH, approachFrame, approachStart, glidePathAltitude } from '../../js/world/approach.js';
import { RUNWAY, WORLD } from '../../js/world/terrain.js';
import { landmarkById } from '../../js/core/mission.js';
import { rng } from './rng.js';

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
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

  // Lateral: intercept the centreline through a bank angle (steer). The bank input is a roll
  // rate, so feeding the position error straight into it weaves down the approach, and a
  // touchdown on a slant runs off the side: there is no steering on the ground (#193).
  const bank = steer(s, interceptHeading(f));

  return { throttle, pitch, bank, flaps, gear };
}

const TAKEOFF_ORDER = ['throttleUp', 'reachGreen', 'pullUp', 'gearUp'];

/** Cruise and home-leg gains and targets (slice 12). */
const CRUISE = Object.freeze({
  speed: 58,             // m/s held in cruise (seeds add up to +4)
  clearance: 110,        // m above the highest ground ahead (seeds add up to +30)
  minAlt: 140,           // m, never lower than this in cruise
  lookahead: 1500,       // m of ground ahead that sets the cruise altitude
  sample: 100,           // m between ground samples
  flybyNear: 3,          // landmark radii: this close, it gets under the fly-by ceiling
  flybyMargin: 80,       // m under that ceiling
  vsGain: 0.12,          // (m/s of climb) per metre of altitude error
  maxVs: 8,              // m/s, steepest climb or descent commanded
  bankMaxDeg: 30,        // the steepest bank the pilot asks for
  bankLag: 0.25,         // s to close a bank error at full bank input rate
  turnGain: 1.5,         // bank (radians) per radian of heading error
  joinAim: 3500,         // m before the aim point: nearer than this, the pilot first flies out
  outAim: 5200,          // m before the aim point where it flies out to
  outSide: 1200,         // m beside the centreline where it flies out to
  interceptDeg: 70,      // steepest angle it turns onto the centreline with
  interceptGain: 0.002,  // radians of intercept per metre off the centreline
  onCourseAcross: 300,   // m: closer than this to the centreline...
  onCourseDeg: 45,       // ...and pointing this close to the runway is "on course"
  descendAcross: 60,     // m: established on the centreline, it hands over to the landing pilot
  descendDeg: 10,        // ° heading error allowed there
});

/**
 * @param {number} a radians
 * @returns {number} the same angle in (-π, π]
 */
function wrap(a) {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
}

/**
 * Bank input that turns toward `heading` (a bank angle wanted, then a rate to reach it).
 * @param {PlaneState} s
 * @param {number} heading radians
 * @returns {number}
 */
export function steer(s, heading) {
  const max = CRUISE.bankMaxDeg * DEG;
  const bankWanted = clamp(CRUISE.turnGain * wrap(heading - s.heading), -max, max);
  return clamp((bankWanted - s.bank) / (TUNING.bankRateDeg * DEG * CRUISE.bankLag), -1, 1);
}

/**
 * Pitch input that climbs or descends toward `alt`.
 * @param {PlaneState} s
 * @param {number} alt metres
 * @returns {number}
 */
export function holdAltitude(s, alt) {
  const vsWanted = clamp(CRUISE.vsGain * (alt - s.pos.y), -CRUISE.maxVs, CRUISE.maxVs);
  const pitchWanted = Math.asin(clamp(vsWanted / Math.max(s.speed, 1), -1, 1));
  return clamp((pitchWanted - s.pitch) / (TUNING.pitchRateDeg * DEG * PILOT.pitchLag), -1, 1);
}

/**
 * The highest ground along `heading` over the next `range` metres.
 * @param {PlaneState} s
 * @param {number} heading
 * @param {number} range
 * @returns {number}
 */
function groundAhead(s, heading, range) {
  let top = WORLD.heightAt(s.pos.x, s.pos.z);
  for (let d = CRUISE.sample; d <= range; d += CRUISE.sample) {
    top = Math.max(top, WORLD.heightAt(s.pos.x + Math.sin(heading) * d, s.pos.z + Math.cos(heading) * d));
  }
  return top;
}

/**
 * The input the golden pilot gives on the takeoff step `stepId`: full throttle, pull up
 * once the speed gauge is green, gear up once climbing.
 * @param {PlaneState} s
 * @param {string} stepId
 * @returns {ControlInput}
 */
export function takeoffPilot(s, stepId) {
  const rank = TAKEOFF_ORDER.indexOf(stepId);
  const pitch = s.onGround ? (s.speed >= TUNING.vRotate ? 1 : 0) : holdAltitude(s, s.pos.y + 60);
  return { throttle: 1, pitch, bank: 0, flaps: false, gear: rank < TAKEOFF_ORDER.indexOf('gearUp') || s.onGround };
}

/**
 * The heading the home leg flies: out beside the runway if too near to turn in, otherwise an
 * intercept onto the extended centreline that flattens out as the plane closes on it.
 * @param {PlaneState} s
 * @param {ReturnType<typeof approachFrame>} f the plane's approach frame
 * @returns {number} radians
 */
function homeHeading(s, f) {
  const onCourse = Math.abs(f.across) <= CRUISE.onCourseAcross && Math.abs(f.headingErr) <= CRUISE.onCourseDeg * DEG;
  if (f.toAim < CRUISE.joinAim && !onCourse) {
    const side = f.across < 0 ? -1 : 1;
    const out = approachStart(WORLD);
    const z = out.pos.z - (CRUISE.outAim - APPROACH.startDistance);
    return Math.atan2(side * CRUISE.outSide - s.pos.x, z - s.pos.z);
  }
  return interceptHeading(f);
}

/**
 * The heading that closes on the extended centreline, flattening out as the plane nears it.
 * @param {ReturnType<typeof approachFrame>} f the plane's approach frame
 * @returns {number} radians
 */
function interceptHeading(f) {
  const max = CRUISE.interceptDeg * DEG;
  return APPROACH.heading - clamp(CRUISE.interceptGain * f.across, -max, max);
}

/**
 * The full-mission golden pilot (slice 12): takeoff by the co-pilot's steps, then to the
 * landmark the mission names, then home onto the extended centreline, then the landing
 * steps. Pure and stateless, so the browser can run it through the test hook's setPilot.
 * The seed varies the cruise speed and height, so 3 seeds fly 3 different missions.
 * @param {number} seed
 * @returns {(s: PlaneState, stepId: string, mission: MissionState | null) => ControlInput}
 */
export function missionPilot(seed) {
  const rand = rng(seed);
  rand(); // MINSTD's first draw for a small seed is near 0 for every seed: skip it
  const speed = CRUISE.speed + 4 * rand();
  const clearance = CRUISE.clearance + 30 * rand();
  const throttleFor = (/** @type {PlaneState} */ s) =>
    clamp(speed / TUNING.vMax + PILOT.throttleGain * (speed - s.speed), 0.2, 1);
  return (s, stepId, mission) => {
    if (TAKEOFF_ORDER.includes(stepId)) return takeoffPilot(s, stepId);
    if (LANDING_ORDER.includes(stepId) || stepId === 'end') {
      const input = landingPilot(s, stepId);
      // Up to lineUp the plane may still be turning in from the corridor's edge, where
      // landingPilot's centreline loop (tuned from an on-centreline spawn) would not settle by
      // touchdown: keep the home leg's intercept steering until lineUp is done.
      if (s.onGround || LANDING_ORDER.indexOf(stepId) > LANDING_ORDER.indexOf('lineUp') || stepId === 'end') return input;
      return { ...input, bank: steer(s, homeHeading(s, approachFrame(s.pos, s.heading))) };
    }
    if (mission === null) return takeoffPilot(s, 'gearUp'); // free fly: nothing to fly to
    if (mission.heading === 'landmark') {
      const lm = landmarkById(mission.target);
      if (lm === null) return takeoffPilot(s, 'gearUp');
      const heading = Math.atan2(lm.pos.x - s.pos.x, lm.pos.z - s.pos.z);
      const dist = Math.hypot(lm.pos.x - s.pos.x, lm.pos.z - s.pos.z);
      // The ground only as far as the landmark, so the pilot comes down onto its flat pad.
      const ground = groundAhead(s, heading, Math.min(CRUISE.lookahead, dist));
      let alt = Math.max(ground + clearance, lm.pos.y + CRUISE.minAlt);
      // Close in, under the fly-by ceiling with a margin (the pad there is flat).
      if (dist <= CRUISE.flybyNear * lm.radius) alt = Math.min(alt, lm.pos.y + lm.flybyAltMax - CRUISE.flybyMargin);
      return { throttle: throttleFor(s), pitch: holdAltitude(s, alt), bank: steer(s, heading), flaps: false, gear: false };
    }
    // Home: fly out beside the runway if too near, turn onto the centreline. Entering the
    // approach corridor finishes headHome, so the landing steps take over from there.
    const f = approachFrame(s.pos, s.heading);
    // Already down on the runway, or established on the centreline from beyond the corridor
    // (the co-pilot is still on headHome there): fly the landing as on its descend step.
    if (s.onGround || (f.toAim > -RUNWAY.length && Math.abs(f.across) <= CRUISE.descendAcross
      && Math.abs(f.headingErr) <= CRUISE.descendDeg * DEG)) {
      return landingPilot(s, 'descend');
    }
    const heading = homeHeading(s, f);
    const alt = Math.max(groundAhead(s, heading, CRUISE.lookahead) + clearance, CRUISE.minAlt);
    return { throttle: throttleFor(s), pitch: holdAltitude(s, alt), bank: steer(s, heading), flaps: false, gear: false };
  };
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
