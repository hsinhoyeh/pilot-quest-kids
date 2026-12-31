// tallship-mesh.js — builds the tall sailing ship mesh (vehicle models P1, #152). View code; may
// import three. Same style as the cruise ship and the ferry (ship-mesh.js, whose box, bow and mesh
// helpers it uses): flat-shaded boxes, a pointed bow, a few cylinders. A stylised kid tall ship,
// 72 m × 16 m to match its hull (the spec's 36 × 8 half sizes), the bow along local -z and the
// waterline at local y = 0: a low wooden-brown hull with a butter-yellow stripe, three masts (fore,
// main, mizzen) with three square sails each on yards across them, a bowsprit with one jib, and a
// raised quarterdeck aft where the helm is. The sails are only drawn (owner, #216): nothing in the
// sim reads them. Painted in the livery's colours plus the grey deck; no texture, no image and no
// text, so neither a sail nor the hull can carry a logo or a name. Everything stays inside the
// hull's ±8 m beam and ±36 m length (the bowsprit ends at the bow's tip), so the mesh box is the
// hull's box and the camera bounds hold.

import * as THREE from 'three';
import { TALL_SHIP } from '../../vehicles/ship/models.js';
import { bow, box, mesh } from '../ship-mesh.js';

/** The deck's grey: the neutral beside the livery. */
const DECK = 0xbfc5cc;

/**
 * How far the yards are braced round, in radians (about 26°), as on a tall ship in a picture: the
 * square sails then show their faces from the side view as well as from astern. Drawn only; the
 * sim has no wind.
 */
const BRACE = 0.45;

/** The top of the hull's stripe, metres above the waterline: the deck sits on it. */
const DECK_Y = 4.2;

/**
 * The masts: where each stands along the deck (z), its top, and its three square sails, each
 * [bottom, top, width] in metres. The widest yard (the main course's, 15.6 m long) stays inside the
 * 16 m beam, braced or not.
 */
/** @type {ReadonlyArray<{ name: string; z: number; top: number; sails: ReadonlyArray<readonly [number, number, number]> }>} */
const MASTS = Object.freeze([
  { name: 'foremast', z: -16, top: 28, sails: [[10, 15, 14], [15.5, 20, 12], [20.5, 24.5, 10]] },
  { name: 'mainmast', z: 0, top: 31, sails: [[10, 16, 15], [16.5, 22, 13], [22.5, 27, 11]] },
  { name: 'mizzenmast', z: 16, top: 26, sails: [[10, 14.5, 12], [15, 19, 10], [19.5, 23, 8]] },
]);

/**
 * @param {import('../../../types/contracts.js').Livery} [livery] the tall ship's paint; defaults to its own
 * @returns {THREE.Object3D} the tall ship, named 'tallship'
 */
export function buildTallShipMesh(livery = TALL_SHIP.livery) {
  const c = livery.colors;
  const hull = TALL_SHIP.hull;
  const B = 2 * hull.halfBeam;     // 16 m
  const L = 2 * hull.halfLength;   // 72 m
  const bowLen = 12;
  const hullLen = L - bowLen;      // the box part, stern to the bow's back edge
  const hullZ = hull.halfLength - hullLen / 2;
  const zBack = hull.halfLength - hullLen;
  const ship = new THREE.Group();
  ship.name = 'tallship';

  // Hull: brown from the keel (-3 m) to 3.4 m, a yellow stripe to 4.2 m, a grey deck; pointed bow.
  const hullGroup = new THREE.Group();
  hullGroup.name = 'hull';
  hullGroup.add(box(B, 6.4, hullLen, c.trim, 0, 0.2, hullZ));
  hullGroup.add(bow(B, bowLen, 6.4, c.trim, 0.2, zBack));
  hullGroup.add(box(B, 0.8, hullLen, c.accent, 0, 3.8, hullZ));
  hullGroup.add(bow(B, bowLen, 0.8, c.accent, 3.8, zBack));
  hullGroup.add(box(B - 1, 0.2, hullLen, DECK, 0, DECK_Y + 0.1, hullZ));
  ship.add(hullGroup);

  // The quarterdeck aft: a raised brown deck with a dark window band at the stern, the helm on top.
  const quarterdeck = new THREE.Group();
  quarterdeck.name = 'quarterdeck';
  quarterdeck.add(box(B - 1, 2.4, 12, c.trim, 0, DECK_Y + 0.2 + 1.2, 29));   // 4.4 to 6.8 m, z 23 to 35
  quarterdeck.add(box(B - 0.8, 0.6, 12.2, c.window, 0, 5.8, 29));
  quarterdeck.add(box(1.2, 1.2, 0.3, c.window, -2.5, 7.4, 25));              // the wheel, in front of the helm eye
  ship.add(quarterdeck);

  // Masts, yards and square sails. Each sail hangs just forward of its mast, a yard along its top,
  // both braced round by BRACE.
  const masts = new THREE.Group();
  masts.name = 'masts';
  const yards = new THREE.Group();
  yards.name = 'yards';
  const sails = new THREE.Group();
  sails.name = 'sails';
  for (const m of MASTS) {
    const h = m.top - DECK_Y;
    const mast = mesh(new THREE.CylinderGeometry(0.35, 0.5, h, 8), c.window, 0, DECK_Y + h / 2, m.z);
    mast.name = m.name;
    masts.add(mast);
    m.sails.forEach(([bottom, top, width], i) => {
      const sail = box(width, top - bottom, 0.3, c.body, 0, (bottom + top) / 2, m.z - 0.7);
      sail.rotation.y = BRACE;
      sail.name = `${m.name}-sail-${i}`;
      sails.add(sail);
      const yard = box(width + 0.6, 0.35, 0.35, c.window, 0, top + 0.1, m.z - 0.7);
      yard.rotation.y = BRACE;
      yard.name = `${m.name}-yard-${i}`;
      yards.add(yard);
    });
  }

  // The bowsprit: a spar from the foredeck out and up to the bow's tip (it ends 0.3 m inside it).
  const from = new THREE.Vector3(0, DECK_Y, zBack);
  const to = new THREE.Vector3(0, 8, -hull.halfLength + 0.3);
  const spar = new THREE.CylinderGeometry(0.25, 0.35, from.distanceTo(to), 6);
  spar.rotateX(-Math.atan2(from.z - to.z, to.y - from.y));
  const bowsprit = mesh(spar, c.window, 0, (from.y + to.y) / 2, (from.z + to.z) / 2);
  bowsprit.name = 'bowsprit';
  ship.add(bowsprit);

  // The jib: one flat triangle from the bowsprit's tip up the foremast, cream like the sails.
  const jibGeo = new THREE.BufferGeometry();
  jibGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 8.3, -35.2, 0, 23, -16.6, 0, 6, -17.2], 3));
  jibGeo.computeVertexNormals();
  const jib = new THREE.Mesh(jibGeo, new THREE.MeshLambertMaterial({ color: c.body, flatShading: true, side: THREE.DoubleSide }));
  jib.name = 'jib';
  sails.add(jib);

  ship.add(masts, yards, sails);
  return ship;
}
