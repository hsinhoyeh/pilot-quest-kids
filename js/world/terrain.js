// terrain.js — the world's ground, shared by the flight core and the view so the
// physics ground and the drawn ground cannot disagree. Pure.
// Axes: x east, y up, z north (metres).
//
// heightAt is an analytic sum of sines (design doc, component 5): rolling hills inland,
// flat meadows where the sum dips below zero, the home field and every landmark pad
// flattened to y = 0, and ocean at the edges of the 24 km square.
//
// Water (#67, ship slice 1): the sea is wherever the ground lies below WATER_LEVEL, the
// shore is that contour, and the harbor is a quay on the straight meadow coast in the west.
// None of it changes heightAt, so the airplane's world is the same ground as before.

import { buildingsFor } from './buildings.js';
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
export const HOME_FLAT = 400;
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

// ---- water, shore and harbor (#67) -------------------------------------------

/**
 * The water surface, in metres. Ground below it is sea. It is the height below which the
 * terrain mesh already colours a cell as sea (js/view/terrain-mesh.js), so the shore the
 * ship meets is the coast the plane sees: land at y = 0 (meadows, runway, pads) stays dry.
 */
export const WATER_LEVEL = -1;

/**
 * True where the ground is below the water surface: open sea a ship can sail on.
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
export function isWater(x, z) {
  return heightAt(x, z) < WATER_LEVEL;
}

/** Grid step, in metres, of the shoreline sampling behind distanceToShore. */
const SHORE_GRID = 50;
/**
 * distanceToShore is within this many metres of the true distance to the waterline. The
 * sampled shore is straight within each grid cell, so it is within a couple of metres along a
 * gently curving coast and furthest off where the square sea meets flat land in a sharp corner
 * (the (+x, -z) corner): there the cell cuts the corner off, up to SHORE_GRID / sqrt(2) ≈ 35.4 m
 * (34.2 m measured). 40 m covers that with room for the bisection.
 */
export const SHORE_TOLERANCE = 40;

/**
 * The point on the segment from (x0, z0) (water state `w0`) to (x1, z1) where the water
 * state flips, by bisection to well under a metre.
 * @param {number} x0
 * @param {number} z0
 * @param {number} x1
 * @param {number} z1
 * @param {boolean} w0
 * @returns {readonly [number, number]}
 */
function crossing(x0, z0, x1, z1, w0) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 7; i++) {
    const m = (lo + hi) / 2;
    if (isWater(x0 + (x1 - x0) * m, z0 + (z1 - z0) * m) === w0) lo = m; else hi = m;
  }
  const m = (lo + hi) / 2;
  return [x0 + (x1 - x0) * m, z0 + (z1 - z0) * m];
}

/**
 * The shoreline as straight segments, flat [ax, az, bx, bz, ...]: marching squares over a
 * SHORE_GRID grid, each cell's segment joining the points where its edges cross the
 * waterline. Only the coastal band where the answer can go either way is evaluated.
 * @returns {Float64Array}
 */
function sampleShore() {
  const n = Math.ceil(COAST_END / SHORE_GRID) + 1;
  const g = SHORE_GRID;
  // Hills are never below 0, so ground is under water only where the sea blend alone pulls
  // it below the water level: past `dry`. Past COAST_END it is all sea floor.
  let lo = COAST_START;
  let hi = COAST_END;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (SEA_FLOOR * smoothstep(COAST_START, COAST_END, m) < WATER_LEVEL) hi = m; else lo = m;
  }
  const dry = lo - g;
  /** @type {(j: number) => boolean[]} */
  const waterRow = (j) => {
    /** @type {boolean[]} */
    const row = [];
    for (let i = -n; i <= n; i++) {
      const x = i * g;
      const z = j * g;
      const r = Math.max(Math.abs(x), Math.abs(z));
      row.push(r >= COAST_END || (r > dry && isWater(x, z)));
    }
    return row;
  };
  /** @typedef {readonly [number, number] | null} Cross */
  /** @type {(row: boolean[], j: number) => Cross[]} edges along a row, i to i + 1 */
  const rowCrossings = (row, j) => row.slice(0, -1).map((w, k) => (
    w === row[k + 1] ? null : crossing((k - n) * g, j * g, (k - n + 1) * g, j * g, w)));

  /** @type {number[]} */
  const out = [];
  let lower = waterRow(-n);
  let lowerX = rowCrossings(lower, -n);
  for (let j = -n; j < n; j++) {
    const upper = waterRow(j + 1);
    const upperX = rowCrossings(upper, j + 1);
    /** @type {Cross[]} edges between the rows, column by column */
    const colX = lower.map((w, k) => (
      w === upper[k] ? null : crossing((k - n) * g, j * g, (k - n) * g, (j + 1) * g, w)));
    for (let k = 0; k < 2 * n; k++) {
      const pts = [lowerX[k], colX[k + 1], upperX[k], colX[k]].filter((p) => p != null);
      for (let q = 0; q + 1 < pts.length; q += 2) {
        const a = /** @type {readonly [number, number]} */ (pts[q]);
        const b = /** @type {readonly [number, number]} */ (pts[q + 1]);
        out.push(a[0], a[1], b[0], b[1]);
      }
    }
    lower = upper;
    lowerX = upperX;
  }
  return Float64Array.from(out);
}

/** @type {Float64Array | null} */
let shore = null;
/** How many times the shoreline was sampled (0 or 1): lets a test prove the warm-up worked. */
let samples = 0;

/**
 * @returns {Float64Array} the sampled shoreline, sampling it on the first call
 */
function shoreline() {
  if (shore === null) {
    shore = sampleShore();
    samples++;
  }
  return shore;
}

/**
 * Samples the shoreline now (~300 ms cold), so no later distanceToShore call pays for it.
 * Call it outside the frame loop: the ship calls it at spawn (#68). Idempotent.
 */
export function warmShore() {
  shoreline();
}

/**
 * The shoreline distanceToShore measures to, as flat [ax, az, bx, bz, ...] segments: the same
 * array, not a copy, so treat it as read-only. Sampled on first use, like distanceToShore; the
 * ship has already sampled it at spawn. The radar draws its coast from it (js/core/instruments.js).
 * @returns {Float64Array}
 */
export function shoreSegments() {
  return shoreline();
}

/** @returns {number} how many times the shoreline has been sampled (0 before warm-up, then 1) */
export function shoreSampleCount() {
  return samples;
}

/**
 * Metres from (x, z) to the nearest shore (the waterline), from the water or from land,
 * within SHORE_TOLERANCE. The shoreline is sampled once, on first use (or by warmShore), so
 * the airplane, which never asks, never pays for it.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function distanceToShore(x, z) {
  const shore = shoreline();
  let best = Infinity;
  for (let k = 0; k < shore.length; k += 4) {
    const ax = /** @type {number} */ (shore[k]);
    const az = /** @type {number} */ (shore[k + 1]);
    const ux = /** @type {number} */ (shore[k + 2]) - ax;
    const uz = /** @type {number} */ (shore[k + 3]) - az;
    const len2 = ux * ux + uz * uz;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / len2)) : 0;
    const dx = ax + ux * t - x;
    const dz = az + uz * t - z;
    best = Math.min(best, dx * dx + dz * dz);
  }
  return Math.sqrt(best);
}

/**
 * The harbor: a quay on the west coast, where a flat meadow meets the sea in a straight
 * north-south shoreline (x = -10048.5 m for z from -6500 to -4000), far from the home runway
 * and every landmark pad. `heading` points out to sea (west).
 */
export const HARBOR = /** @type {const} */ ({
  quay: { x: -10048.5, y: 0, z: -5500 },
  heading: -Math.PI / 2,
});

/**
 * Where a ship starts: afloat on the water surface 150 m off the quay, stopped, bow out to sea.
 * @type {SpawnPoint}
 */
export const HARBOR_SPAWN = {
  pos: { x: HARBOR.quay.x - 150, y: WATER_LEVEL, z: HARBOR.quay.z },
  heading: HARBOR.heading,
  airborne: false,
  speed: 0,
};

/** @type {WorldQuery} */
export const WORLD = {
  heightAt, runwayAt, halfSize: HALF_SIZE, maxHeight: MAX_HILL,
  isWater, distanceToShore, harborSpawn: HARBOR_SPAWN,
  buildings: buildingsFor,
};
