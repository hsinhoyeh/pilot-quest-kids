// terrain-mesh.js — builds the low-poly terrain mesh from heightAt. View code; may import three.
// Sim axes are x east, y up, z north; three.js draws north as -z (see scene.js).

import * as THREE from 'three';
import { SEA_COLOR } from './sky.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** Cells per side of the terrain grid: 128² cells, 32,768 triangles (the Slice 0 spike's budget). */
const SEGMENTS = 128;
const FIELD_COLORS = [0x7cc46a, 0x6ab35a, 0x8fd16f, 0x9bcf5e];
/** Height bands above the fields, lowest first: [top of band in metres, colour]. */
const BANDS = /** @type {const} */ ([[60, null], [180, 0x5fa052], [280, 0x8c8a5a], [340, 0x9b8b78], [Infinity, 0xf4f4f4]]);

/**
 * The colour of a cell from its height: sea below the shore, then the field patchwork,
 * then hills, rock and snow.
 * @param {number} h metres
 * @param {number} field the patchwork colour for this cell
 * @returns {number}
 */
function cellColor(h, field) {
  if (h < -1) return SEA_COLOR;
  if (h < 0) return 0xe8d79a; // sand at the shoreline
  for (const [top, color] of BANDS) if (h < top) return color ?? field;
  return field;
}

/**
 * A deterministic per-cell pick, so the patchwork is the same on every load.
 * @param {number} i
 * @param {number} j
 * @returns {number} 0..3
 */
function cellShade(i, j) {
  const h = Math.imul(i * 73856093 ^ j * 19349663, 0x5bd1e995) >>> 0;
  return h % FIELD_COLORS.length;
}

/**
 * Flat-shaded ground covering the whole world, heights from `world.heightAt`: a patchwork
 * of fields on the flat, hills, rock and snow higher up, and sea floor at the coast.
 * @param {WorldQuery} world
 * @returns {THREE.Mesh}
 */
export function buildTerrainMesh(world) {
  const size = 2 * world.halfSize;
  const geo = new THREE.PlaneGeometry(size, size, SEGMENTS, SEGMENTS).toNonIndexed();
  geo.rotateX(-Math.PI / 2); // lie in the x/z plane, +y up
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  const cell = size / SEGMENTS;
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v);
    const zSim = -pos.getZ(v);
    pos.setY(v, world.heightAt(x, zSim));
    if (v % 6 === 0) {
      // Two triangles (6 vertices) per cell; colour the cell by the ground at its first vertex.
      const i = Math.floor((x + world.halfSize) / cell);
      const j = Math.floor((zSim + world.halfSize) / cell);
      color.setHex(cellColor(world.heightAt(x, zSim), FIELD_COLORS[cellShade(i, j)] ?? 0x7cc46a));
    }
    colors.set([color.r, color.g, color.b], v * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.name = 'terrain';
  return mesh;
}

/**
 * The home runway: asphalt strip plus centreline dashes and threshold bars.
 * @param {{ readonly length: number; readonly width: number }} runway
 * @returns {THREE.Group}
 */
export function buildRunwayMesh(runway) {
  const group = new THREE.Group();
  group.name = 'runway';
  const strip = new THREE.Mesh(
    new THREE.PlaneGeometry(runway.width, runway.length),
    new THREE.MeshLambertMaterial({ color: 0x4a4e57 }),
  );
  strip.rotation.x = -Math.PI / 2;
  strip.position.y = 0.05;
  group.add(strip);

  const paint = new THREE.MeshLambertMaterial({ color: 0xf5f5f5 });
  const dash = new THREE.PlaneGeometry(1, 1);
  const marks = [];
  for (let along = 60; along < runway.length - 60; along += 50) marks.push({ x: 0, along, w: 1, l: 20 });
  for (const along of [12, runway.length - 12]) {
    for (let x = -runway.width / 2 + 4; x <= runway.width / 2 - 4; x += 4) marks.push({ x, along, w: 1.8, l: 18 });
  }
  const bars = new THREE.InstancedMesh(dash, paint, marks.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  marks.forEach((mk, k) => {
    const zSim = mk.along - runway.length / 2;
    m.compose(new THREE.Vector3(mk.x, 0.1, -zSim), q, new THREE.Vector3(mk.w, mk.l, 1));
    bars.setMatrixAt(k, m);
  });
  group.add(bars);
  return group;
}
