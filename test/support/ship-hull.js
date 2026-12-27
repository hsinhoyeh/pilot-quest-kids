// The ship's hull as the tests see it (#68): an 80 m × 20 m hull, written out here as
// literals so the "hull never on land" oracle does not shrink when dynamics.js does. These are
// the design doc's eight hull points: bow, stern, both sides amidships and the four quarters.

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** @typedef {'bow' | 'stern' | 'starboard beam' | 'port beam' | 'starboard bow quarter' | 'port bow quarter' | 'starboard stern quarter' | 'port stern quarter'} HullPointName */

/**
 * Named hull points: [along (+ = forward), across (+ = starboard)] in metres from the centre.
 * @type {Readonly<Record<HullPointName, readonly [number, number]>>}
 */
export const HULL = Object.freeze({
  bow: [40, 0],
  stern: [-40, 0],
  'starboard beam': [0, 10],
  'port beam': [0, -10],
  'starboard bow quarter': [24, 10],
  'port bow quarter': [24, -10],
  'starboard stern quarter': [-24, 10],
  'port stern quarter': [-24, -10],
});

/**
 * A hull point in world coordinates for a ship centred at (x, z) with `heading` (radians
 * clockwise from north; heading 0 sails along +z).
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {readonly [number, number]} point
 * @returns {[number, number]}
 */
export function hullPointAt(x, z, heading, [along, across]) {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  return [x + fx * along + fz * across, z + fz * along - fx * across];
}

/**
 * The names of the hull points on land for a ship at (x, z, heading), in HULL order.
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {string[]}
 */
export function hullOnLand(world, x, z, heading) {
  return Object.entries(HULL)
    .filter(([, p]) => !world.isWater(...hullPointAt(x, z, heading, p)))
    .map(([name]) => name);
}

/**
 * Every hull point of the ship on water.
 * @param {WorldQuery} world
 * @param {{ readonly pos: { readonly x: number; readonly z: number }; readonly heading: number }} s
 * @returns {boolean}
 */
export const hullAfloat = (world, s) => hullOnLand(world, s.pos.x, s.pos.z, s.heading).length === 0;
