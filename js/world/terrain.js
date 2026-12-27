// terrain.js — the world's ground, shared by the flight core and the view so the
// physics ground and the drawn ground cannot disagree. Pure.
// Axes: x east, y up, z north (metres).
//
// heightAt is an analytic sum of sines (design doc, component 5): rolling hills inland,
// flat meadows where the sum dips below zero, the home field and every landmark pad
// flattened to y = 0, and ocean at the edges of the 24 km square.

import { LANDMARKS } from './landmarks.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */

/** Half the side of the 24 km square world, in metres. */
export const HALF_SIZE = 12000;

/** The home runway, centred on the origin, running north along +z. */
export const RUNWAY = /** @type {const} */ ({ length: 1200, width: 45 });

/** Ground inside this distance of a landmark is exactly flat, so the model sits on it. */
export const PAD_RADIUS = 300;
/** Distance over which a pad blends back into the hills. */
const PAD_BLEND = 700;
/** Ground inside this distance of the runway strip is exactly flat. */
const HOME_FLAT = 400;
/** Distance over which the home field blends back into the hills; keeps the climb-out clear. */
const HOME_BLEND = 2600;
/** Where the coast starts (distance from the centre along the larger axis) and the sea floor. */
const COAST_START = 9800;
const COAST_END = 11200;
const SEA_FLOOR = -12;
/** Hills never rise above this, whatever the sines add up to. */
export const MAX_HILL = 380;

/**
 * Where a takeoff starts: the threshold end of the home runway, facing along it.
 * @type {SpawnPoint}
 */
export const HOME_RUNWAY_START = {
  pos: { x: 0, y: 0, z: -RUNWAY.length / 2 + 50 },
  heading: 0,
  airborne: false,
};

/**
 * 0 at or below `a`, 1 at or above `b`, smooth in between.
 * @param {number} a
 * @param {number} b
 * @param {number} v
 * @returns {number}
 */
function smoothstep(a, b, v) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The raw hills: a few sines at different scales, clamped to [0, MAX_HILL].
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function hills(x, z) {
  const h = 70
    + 110 * Math.sin(x * 0.00042 + 0.3) * Math.cos(z * 0.00051 - 0.7)
    + 55 * Math.sin(x * 0.0011 + z * 0.0009 + 1.9)
    + 22 * Math.sin(z * 0.0027 + 0.4) * Math.cos(x * 0.0019 - 1.2);
  return Math.min(MAX_HILL, Math.max(0, h));
}

/**
 * 0 on the home field and the landmark pads, rising to 1 where the hills are free.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function landMask(x, z) {
  const dx = Math.max(0, Math.abs(x) - RUNWAY.width / 2);
  const dz = Math.max(0, Math.abs(z) - RUNWAY.length / 2);
  let mask = smoothstep(HOME_FLAT, HOME_FLAT + HOME_BLEND, Math.hypot(dx, dz));
  for (const lm of LANDMARKS) {
    const d = Math.hypot(x - lm.pos.x, z - lm.pos.z);
    if (d < PAD_RADIUS + PAD_BLEND) mask = Math.min(mask, smoothstep(PAD_RADIUS, PAD_RADIUS + PAD_BLEND, d));
  }
  return mask;
}

/**
 * Ground height in metres at (x, z). Negative is under the sea.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function heightAt(x, z) {
  const land = hills(x, z) * landMask(x, z);
  const sea = smoothstep(COAST_START, COAST_END, Math.max(Math.abs(x), Math.abs(z)));
  return land * (1 - sea) + SEA_FLOOR * sea;
}

/**
 * Position on the runway, or null off it: `along` is metres from the start threshold
 * (the south end, z = -length/2) and `across` metres east of the centreline.
 * Edges and thresholds count as on the runway.
 * @param {number} x
 * @param {number} z
 * @returns {{ readonly along: number; readonly across: number } | null}
 */
export function runwayAt(x, z) {
  const along = z + RUNWAY.length / 2;
  if (along < 0 || along > RUNWAY.length || Math.abs(x) > RUNWAY.width / 2) return null;
  return { along, across: x };
}

/** @type {WorldQuery} */
export const WORLD = { heightAt, runwayAt, halfSize: HALF_SIZE, maxHeight: MAX_HILL };
