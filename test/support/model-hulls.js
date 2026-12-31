// Every ship model's hull as the tests see it (vehicle models design, test strategy 3 and 6):
// half sizes and the eight hull points written out as literals, so a guard checks each model
// against its own hull and never against a number read from js/vehicles/ship/. The `ship`
// entry is the cruise ship of test/support/ship-hull.js (80 m × 20 m); the `ferry` entry is
// the design's 30 × 8 half sizes (60 m × 16 m); the `container` entry 38 × 9 (76 m × 18 m); the `tug` entry the tugboat's 15 × 6 (30 m × 12 m, #153); the `tallship` entry 36 × 8 (72 m × 16 m). Points: [along (+ = forward), across
// (+ = starboard)] in metres from the centre: bow, stern, both beams, the four quarters.

import { hullPointAt } from './ship-hull.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * @typedef {object} ModelHull
 * @property {number} halfLength m, centre to bow
 * @property {number} halfBeam m, centre to either side
 * @property {ReadonlyArray<readonly [number, number]>} points the eight hull points
 */

/** @type {Readonly<Record<string, Readonly<ModelHull>>>} */
export const MODEL_HULLS = Object.freeze({
  ship: Object.freeze({
    halfLength: 40,
    halfBeam: 10,
    points: /** @type {ReadonlyArray<readonly [number, number]>} */ (Object.freeze([[40, 0], [-40, 0], [0, 10], [0, -10], [24, 10], [24, -10], [-24, 10], [-24, -10]])),
  }),
  ferry: Object.freeze({
    halfLength: 30,
    halfBeam: 8,
    points: /** @type {ReadonlyArray<readonly [number, number]>} */ (Object.freeze([[30, 0], [-30, 0], [0, 8], [0, -8], [18, 8], [18, -8], [-18, 8], [-18, -8]])),
  }),
  // The container ship (#151): 38 × 9 half sizes (76 m × 18 m), no longer and no wider than the cruise ship.
  container: Object.freeze({
    halfLength: 38,
    halfBeam: 9,
    points: /** @type {ReadonlyArray<readonly [number, number]>} */ (Object.freeze([[38, 0], [-38, 0], [0, 9], [0, -9], [22.8, 9], [22.8, -9], [-22.8, 9], [-22.8, -9]])),
  }),
  tug: Object.freeze({
    halfLength: 15,
    halfBeam: 6,
    points: /** @type {ReadonlyArray<readonly [number, number]>} */ (Object.freeze([[15, 0], [-15, 0], [0, 6], [0, -6], [9, 6], [9, -6], [-9, 6], [-9, -6]])),
  }),
  // The tall ship (#152): 36 × 8 half sizes (72 m × 16 m), no longer and no wider than the cruise ship.
  tallship: Object.freeze({
    halfLength: 36,
    halfBeam: 8,
    points: /** @type {ReadonlyArray<readonly [number, number]>} */ (Object.freeze([[36, 0], [-36, 0], [0, 8], [0, -8], [21.6, 8], [21.6, -8], [-21.6, 8], [-21.6, -8]])),
  }),
});

/**
 * The hull fixture of a ship model; an id with no fixture throws, so a new ship model cannot
 * run a hull guard without its own literal hull.
 * @param {string} id
 * @returns {Readonly<ModelHull>}
 */
export function hullOf(id) {
  const h = Object.hasOwn(MODEL_HULLS, id) ? MODEL_HULLS[id] : undefined;
  if (!h) throw new Error(`test/support/model-hulls.js: no hull for ship model "${id}"`);
  return h;
}

/**
 * Every point of a model's hull on water, for a ship at its pose.
 * @param {WorldQuery} world
 * @param {Readonly<ModelHull>} hull
 * @param {{ readonly pos: { readonly x: number; readonly z: number }; readonly heading: number }} s
 * @returns {boolean}
 */
export const modelHullAfloat = (world, hull, s) => hull.points.every((p) => world.isWater(...hullPointAt(s.pos.x, s.pos.z, s.heading, p)));
