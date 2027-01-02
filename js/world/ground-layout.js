// ground-layout.js — where the painted ground's features go (map look design, decision 3 and
// component 3): the keep-out zones, the P1 patch slots, and the roads, river and towns. Pure
// data from the world's constants; none of it feeds back into heightAt, isWater or a vehicle.
// Axes: x east, z north (metres).
//
// STUB until #234 (map look G2): groundLayout returns no roads and no towns, and a river of two
// points (its source and its mouth). KEEP_OUTS, PATCH_SLOTS and the signature are final.

import { LANDMARKS } from './landmarks.js';
import { SHIP_PADS, SHIP_PAD_RADIUS } from './ship-pads.js';
import { HARBOR, HOME_FLAT, PAD_RADIUS, RUNWAY } from './terrain.js';

/** @typedef {import('../../types/contracts.js').GroundLayout} GroundLayout */
/** @typedef {import('../../types/contracts.js').KeepOut} KeepOut */
/** @typedef {import('../../types/contracts.js').PatchSlot} PatchSlot */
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

/**
 * Roads, the river, towns, keep-outs and patch slots for the world.
 * @param {WorldQuery} world
 * @returns {GroundLayout}
 */
export function groundLayout(world) {
  void world; // the stub's layout is fixed data
  /** @type {River} */
  const river = { points: [[500, 9000], [11000, 500]], widthStart: 20, widthEnd: 60 };
  return { roads: [], river, towns: [], keepOuts: KEEP_OUTS, patchSlots: PATCH_SLOTS };
}
