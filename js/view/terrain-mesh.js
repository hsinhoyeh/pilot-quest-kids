// terrain-mesh.js — builds the low-poly terrain mesh from heightAt. View code; may import three.
// Sim axes are x east, y up, z north; three.js draws north as -z (see scene.js).

import * as THREE from 'three';
import { WATER_LEVEL } from '../world/terrain.js';
import { SEA_COLOR } from './sky.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** Cells per side of the terrain grid: 128² cells, 32,768 triangles (the Slice 0 spike's budget), plus the coast's split cells. */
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
 * Coastal cells, the cells the waterline crosses, are drawn as COAST_SPLIT² smaller cells so
 * the drawn coast follows the isWater shore (#81): across a whole 187.5 m cell the flat
 * triangles can miss it by 200 m. About 560 of the 16,384 cells, so about +17k triangles.
 */
const COAST_SPLIT = 4;
/**
 * Samples per cell side when looking for the waterline in a cell (corners, edge midpoints and
 * the centre). COAST_SPLIT is a multiple of it, so the samples are also sub-cell corners.
 */
const COAST_PROBE = 2;

/**
 * Flat-shaded ground covering the whole world, heights from `world.heightAt`: a patchwork
 * of fields on the flat, hills, rock and snow higher up, and sea floor at the coast.
 *
 * The grid is SEGMENTS² cells of two triangles each, laid out and wound as a three.js
 * PlaneGeometry, so away from the coast the mesh is the ground it was before #81. The ground
 * is probed on a grid COAST_PROBE times finer; a cell whose probes (edges included) are partly
 * under the water level and partly not is a coastal cell, drawn as COAST_SPLIT² sub-cells.
 * Where a coastal cell borders a whole one, the samples on their shared edge are put on that
 * edge's straight line, so the two meet without a crack: the waterline does not cross that
 * edge, or the neighbour would be coastal too.
 * @param {WorldQuery} world
 * @returns {THREE.Mesh}
 */
export function buildTerrainMesh(world) {
  const H = world.halfSize;
  const cell = (2 * H) / SEGMENTS;
  const s = COAST_SPLIT;
  const p = COAST_PROBE;
  const step = s / p;
  // Ground on the probe grid: column k east from x = -H, row r south from the north edge
  // (sim z = +H, PlaneGeometry's first row after rotateX(-π/2)).
  const n = SEGMENTS * p + 1;
  const ground = new Float64Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) ground[k + n * r] = world.heightAt((k / p) * cell - H, H - (r / p) * cell);
  }
  /**
   * The ground at column k, row r of the COAST_SPLIT grid: off the probe grid it is asked for.
   * @param {number} k
   * @param {number} r
   * @returns {number}
   */
  const sample = (k, r) => (k % step === 0 && r % step === 0
    ? /** @type {number} */ (ground[k / step + n * (r / step)])
    : world.heightAt((k / s) * cell - H, H - (r / s) * cell));

  const coastal = new Uint8Array(SEGMENTS * SEGMENTS);
  let coastCells = 0;
  for (let iy = 0; iy < SEGMENTS; iy++) {
    for (let ix = 0; ix < SEGMENTS; ix++) {
      let wet = 0;
      for (let r = iy * p; r <= (iy + 1) * p; r++) {
        for (let k = ix * p; k <= (ix + 1) * p; k++) if (/** @type {number} */ (ground[k + n * r]) < WATER_LEVEL) wet++;
      }
      if (wet > 0 && wet < (p + 1) * (p + 1)) {
        coastal[ix + SEGMENTS * iy] = 1;
        coastCells++;
      }
    }
  }
  /** @type {(ix: number, iy: number) => boolean} */
  const isCoastal = (ix, iy) => ix >= 0 && iy >= 0 && ix < SEGMENTS && iy < SEGMENTS && coastal[ix + SEGMENTS * iy] === 1;

  const quads = SEGMENTS * SEGMENTS + coastCells * (s * s - 1);
  const positions = new Float32Array(quads * 18);
  const colors = new Float32Array(quads * 18);
  let o = 0;
  const color = new THREE.Color();
  /**
   * Two triangles for the quad with corners a (north-west), b (south-west), c (south-east),
   * d (north-east), as PlaneGeometry winds them: (a, b, d) and (b, c, d). Each corner is
   * [x, y, three.js z]; the quad is coloured by the ground at a.
   * @param {readonly number[]} a
   * @param {readonly number[]} b
   * @param {readonly number[]} c
   * @param {readonly number[]} d
   * @param {number} field the patchwork colour of the cell
   */
  const quad = (a, b, c, d, field) => {
    color.setHex(cellColor(/** @type {number} */ (a[1]), field));
    for (const v of [a, b, d, b, c, d]) {
      positions.set(v, o);
      colors[o] = color.r;
      colors[o + 1] = color.g;
      colors[o + 2] = color.b;
      o += 3;
    }
  };

  for (let iy = 0; iy < SEGMENTS; iy++) {
    for (let ix = 0; ix < SEGMENTS; ix++) {
      const x0 = ix * cell - H;
      const z0 = iy * cell - H; // three.js z of the cell's north edge
      const field = FIELD_COLORS[cellShade(ix, SEGMENTS - iy)] ?? 0x7cc46a;
      const [k0, r0] = [ix * s, iy * s];
      if (!isCoastal(ix, iy)) {
        quad(
          [x0, sample(k0, r0), z0], [x0, sample(k0, r0 + s), z0 + cell],
          [x0 + cell, sample(k0 + s, r0 + s), z0 + cell], [x0 + cell, sample(k0 + s, r0), z0], field,
        );
        continue;
      }
      const north = isCoastal(ix, iy - 1);
      const south = isCoastal(ix, iy + 1);
      const west = isCoastal(ix - 1, iy);
      const east = isCoastal(ix + 1, iy);
      /** @type {(u: number, w: number) => number[]} the sample u east and w south of the north-west corner */
      const at = (u, w) => {
        const t = u / s;
        const q = w / s;
        let y = sample(k0 + u, r0 + w);
        if (w === 0 && !north) y = sample(k0, r0) * (1 - t) + sample(k0 + s, r0) * t;
        else if (w === s && !south) y = sample(k0, r0 + s) * (1 - t) + sample(k0 + s, r0 + s) * t;
        else if (u === 0 && !west) y = sample(k0, r0) * (1 - q) + sample(k0, r0 + s) * q;
        else if (u === s && !east) y = sample(k0 + s, r0) * (1 - q) + sample(k0 + s, r0 + s) * q;
        return [x0 + t * cell, y, z0 + q * cell];
      };
      for (let w = 0; w < s; w++) {
        for (let u = 0; u < s; u++) quad(at(u, w), at(u, w + 1), at(u + 1, w + 1), at(u + 1, w), field);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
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
