// aircraft-mesh.js — builds the aircraft mesh. View code; may import three.
// Slice 3: a box plane (fuselage, wing, tail). The nose points along local -z,
// three.js's forward, and the wheels sit at local y = 0.

import * as THREE from 'three';
import { AIRPLANE_CAMERA } from '../vehicles/airplane/camera.js';

/** Where the pilot's eye sits in the aircraft's local frame, in metres: the module's cockpit offset (#106). */
export const COCKPIT_EYE = AIRPLANE_CAMERA.cockpit;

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
function box(w, h, d, color, x, y, z) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color, flatShading: true }),
  );
  mesh.position.set(x, y, z);
  return mesh;
}

/** @returns {THREE.Object3D} */
export function buildAircraftMesh() {
  const plane = new THREE.Group();
  plane.name = 'aircraft';
  plane.add(box(1.4, 1.4, 8, 0xf4c430, 0, 1.4, 0));      // fuselage
  plane.add(box(1.0, 0.5, 1.2, 0xe63946, 0, 1.2, -4.4)); // nose
  plane.add(box(10, 0.15, 1.6, 0xe63946, 0, 1.3, -0.5)); // wing
  plane.add(box(3.6, 0.12, 1.0, 0xe63946, 0, 1.6, 3.6)); // tailplane
  plane.add(box(0.12, 1.4, 1.0, 0xe63946, 0, 2.6, 3.6)); // fin
  return plane;
}
