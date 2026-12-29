// ship-pads.js — ship-only coastal pads (#69, owner decision 2026-12-28). Pure data.
// Every landmark pad in landmarks.js is 2.4 to 6.4 km inland, out of a ship's reach, so the
// four coastal landmarks get a second pad on the straight meadow coast in the west, beside the
// harbor (terrain.js HARBOR, x ≈ -10,048.5 m, z = -5,500 m). Each pad is where the same
// landmark model stands, and its dock is where a ship moors alongside, on the water a few
// metres off the shore, lying along the coast (the quay's line runs north-south). The ship
// may moor bow north or bow south (docking.js accepts either), and it sails in from whichever
// end of the quay is nearer to it. One passport stamp per landmark id, across
// vehicles: a ship pad stamps the same id as the airplane's pad.
//
// Data only: heightAt does not change. The pads sit where the coast meadow is already flat
// (ground within half a metre of 0 out to SHIP_PAD_RADIUS), so the airplane's ground and its
// landmark pads are untouched (#67's promise). test/ship-pads.test.js proves the flat ground,
// the dock on water with the whole hull afloat, and a sea route from the harbor spawn.
// Axes: x east, y up, z north (metres); heading radians clockwise from north.

import { WATER_LEVEL } from './terrain.js';

/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */

/**
 * @typedef {object} ShipPad
 * @property {LandmarkId} landmarkId the landmark (and passport stamp) this pad stands for
 * @property {Vec3} pos where the landmark model stands, on the ground (y = heightAt)
 * @property {Vec3} dockPos where a moored ship's centre sits, on the water surface
 * @property {number} dockHeading the quay's line, as a heading (radians clockwise from north): a
 *   ship moored alongside is soft-docked within 20° of this heading or of its reverse, so bow
 *   north (0) or bow south (π) both count (`softContact` in js/vehicles/ship/docking.js)
 */

/** Ground is flat (within half a metre) out to this distance of a ship pad: room for the model. */
export const SHIP_PAD_RADIUS = 150;

/** The straight west coast's waterline here (terrain.js HARBOR.quay.x). */
const SHORE_X = -10048.5;
/** Pads stand this far inland of the waterline, on the flat meadow. */
const PAD_X = -9800;
/** A moored ship's centre: half its beam (10 m) plus 15 m of water off the waterline. */
const DOCK_X = SHORE_X - 25;

/**
 * @param {LandmarkId} landmarkId
 * @param {number} z metres north, the pad and its dock side by side
 * @returns {Readonly<ShipPad>}
 */
function pad(landmarkId, z) {
  return Object.freeze({
    landmarkId,
    pos: Object.freeze({ x: PAD_X, y: 0, z }),
    dockPos: Object.freeze({ x: DOCK_X, y: WATER_LEVEL, z }),
    dockHeading: 0,
  });
}

/**
 * The coastal four, south to north along the harbor coast (the harbor quay sits between
 * Liberty and Big Ben, at z = -5,500). Taipei harbour stands in for Taipei 101.
 * @type {readonly Readonly<ShipPad>[]}
 */
export const SHIP_PADS = Object.freeze([
  pad('sydney', -6300),
  pad('liberty', -5900),
  pad('bigben', -5100),
  pad('taipei101', -4750),
]);

/**
 * The ship pad for a landmark, or null when the ship does not visit it (inland landmarks).
 * @param {LandmarkId} id
 * @returns {Readonly<ShipPad> | null}
 */
export function shipPadFor(id) {
  return SHIP_PADS.find((p) => p.landmarkId === id) ?? null;
}
