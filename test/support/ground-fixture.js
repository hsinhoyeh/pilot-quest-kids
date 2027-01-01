// Hand-written ground layouts for the painter's tests (map look design, slice G3), so the painter
// is tested against features at known places and does not wait for the real layout (G2). Every
// coordinate below is a literal chosen against today's world (x east, z north, metres); the
// keep-outs and patch slots are the real ones.
import { KEEP_OUTS, PATCH_SLOTS } from '../../js/world/ground-layout.js';

/** @typedef {import('../../types/contracts.js').GroundLayout} GroundLayout */

/**
 * A plausible layout: two roads from the home field to a landmark pad's edge, the design's river
 * route (20 m wide at the source, 60 m at the mouth), and a town on each road.
 * @type {GroundLayout}
 */
export const FIXTURE_LAYOUT = {
  roads: [
    // From the home field's edge (400 m round the runway centre, where the access road would
    // start) north-east to Taipei 101's pad edge (320 m from (3000, 4000)).
    { from: 'home', to: 'taipei101', width: 24, points: [[300, 265], [700, 600], [1200, 1500], [1700, 2250], [2200, 3000], [2800, 3750]] },
    // From the home field's edge south-west to the Statue of Liberty's pad edge (320 m from
    // (-6000, -3000)).
    { from: 'home', to: 'liberty', width: 24, points: [[-300, -265], [-1000, -500], [-2000, -1000], [-3000, -1500], [-4500, -2300], [-5700, -2890]] },
  ],
  river: { points: [[500, 9000], [2000, 8500], [5000, 7500], [5500, 2000], [8000, 0], [11000, 500]], widthStart: 20, widthEnd: 60 },
  towns: [
    { landmarkId: 'taipei101', x: 1700, z: 2250, r: 300, angle: 0.983 },
    { landmarkId: 'liberty', x: -2000, z: -1000, r: 260, angle: 0.4636 },
  ],
  keepOuts: KEEP_OUTS,
  patchSlots: PATCH_SLOTS,
};

/** The points on FIXTURE_LAYOUT's roads the tests expect painted road grey (clear of its towns). */
export const FIXTURE_ROAD_SPOTS = /** @type {const} */ ([[1200, 1500], [-3000, -1500], [-1000, -500]]);

/**
 * A hostile layout: features laid straight across the protected zones (a road over the runway,
 * a road and a river over pads, a road over the harbor quay, towns over the home field and a pad).
 * The painter must still paint the runway, the pads, the quay and the home field.
 * @type {GroundLayout}
 */
export const CROSSING_LAYOUT = {
  roads: [
    { from: 'west', to: 'east', width: 24, points: [[-500, 0], [500, 0]] },
    { from: 'west', to: 'east', width: 24, points: [[2400, 4000], [3600, 4000]] },
    { from: 'sea', to: 'land', width: 24, points: [[-10150, -5500], [-9850, -5500]] },
  ],
  river: { points: [[-5100, 3500], [-3900, 3500]], widthStart: 60, widthEnd: 60 },
  towns: [
    { landmarkId: 'fuji', x: 0, z: 250, r: 380, angle: 0 },
    { landmarkId: 'pyramids', x: 6500, z: -2500, r: 380, angle: 0.5 },
  ],
  keepOuts: KEEP_OUTS,
  patchSlots: PATCH_SLOTS,
};

/**
 * No roads and no towns, and a short river out in the deep south-east sea: the base layers
 * (fields, forest, bands, coast) with nothing stamped on the land.
 * @type {GroundLayout}
 */
export const BARE_LAYOUT = {
  roads: [],
  river: { points: [[11500, -11500], [11800, -11800]], widthStart: 30, widthEnd: 30 },
  towns: [],
  keepOuts: KEEP_OUTS,
  patchSlots: PATCH_SLOTS,
};
