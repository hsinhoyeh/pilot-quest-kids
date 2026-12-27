// terrain.js — the world's ground, shared by the flight core and the view so the
// physics ground and the drawn ground cannot disagree. Pure.
// STUB (slice 1): flat ground and no runway. Slice 3 adds the runway, slice 9 the hills.

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */

/** Half the side of the 24 km square world, in metres. */
export const HALF_SIZE = 12000;

/** The home runway, centred on the origin, running along +z. */
export const RUNWAY = /** @type {const} */ ({ length: 1200, width: 45 });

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
 * Ground height in metres at (x, z).
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function heightAt(x, z) {
  void x; void z;
  return 0;
}

/**
 * Position on the runway (metres along and across its centreline), or null off it.
 * @param {number} x
 * @param {number} z
 * @returns {{ readonly along: number; readonly across: number } | null}
 */
export function runwayAt(x, z) {
  void x; void z;
  return null;
}

/** @type {WorldQuery} */
export const WORLD = { heightAt, runwayAt, halfSize: HALF_SIZE };
