// container-mesh.js — builds the container ship mesh (vehicle models P1, #151). View code; may
// import three. Same style as the cruise ship and the ferry (ship-mesh.js, whose box and bow helpers
// it uses): flat-shaded boxes, a pointed bow, a few cylinders. A stylised kid container ship, 76 m
// × 18 m to match its hull (the spec's 38 × 9 half sizes), the bow along local -z and the waterline
// at local y = 0: a long low hull, seven bays of boxes stacked two or three high along the deck, and
// the bridge aft, standing above the stacks. The hull and the bridge are painted in the livery's
// colours; the boxes in a fixed palette of plain crayon colours (CONTAINER_COLORS), no operator's
// paint. No texture, no image and no text, so neither a box nor the hull can carry a logo or a name.
//
// The boxes of one colour are merged into one geometry (one draw call per colour, not per box);
// each box is still its own 12-triangle cuboid, so the stacks read as separate containers.

import * as THREE from 'three';
import { CONTAINER_SHIP } from '../../vehicles/ship/models.js';
import { bow, box, mesh } from '../ship-mesh.js';

/** The deck's grey and the funnel top's black: the neutrals beside the livery. */
const DECK = 0xbfc5cc;
const BLACK = 0x222222;

/** The boxes' colours: red, orange, green, blue, pink. Plain crayon colours, not an operator's. */
export const CONTAINER_COLORS = Object.freeze([0xe63946, 0xf8961e, 0x52b788, 0x4895ef, 0xff8fab]);

/** The top of the deck, metres above the waterline: the boxes stand on it. */
const DECK_TOP = 6.8;
/** One box: 6 m long (a 20-foot container, stylised), 5.2 m wide, 2.4 m tall with a 0.1 m gap above. */
const BOX_LEN = 6;
const BOX_W = 5.2;
const BOX_H = 2.4;
const TIER = 2.5;
/** The bays' centres along the deck (bow to bridge) and the three stacks across it. */
const BAYS = Object.freeze([-24, -17.4, -10.8, -4.2, 2.4, 9, 15.6]);
const ROWS = Object.freeze([-5.6, 0, 5.6]);
/** How many boxes high each stack is, per bay (port, middle, starboard): two or three, for a stacked look. */
const TIERS = Object.freeze([[2, 2, 2], [2, 3, 2], [3, 2, 3], [3, 3, 3], [2, 3, 3], [3, 3, 2], [3, 3, 3]]);

/**
 * One geometry of many boxes: each a BoxGeometry moved to its place, unindexed, joined.
 * @param {ReadonlyArray<readonly [number, number, number]>} centres
 * @returns {THREE.BufferGeometry}
 */
function boxes(centres) {
  /** @type {number[]} */
  const pos = [];
  /** @type {number[]} */
  const nor = [];
  for (const [x, y, z] of centres) {
    const g = new THREE.BoxGeometry(BOX_W, BOX_H, BOX_LEN).toNonIndexed();
    g.translate(x, y, z);
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return geo;
}

/**
 * @param {import('../../../types/contracts.js').Livery} [livery] the container ship's paint; defaults to its own
 * @returns {THREE.Object3D} the container ship, named 'container'
 */
export function buildContainerMesh(livery = CONTAINER_SHIP.livery) {
  const c = livery.colors;
  const hull = CONTAINER_SHIP.hull;
  const B = 2 * hull.halfBeam;     // 18 m
  const L = 2 * hull.halfLength;   // 76 m
  const bowLen = 12;
  const hullLen = L - bowLen;      // the box part, stern to the bow's back edge
  const hullZ = hull.halfLength - hullLen / 2;
  const zBack = hull.halfLength - hullLen;
  const ship = new THREE.Group();
  ship.name = 'container';

  // Hull: purple from the keel (-3.5 m) to +6 m, a yellow rail on top, a grey deck; pointed bow.
  const hullGroup = new THREE.Group();
  hullGroup.name = 'hull';
  hullGroup.add(box(B, 9.5, hullLen, c.trim, 0, 1.25, hullZ));
  hullGroup.add(bow(B, bowLen, 9.5, c.trim, 1.25, zBack));
  hullGroup.add(box(B, 0.6, hullLen, c.accent, 0, 6.3, hullZ));
  hullGroup.add(bow(B, bowLen, 0.6, c.accent, 6.3, zBack));
  hullGroup.add(box(B - 1, 0.2, hullLen, DECK, 0, DECK_TOP - 0.1, hullZ));
  ship.add(hullGroup);

  // The boxes: every stack of every bay, each box's colour picked from the palette by its place.
  /** @type {Array<Array<readonly [number, number, number]>>} */
  const byColor = CONTAINER_COLORS.map(() => []);
  BAYS.forEach((z, i) => ROWS.forEach((x, j) => {
    const high = /** @type {number} */ (TIERS[i]?.[j]);
    for (let t = 0; t < high; t++) byColor[(2 * i + 3 * j + t) % CONTAINER_COLORS.length]?.push([x, DECK_TOP + t * TIER + BOX_H / 2, z]);
  }));
  const containers = new THREE.Group();
  containers.name = 'containers';
  CONTAINER_COLORS.forEach((color, k) => {
    const centres = byColor[k] ?? [];
    if (centres.length === 0) return;
    const m = new THREE.Mesh(boxes(centres), new THREE.MeshLambertMaterial({ color, flatShading: true }));
    m.name = `boxes-${k}`;
    containers.add(m);
  });
  ship.add(containers);

  // The bridge aft: a cream block with two window bands, the bridge on top (wider than the block:
  // the bridge wings) with its windows, a yellow lifeboat each side, a mast on the roof.
  const bridge = new THREE.Group();
  bridge.name = 'bridge';
  bridge.add(box(14, 9, 8, c.body, 0, DECK_TOP + 4.5, 23));          // 6.8 to 15.8 m, z 19 to 27
  bridge.add(box(14.2, 0.8, 8.2, c.window, 0, 10, 23));
  bridge.add(box(14.2, 0.8, 8.2, c.window, 0, 13, 23));
  bridge.add(box(17, 4.5, 5, c.body, 0, 18.05, 21.5));               // 15.8 to 20.3 m, z 19 to 24
  bridge.add(box(17.2, 1.2, 5.2, c.window, 0, 19.4, 21.5));
  for (const x of [-7.6, 7.6]) bridge.add(box(1.2, 1.2, 5, c.accent, x, 12, 23.5));
  bridge.add(box(0.4, 3.5, 0.4, c.body, 0, 22.05, 21));              // mast top at 23.8 m
  ship.add(bridge);

  // Funnel behind the bridge: cream with a yellow band and a black top.
  ship.add(mesh(new THREE.CylinderGeometry(1.8, 2, 8, 8), c.body, 0, DECK_TOP + 4, 31));
  ship.add(mesh(new THREE.CylinderGeometry(1.85, 1.85, 1, 8), c.accent, 0, 12.5, 31));
  ship.add(mesh(new THREE.CylinderGeometry(1.82, 1.82, 0.6, 8), BLACK, 0, 14.6, 31));
  return ship;
}
