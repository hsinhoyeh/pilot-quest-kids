// ship-mesh.js — builds the cruise-ship mesh (#69, ship slice 3). View code; may import three.
// Same style as the box plane (aircraft-mesh.js): flat-shaded boxes and a few low prisms,
// stylised, big enough to read at a glance. The hull matches the dynamics' hull (80 m × 20 m,
// TUNING.halfLength / halfBeam). The bow points along local -z, three.js's forward, and the
// waterline sits at local y = 0 (the ship's pos.y is the water surface plus the wave bob).

import * as THREE from 'three';
import { SHIP_CAMERA } from '../vehicles/ship/camera.js';
import { TUNING } from '../vehicles/ship/dynamics.js';

/** Where the captain's eye sits on the bridge, in the ship's local frame, in metres: the module's cockpit offset (#106). */
export const BRIDGE_EYE = SHIP_CAMERA.cockpit;

const NAVY = 0x1d3557;
const WHITE = 0xf8f9fa;
const WINDOW = 0x264653;
const RED = 0xe63946;
const DECK = 0xc8a46a;

/**
 * @param {THREE.BufferGeometry} geo
 * @param {number} color
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {THREE.Mesh}
 */
export function mesh(geo, color, x, y, z) {
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }));
  m.position.set(x, y, z);
  return m;
}

/**
 * @param {number} w
 * @param {number} h
 * @param {number} d
 * @param {number} color
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {THREE.Mesh}
 */
export function box(w, h, d, color, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z);
}

/**
 * A triangular prism standing on its end: the pointed bow, tip toward -z, `width` across its
 * back edge and `length` from the back edge to the tip.
 * @param {number} width
 * @param {number} length
 * @param {number} height
 * @param {number} color
 * @param {number} y centre height
 * @param {number} zBack local z of the back edge
 * @returns {THREE.Mesh}
 */
export function bow(width, length, height, color, y, zBack) {
  const r = width / Math.sqrt(3); // circumradius of a triangle with that back edge
  const geo = new THREE.CylinderGeometry(r, r, height, 3);
  geo.rotateY(Math.PI); // the first vertex (at +z) now points to -z
  geo.scale(1, 1, length / (1.5 * r));
  // After the scale the back edge is at +0.5 r s and the tip at -r s (s = the z scale).
  return mesh(geo, color, 0, y, zBack - (0.5 * r * length) / (1.5 * r));
}

/** @returns {THREE.Object3D} the cruise ship, named 'ship' */
export function buildShipMesh() {
  const L = 2 * TUNING.halfLength; // 80 m
  const B = 2 * TUNING.halfBeam;   // 20 m
  const bowLen = 16;
  const hullLen = L - bowLen;      // the box part, stern to the bow's back edge
  const hullZ = TUNING.halfLength - hullLen / 2;
  const zBack = TUNING.halfLength - hullLen;
  const ship = new THREE.Group();
  ship.name = 'ship';
  // Hull: navy below, white band above, a pointed bow on both.
  ship.add(box(B, 6, hullLen, NAVY, 0, -1, hullZ));            // keel at -4, up to +2
  ship.add(bow(B, bowLen, 6, NAVY, -1, zBack));
  ship.add(box(B, 4, hullLen, WHITE, 0, 4, hullZ));            // +2 to +6
  ship.add(bow(B, bowLen, 4, WHITE, 4, zBack));
  ship.add(box(B - 1, 0.3, hullLen, DECK, 0, 6.1, hullZ));     // main deck
  // Superstructure: three white decks stepping back, each with a window band.
  ship.add(box(16, 4, 46, WHITE, 0, 8, 8));
  ship.add(box(16.2, 1, 44, WINDOW, 0, 8.4, 8));
  ship.add(box(14, 3.5, 38, WHITE, 0, 11.75, 8));
  ship.add(box(14.2, 0.9, 36, WINDOW, 0, 12, 8));
  ship.add(box(12, 3, 30, WHITE, 0, 15, 10));
  // Bridge on the front of the second deck, wider than it (bridge wings), with its windows.
  ship.add(box(18, 5.5, 5, WHITE, 0, 16.25, -8.5));
  ship.add(box(18.2, 1.2, 5.2, WINDOW, 0, 17.9, -8.5));
  // Funnel: red with a black top, aft.
  const funnel = new THREE.CylinderGeometry(2.6, 3, 7, 8);
  ship.add(mesh(funnel, RED, 0, 19.5, 22));
  ship.add(mesh(new THREE.CylinderGeometry(2.65, 2.65, 1.2, 8), 0x222222, 0, 23.6, 22));
  // Mast above the bridge.
  ship.add(box(0.5, 6, 0.5, WHITE, 0, 22, -7.5));
  return ship;
}
