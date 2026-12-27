// harbor.js — the harbor quay and the ship pads' berths (#69, ship slice 3). View code.
// Everything stands on land, its sea face on the waterline (x = HARBOR.quay.x): a ship's hull
// never meets a drawn quay that `isWater` would call sea. Flat-shaded boxes in the plane's style.
// Sim axes x east, y up, z north are drawn as three.js (x, y, -z), as in scene.js.

import * as THREE from 'three';

/** @typedef {import('../world/ship-pads.js').ShipPad} ShipPad */
/** @typedef {{ readonly quay: import('../../types/contracts.js').Vec3; readonly heading: number }} Harbor */

const CONCRETE = 0xb8b8b0;
const EDGE = 0xf4c430;
const TERMINAL = 0xf1f1ee;
const ROOF = 0x457b9d;
const RED = 0xe63946;
const WHITE = 0xf8f9fa;

/** The quay deck's top, metres above the meadow (0 m): a low wall at the water. */
const DECK_TOP = 1.2;
/** The quay walls go down past the water surface so no gap shows at the waterline. */
const DECK_BOTTOM = -2;

/**
 * A box from its sim-axis extents: x0..x1 east, y0..y1 up, z0..z1 north.
 * @param {THREE.Material} material
 * @param {number} x0
 * @param {number} x1
 * @param {number} y0
 * @param {number} y1
 * @param {number} z0
 * @param {number} z1
 * @returns {THREE.Mesh}
 */
function slab(material, x0, x1, y0, y1, z0, z1) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -(z0 + z1) / 2);
  return m;
}

/** @param {number} color */
const flat = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/**
 * The harbor quay with its terminal and lighthouse, and a berth beside every ship pad's dock.
 * @param {Harbor} harbor
 * @param {readonly ShipPad[]} pads
 * @returns {THREE.Group} named 'harbor'
 */
export function buildHarbor(harbor, pads) {
  const shore = harbor.quay.x;
  const concrete = flat(CONCRETE);
  const edge = flat(EDGE);
  const group = new THREE.Group();
  group.name = 'harbor';

  const qz = harbor.quay.z;
  const quay = new THREE.Group();
  quay.name = 'quay';
  quay.add(slab(concrete, shore, shore + 45, DECK_BOTTOM, DECK_TOP, qz - 160, qz + 160));
  quay.add(slab(edge, shore, shore + 1.5, DECK_TOP, DECK_TOP + 0.2, qz - 160, qz + 160)); // painted edge
  // Terminal: a long low building with a blue roof, set back from the edge.
  quay.add(slab(flat(TERMINAL), shore + 60, shore + 95, 0, 12, qz - 50, qz + 50));
  quay.add(slab(flat(ROOF), shore + 58, shore + 97, 12, 14, qz - 52, qz + 52));
  // Lighthouse at the quay's south end: red and white bands.
  for (let k = 0; k < 4; k++) {
    quay.add(slab(flat(k % 2 ? WHITE : RED), shore + 8 - 3, shore + 8 + 3, DECK_TOP + 6 * k, DECK_TOP + 6 * (k + 1), qz - 150 - 3, qz - 150 + 3));
  }
  group.add(quay);

  for (const p of pads) {
    const berth = new THREE.Group();
    berth.name = `berth-${p.landmarkId}`;
    const z = p.dockPos.z;
    berth.add(slab(concrete, shore, shore + 25, DECK_BOTTOM, DECK_TOP, z - 55, z + 55));
    berth.add(slab(edge, shore, shore + 1.5, DECK_TOP, DECK_TOP + 0.2, z - 55, z + 55));
    // A path from the berth up to the landmark.
    berth.add(slab(concrete, shore + 25, p.pos.x, -1, 0.15, z - 4, z + 4));
    group.add(berth);
  }
  return group;
}
