// tug-mesh.js — builds the tugboat mesh (vehicle models P1, #153). View code; may import three.
// Same style as the cruise ship and the ferry (ship-mesh.js, whose box and bow helpers it uses):
// flat-shaded boxes, a short pointed bow, a few cylinders. A small, stout tug, 30 m × 12 m to
// match its hull (the tug spec's 15 × 6 half sizes), the bow along local -z and the waterline at
// local y = 0: a tall wheelhouse forward, one fat funnel behind it, a low open towing deck aft
// with a winch and a towing post, and a black rubber fender band all round the top of the hull.
// Painted in its livery's colours only, plus the neutral deck grey and the fenders' black; no
// texture, no image and no text, so the mesh cannot carry a logo or a name.

import * as THREE from 'three';
import { TUG } from '../../vehicles/ship/models.js';
import { bow, box, mesh } from '../ship-mesh.js';

/** The deck's grey and the fenders' and funnel top's black: the neutrals beside the livery. */
const DECK = 0xbfc5cc;
const BLACK = 0x222222;

/**
 * @template {THREE.Object3D} T
 * @param {T} o @param {string} name @returns {T} the object, named
 */
const named = (o, name) => { o.name = name; return o; };

/**
 * @param {import('../../../types/contracts.js').Livery} [livery] the tug's paint; defaults to its own
 * @returns {THREE.Object3D} the tug, named 'tug'
 */
export function buildTugMesh(livery = TUG.livery) {
  const c = livery.colors;
  const hull = TUG.hull;
  const B = 2 * hull.halfBeam;     // 12 m
  const L = 2 * hull.halfLength;   // 30 m
  const bowLen = 7;                // a short pointed bow
  const hullLen = L - bowLen;      // the box part, stern to the bow's back edge
  const hullZ = hull.halfLength - hullLen / 2;
  const zBack = hull.halfLength - hullLen;
  const tug = new THREE.Group();
  tug.name = 'tug';
  // Hull: leaf-green below the waterline and just above it, pumpkin-orange sides, and a black
  // fender band along the top; a pointed bow on each band.
  tug.add(box(B, 3, hullLen, c.trim, 0, -1, hullZ));            // keel at -2.5, up to +0.5
  tug.add(bow(B, bowLen, 3, c.trim, -1, zBack));
  tug.add(box(B, 2, hullLen, c.body, 0, 1.5, hullZ));           // +0.5 to +2.5
  tug.add(bow(B, bowLen, 2, c.body, 1.5, zBack));
  tug.add(named(box(B, 1, hullLen, BLACK, 0, 3, hullZ), 'fender'));  // the fender band, +2.5 to +3.5
  tug.add(named(bow(B, bowLen, 1, BLACK, 3, zBack), 'fender-bow'));
  tug.add(named(box(B - 1, 0.3, hullLen, DECK, 0, 3.6, hullZ), 'deck'));  // the open deck
  // Wheelhouse forward of amidships: a cream deckhouse, then the tall wheelhouse on top with a
  // window band all round and a leaf-green roof.
  tug.add(named(box(8, 2.5, 9, c.accent, 0, 5, -3), 'deckhouse'));  // +3.75 to +6.25
  tug.add(named(box(7, 2.6, 6, c.accent, 0, 7.55, -4), 'wheelhouse'));  // +6.25 to +8.85
  tug.add(named(box(7.2, 1.1, 6.2, c.window, 0, 7.9, -4), 'windows'));
  tug.add(named(box(7.6, 0.4, 6.6, c.trim, 0, 9.05, -4), 'roof'));
  // One fat funnel behind the wheelhouse: orange with a leaf-green band and a black top.
  tug.add(named(mesh(new THREE.CylinderGeometry(1.4, 1.6, 6, 10), c.body, 0, 6.75, 3), 'funnel'));  // the deck, +3.75, to +9.75
  tug.add(mesh(new THREE.CylinderGeometry(1.45, 1.45, 0.8, 10), c.trim, 0, 8.6, 3));
  tug.add(mesh(new THREE.CylinderGeometry(1.42, 1.42, 0.5, 10), BLACK, 0, 10, 3));
  // Mast on the wheelhouse roof.
  tug.add(named(box(0.3, 3.4, 0.3, c.accent, 0, 10.95, -4.5), 'mast'));  // up to +12.65
  // The towing deck aft: a grey winch drum lying across the deck and a black towing post.
  const drum = named(mesh(new THREE.CylinderGeometry(0.9, 0.9, 4, 10), DECK, 0, 4.65, 7.5), 'winch');
  drum.rotation.z = Math.PI / 2;
  tug.add(drum);
  tug.add(named(box(1, 1.8, 1, BLACK, 0, 4.65, 11.5), 'towing-post'));
  return tug;
}
