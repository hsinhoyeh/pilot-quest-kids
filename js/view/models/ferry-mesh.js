// ferry-mesh.js — builds the ferry mesh (vehicle models M2, #145). View code; may import three.
// Same style as the cruise ship (ship-mesh.js, whose box and bow helpers it uses): flat-shaded
// boxes, a pointed bow, a few cylinders. A short, high-sided car ferry, 60 m × 16 m to match its
// hull (the ferry spec's 30 × 8 half sizes), the bow along local -z and the waterline at local
// y = 0. Painted in its livery's colours only, plus a grey deck and black funnel tops; no
// texture, no image and no text, so the mesh cannot carry a logo or a name.

import * as THREE from 'three';
import { FERRY } from '../../vehicles/ship/models.js';
import { bow, box, mesh } from '../ship-mesh.js';

/** The deck's grey and the funnel tops' black: the neutrals beside the livery. */
const DECK = 0xbfc5cc;
const BLACK = 0x222222;

/**
 * @param {import('../../../types/contracts.js').Livery} [livery] the ferry's paint; defaults to its own
 * @returns {THREE.Object3D} the ferry, named 'ferry'
 */
export function buildFerryMesh(livery = FERRY.livery) {
  const c = livery.colors;
  const hull = FERRY.hull;
  const B = 2 * hull.halfBeam;     // 16 m
  const L = 2 * hull.halfLength;   // 60 m
  const bowLen = 10;
  const hullLen = L - bowLen;      // the box part, stern to the bow's back edge
  const hullZ = hull.halfLength - hullLen / 2;
  const zBack = hull.halfLength - hullLen;
  const ferry = new THREE.Group();
  ferry.name = 'ferry';
  // Hull: sea-green below the waterline and just above it, high white sides (the car deck is
  // inside them), a sea-green rail along the top; a pointed bow on each band.
  ferry.add(box(B, 4, hullLen, c.trim, 0, -1, hullZ));          // keel at -3, up to +1
  ferry.add(bow(B, bowLen, 4, c.trim, -1, zBack));
  ferry.add(box(B, 7, hullLen, c.body, 0, 4.5, hullZ));         // +1 to +8
  ferry.add(bow(B, bowLen, 7, c.body, 4.5, zBack));
  ferry.add(box(B, 1, hullLen, c.trim, 0, 8.5, hullZ));         // the rail, +8 to +9
  ferry.add(bow(B, bowLen, 1, c.trim, 8.5, zBack));
  ferry.add(box(B - 1, 0.3, hullLen, DECK, 0, 9.1, hullZ));     // the open deck
  // Two passenger decks, each with a window band, set back from the bow.
  ferry.add(box(14, 4, 32, c.body, 0, 11, 4));
  ferry.add(box(14.2, 1, 30, c.window, 0, 11.5, 4));
  ferry.add(box(12, 3, 22, c.body, 0, 14.5, 7));
  ferry.add(box(12.2, 0.9, 20, c.window, 0, 14.8, 7));
  // Bridge at the front of the upper deck, wider than it (bridge wings), with its windows.
  ferry.add(box(15, 3.5, 4, c.body, 0, 14.75, -10));
  ferry.add(box(15.2, 1.1, 4.2, c.window, 0, 15.6, -10));
  // Two lifeboats in the livery's yellow, one each side of the lower deck.
  for (const x of [-7.4, 7.4]) ferry.add(box(1.2, 1.2, 6, c.accent, x, 10.4, 6));
  // Twin funnels aft, white with a yellow band and a black top.
  for (const x of [-2.6, 2.6]) {
    ferry.add(mesh(new THREE.CylinderGeometry(1.2, 1.4, 4, 8), c.body, x, 18, 14));
    ferry.add(mesh(new THREE.CylinderGeometry(1.25, 1.25, 1, 8), c.accent, x, 18.6, 14));
    ferry.add(mesh(new THREE.CylinderGeometry(1.22, 1.22, 0.6, 8), BLACK, x, 20.3, 14));
  }
  // Mast above the bridge.
  ferry.add(box(0.4, 5.5, 0.4, c.body, 0, 19.25, -9));
  return ferry;
}
