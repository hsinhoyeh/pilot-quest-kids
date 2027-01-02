// landing-aids.js — the runway outline and the glide path marker (design doc, component 9, S6).
// View code; may import three. Sim axes are x east, y up, z north; three.js draws north as -z.
// Where the marker sits comes from js/world/approach.js, the same numbers the landing script
// and the golden pilot use, so what the child sees is what the co-pilot checks.

import * as THREE from 'three';
import { APPROACH, glidePathMarkers } from '../world/approach.js';
import { DECAL_MARK } from './terrain-mesh.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * Bright edge stripes along both sides and across both ends of the runway, so its outline
 * reads from the air at approach distance. The stripes and blocks are decals 12 cm above the
 * ground, polygon-offset in the marks' layer (terrain-mesh.js DECAL_MARK).
 * @param {{ readonly length: number; readonly width: number }} runway
 * @returns {THREE.Group}
 */
export function buildRunwayOutline(runway) {
  const group = new THREE.Group();
  group.name = 'runway-outline';
  const paint = new THREE.MeshBasicMaterial({ color: 0xfff4c2, ...DECAL_MARK }); // a decal 12 cm up: polygon-offset in front of the strip
  const line = 1.5;
  const sides = [
    { x: -runway.width / 2, z: 0, w: line, l: runway.length },
    { x: runway.width / 2, z: 0, w: line, l: runway.length },
    { x: 0, z: -runway.length / 2, w: runway.width + line, l: line },
    { x: 0, z: runway.length / 2, w: runway.width + line, l: line },
  ];
  for (const s of sides) {
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.l), paint);
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(s.x, 0.12, -s.z);
    group.add(stripe);
  }
  // The aim point: two wide blocks where the glide path meets the runway.
  for (const x of [-runway.width / 4, runway.width / 4]) {
    const block = new THREE.Mesh(new THREE.PlaneGeometry(6, 40), paint);
    block.rotation.x = -Math.PI / 2;
    block.position.set(x, 0.12, -(-runway.length / 2 + APPROACH.aimAlong));
    group.add(block);
  }
  return group;
}

/**
 * Hoops floating along the glide path, facing the approach: flying through them is
 * following the path. Hidden until the frame says the plane is on approach.
 * @param {WorldQuery} world
 * @returns {THREE.InstancedMesh}
 */
export function buildGlidePathMarker(world) {
  const points = glidePathMarkers(world);
  const hoop = new THREE.TorusGeometry(12, 0.8, 6, 16);
  const mat = new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.85 });
  const mesh = new THREE.InstancedMesh(hoop, mat, points.length);
  const m = new THREE.Matrix4();
  // A torus lies in its local x/y plane, so it already faces along z: the runway direction.
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  points.forEach((p, k) => {
    m.compose(new THREE.Vector3(p.x, p.y, -p.z), q, one);
    mesh.setMatrixAt(k, m);
  });
  mesh.name = 'glide-path';
  mesh.visible = false;
  return mesh;
}
