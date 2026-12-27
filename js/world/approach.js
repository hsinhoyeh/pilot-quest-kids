// approach.js — the landing approach to the home runway: aim point, glide path, approach
// start and the corridor where the glide path marker shows. Pure; shared by the flight core
// (bump reset), the landing script, the golden pilot and the view, so they cannot disagree.
//
// Landings use the same direction as takeoffs: from the south, heading north (heading 0),
// so "along the runway" is +z and "across" is +x (east of the centreline).

import { RUNWAY } from './terrain.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** Approach numbers, provisional like TUNING and tuned in playtest. */
export const APPROACH = Object.freeze({
  heading: 0,              // radians: the landing direction, along the runway
  slopeDeg: 3,             // glide path angle
  aimAlong: 200,           // m past the south threshold where the glide path meets the runway
  startDistance: 3000,     // m before the aim point where an approach (and a landing reset) starts
  speed: 46,               // m/s at the approach start: slow, but well above the no-stall floor
  corridorLength: 6000,    // m before the aim point where the glide path marker shows
  corridorHalfWidth: 600,  // m either side of the centreline
  corridorHeadingDeg: 45,  // largest heading error that still counts as "coming in"
  markerSpacing: 250,      // m between glide path marker rings
});

const DEG = Math.PI / 180;

/** z of the aim point on the runway centreline. */
const AIM_Z = -RUNWAY.length / 2 + APPROACH.aimAlong;

/**
 * @param {number} a radians
 * @returns {number} the same angle in (-π, π]
 */
function wrap(a) {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
}

/**
 * Where a position sits relative to the approach.
 * @param {Vec3} pos
 * @param {number} heading
 * @returns {{ readonly toAim: number; readonly across: number; readonly headingErr: number }}
 *   `toAim` metres still to fly to the aim point (negative once past it), `across` metres east
 *   of the centreline, `headingErr` radians from the landing direction in (-π, π].
 */
export function approachFrame(pos, heading) {
  return { toAim: AIM_Z - pos.z, across: pos.x, headingErr: wrap(heading - APPROACH.heading) };
}

/**
 * Glide path altitude `toAim` metres before the aim point.
 * @param {WorldQuery} world
 * @param {number} toAim
 * @returns {number}
 */
export function glidePathAltitude(world, toAim) {
  return world.heightAt(0, AIM_Z) + Math.max(0, toAim) * Math.tan(APPROACH.slopeDeg * DEG);
}

/**
 * The start of the approach: on the glide path and the extended centreline, facing the
 * runway, slow and airborne. A landing bump resets here.
 * @param {WorldQuery} world
 * @returns {SpawnPoint}
 */
export function approachStart(world) {
  const d = APPROACH.startDistance;
  return {
    pos: { x: 0, y: glidePathAltitude(world, d), z: AIM_Z - d },
    heading: APPROACH.heading,
    airborne: true,
    speed: APPROACH.speed,
  };
}

/**
 * Whether the glide path marker should show: airborne, before the aim point, inside the
 * corridor and pointing roughly at the runway.
 * @param {BaseVehicleState} s
 * @returns {boolean}
 */
export function inApproachCorridor(s) {
  if (s.onGround) return false;
  const f = approachFrame(s.pos, s.heading);
  return f.toAim > 0 && f.toAim <= APPROACH.corridorLength
    && Math.abs(f.across) <= APPROACH.corridorHalfWidth
    && Math.abs(f.headingErr) <= APPROACH.corridorHeadingDeg * DEG;
}

/**
 * Points along the glide path for the marker rings, from the corridor's far end to just
 * before the aim point.
 * @param {WorldQuery} world
 * @returns {readonly Vec3[]}
 */
export function glidePathMarkers(world) {
  /** @type {Vec3[]} */
  const points = [];
  for (let d = APPROACH.corridorLength; d >= APPROACH.markerSpacing; d -= APPROACH.markerSpacing) {
    points.push({ x: 0, y: glidePathAltitude(world, d), z: AIM_Z - d });
  }
  return points;
}
