// terrain.js — the world's ground, shared by the flight core and the view so the
// physics ground and the drawn ground cannot disagree. Pure.
// Axes: x east, y up, z north (metres). Flat ground for now; slice 9 adds the hills.

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */

/** Half the side of the 24 km square world, in metres. */
export const HALF_SIZE = 12000;

/** The home runway, centred on the origin, running north along +z. */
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
export const WORLD = { heightAt, runwayAt, halfSize: HALF_SIZE };
