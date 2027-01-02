// ground-layout.js — where the painted ground's features go (map look design, decision 3 and
// component 3): the keep-out zones, the P1 patch slots, and the roads, river and towns. Pure
// data from the world's constants; none of it feeds back into heightAt, isWater or a vehicle.
// Axes: x east, z north (metres).
//
// The roads' bends and the towns' places are authored data below (chosen once against today's
// world, like the river), not searched at load; test/ground-layout.test.js holds them to the
// design's rules, so a change to the world that breaks one fails CI.

import { LANDMARKS } from './landmarks.js';
import { SHIP_PADS, SHIP_PAD_RADIUS } from './ship-pads.js';
import { HARBOR, HOME_FLAT, PAD_RADIUS, RUNWAY } from './terrain.js';

/** @typedef {import('../../types/contracts.js').GroundLayout} GroundLayout */
/** @typedef {import('../../types/contracts.js').KeepOut} KeepOut */
/** @typedef {import('../../types/contracts.js').PatchSlot} PatchSlot */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').Road} Road */
/** @typedef {import('../../types/contracts.js').Town} Town */
/** @typedef {readonly [number, number]} Point */
/** @typedef {import('../../types/contracts.js').River} River */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * The harbor quay's footprint as js/view/harbor.js draws it: from the waterline (HARBOR.quay.x)
 * 97 m inland to the back of the terminal's roof, and 160 m along the coast each way.
 */
const QUAY_DEPTH = 97;
const QUAY_HALF_LENGTH = 160;

/**
 * Zones no road, river or town may cover (decision 3's table): the runway rectangle + 60 m, the
 * home field (a HOME_FLAT circle round the runway centre), each landmark pad (PAD_RADIUS + 20 m),
 * the harbor quay's box + 40 m and each ship pad (SHIP_PAD_RADIUS + 20 m).
 * @type {readonly KeepOut[]}
 */
export const KEEP_OUTS = Object.freeze([
  { kind: 'runway', shape: 'rect', x0: -RUNWAY.width / 2 - 60, z0: -RUNWAY.length / 2 - 60, x1: RUNWAY.width / 2 + 60, z1: RUNWAY.length / 2 + 60 },
  { kind: 'home', shape: 'circle', x: 0, z: 0, r: HOME_FLAT },
  ...LANDMARKS.map((l) => /** @type {const} */ ({ kind: 'pad', shape: 'circle', x: l.pos.x, z: l.pos.z, r: PAD_RADIUS + 20 })),
  {
    kind: 'harbor', shape: 'rect',
    x0: HARBOR.quay.x - 40, z0: HARBOR.quay.z - QUAY_HALF_LENGTH - 40,
    x1: HARBOR.quay.x + QUAY_DEPTH + 40, z1: HARBOR.quay.z + QUAY_HALF_LENGTH + 40,
  },
  ...SHIP_PADS.map((p) => /** @type {const} */ ({ kind: 'ship-pad', shape: 'circle', x: p.pos.x, z: p.pos.z, r: SHIP_PAD_RADIUS + 20 })),
]);

/**
 * The P1 seam (#55): one axis-aligned 2 km square (half-size 1,000 m) centred on each landmark,
 * where a photo patch goes (js/world/ground-patches.js, js/world/patch-sources.js).
 * @type {readonly PatchSlot[]}
 */
export const PATCH_SLOTS = Object.freeze(LANDMARKS.map((l) => ({ landmarkId: l.id, x: l.pos.x, z: l.pos.z, halfSize: 1000 })));

// ---- geometry helpers ----------------------------------------------------------

/**
 * True when (x, z) is outside every zone, at least `margin` metres from its edge.
 * @param {readonly KeepOut[]} keepOuts
 * @param {number} x
 * @param {number} z
 * @param {number} margin
 * @returns {boolean}
 */
export function clearOf(keepOuts, x, z, margin) {
  return keepOuts.every((k) => {
    if (k.shape === 'circle') return Math.hypot(x - k.x, z - k.z) >= k.r + margin;
    const dx = Math.max(k.x0 - x, 0, x - k.x1);
    const dz = Math.max(k.z0 - z, 0, z - k.z1);
    const inside = x > k.x0 && x < k.x1 && z > k.z0 && z < k.z1;
    return !inside && Math.hypot(dx, dz) >= margin;
  });
}

/**
 * Metres from (x, z) to the nearest point of the polyline.
 * @param {readonly Point[]} points at least two
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
export function distanceToPolyline(points, x, z) {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = /** @type {Point} */ (points[i]);
    const [bx, bz] = /** @type {Point} */ (points[i + 1]);
    const ux = bx - ax;
    const uz = bz - az;
    const len2 = ux * ux + uz * uz;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ux + (z - az) * uz) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + ux * t - x, az + uz * t - z));
  }
  return best;
}

/**
 * Chaikin corner cutting that keeps both end points, and so the direction of the end segments.
 * @param {readonly Point[]} points
 * @returns {Point[]}
 */
function chaikin(points) {
  /** @type {Point[]} */
  const out = [/** @type {Point} */ (points[0])];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = /** @type {Point} */ (points[i]);
    const b = /** @type {Point} */ (points[i + 1]);
    if (i > 0) out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
    if (i + 2 < points.length) out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
  }
  out.push(/** @type {Point} */ (points[points.length - 1]));
  return out;
}

/** @param {readonly Point[]} points two rounds of smoothing */
const smooth = (points) => chaikin(chaikin(points));

/**
 * A number in [0, 1) from integers (the layout's only randomness).
 * @param {number} a
 * @param {number} b
 * @returns {number}
 */
function hash(a, b) {
  let h = Math.imul(a + 1, 0x27d4eb2d) ^ Math.imul(b + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

// ---- the river -----------------------------------------------------------------

/**
 * The river's control points (decision 3), hand-authored: from the northern hills east and south
 * to the east coast, crossing the Taipei 101 to Sydney road once. The design's source, "near
 * (500, 9000)", is flat meadow, so it is moved to a hill above 60 m that stays 2.3 km from the
 * Great Wall.
 * @type {readonly Point[]}
 */
export const RIVER_CONTROL = Object.freeze([
  [300, 7500], [2000, 8500], [5000, 7500], [5500, 2000], [8000, 0], [11000, 500],
]);

// ---- roads and towns ------------------------------------------------------------

const ROAD_WIDTH = 24;
/** Where a road meets a pad: just outside its keep-out, and the straight lead-in before it. */
const PAD_EDGE = PAD_RADIUS + 20.5;
const PAD_LEAD = PAD_EDGE + 150;
/**
 * The one access road every road from home shares: from the apron 150 m east of the runway's
 * midpoint straight east, out of the home field.
 * @type {readonly Point[]}
 */
const HOME_ACCESS = [[150, 0], [450, 0], [700, 0]];

/**
 * @typedef {object} Route one edge of the road tree
 * @property {'home' | LandmarkId} from
 * @property {LandmarkId | 'harbor'} to
 * @property {number} fromDeg the side of `from`'s pad the road leaves, degrees from east towards north
 * @property {number} toDeg the side of `to`'s pad the road arrives on
 * @property {readonly Point[]} bends
 * @property {number} [townBack] metres of road between `to`'s town and the road's end
 */

/**
 * The minimum spanning tree over home, the eight landmarks and the harbor (straight-line
 * distance), outward from home.
 * @type {readonly Route[]}
 */
const ROUTES = [
  { from: 'home', to: 'taipei101', fromDeg: 0, toDeg: -150, bends: [[600, 800], [350, 2000], [-50, 3900], [1900, 3800]], townBack: 2461 },
  { from: 'taipei101', to: 'sydney', fromDeg: -50, toDeg: -150, bends: [[6100, 2900], [6800, 4000]], townBack: 2476 },
  { from: 'home', to: 'eiffel', fromDeg: 0, toDeg: -50, bends: [[550, 500], [-3300, 2400]], townBack: 1529 },
  { from: 'eiffel', to: 'bigben', fromDeg: -150, toDeg: 0, bends: [[-6700, 2250]], townBack: 2009 },
  { from: 'eiffel', to: 'greatwall', fromDeg: 50, toDeg: -100, bends: [[-2350, 5850]], townBack: 1639 },
  { from: 'bigben', to: 'liberty', fromDeg: -50, toDeg: 100, bends: [[-7250, -500]], townBack: 2003 },
  { from: 'liberty', to: 'harbor', fromDeg: -150, toDeg: 0, bends: [[-8650, -4750]] },
  { from: 'home', to: 'pyramids', fromDeg: 0, toDeg: 150, bends: [[3450, -1150]], townBack: 2042 },
  { from: 'pyramids', to: 'fuji', fromDeg: -150, toDeg: 50, bends: [[3600, -5000]], townBack: 1991 },
];

/**
 * A road's fixed points at one end, from the end inwards.
 * @param {Route['from'] | Route['to']} id
 * @param {number} deg
 * @returns {readonly Point[]}
 */
function endPoints(id, deg) {
  if (id === 'home') return HOME_ACCESS;
  if (id === 'harbor') {
    const edge = HARBOR.quay.x + QUAY_DEPTH + 40;
    return [[edge + 0.5, HARBOR.quay.z], [edge + 150, HARBOR.quay.z]];
  }
  const { pos } = /** @type {(typeof LANDMARKS)[number]} */ (LANDMARKS.find((l) => l.id === id));
  const a = (deg * Math.PI) / 180;
  return [PAD_EDGE, PAD_LEAD].map((r) => /** @type {Point} */ ([pos.x + r * Math.cos(a), pos.z + r * Math.sin(a)]));
}

/**
 * The town `back` metres before the road's end, its street grid turned to the road there
 * (radians from +x, east, towards +z, north, along the direction of travel) and its size seeded by the landmark.
 * @param {readonly Point[]} points
 * @param {LandmarkId} landmarkId
 * @param {number} back
 * @returns {Town}
 */
function townOn(points, landmarkId, back) {
  const r = Math.round(250 + 130 * hash(LANDMARKS.findIndex((l) => l.id === landmarkId), 7919));
  let left = back;
  let i = points.length - 1;
  for (;;) {
    const [bx, bz] = /** @type {Point} */ (points[i]);
    const [ax, az] = /** @type {Point} */ (points[i - 1]);
    const len = Math.hypot(bx - ax, bz - az);
    if (left <= len || i === 1) {
      const t = left / len;
      return { landmarkId, x: bx + (ax - bx) * t, z: bz + (az - bz) * t, r, angle: Math.atan2(bz - az, bx - ax) };
    }
    left -= len;
    i--;
  }
}

// ---- the layout -------------------------------------------------------------------

/**
 * Roads, the river, towns, keep-outs and patch slots for the world.
 * @param {WorldQuery} world
 * @returns {GroundLayout}
 */
export function groundLayout(world) {
  void world; // the layout is authored data for this world, checked against it by the tests
  /** @type {Road[]} */
  const roads = [];
  /** @type {Town[]} */
  const towns = [];
  for (const { from, to, fromDeg, toDeg, bends, townBack } of ROUTES) {
    const points = smooth([...endPoints(from, fromDeg), ...bends, ...[...endPoints(to, toDeg)].reverse()]);
    roads.push({ from, to, points, width: ROAD_WIDTH });
    if (to !== 'harbor' && townBack !== undefined) towns.push(townOn(points, to, townBack));
  }
  /** @type {River} */
  const river = { points: smooth(RIVER_CONTROL), widthStart: 20, widthEnd: 60 };
  return { roads, river, towns, keepOuts: KEEP_OUTS, patchSlots: PATCH_SLOTS };
}
