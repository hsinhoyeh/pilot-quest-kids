// terrain-mesh.js — builds the terrain mesh from the shared height grid
// (js/world/height-grid.js), with UVs onto the painted ground map and smooth normals from the
// grid (map look design, decision 2). View code; may import three.
// Sim axes are x east, y up, z north; three.js draws north as -z (see scene.js).

import * as THREE from 'three';
import { heightGrid } from '../world/height-grid.js';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** Cells per side of the terrain grid: 128² cells, 32,768 triangles (the Slice 0 spike's budget), plus the coast's split cells. */
const SEGMENTS = 128;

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
 * The ground covering the whole world, heights from the height grid, drawn with `material`
 * (the painted ground map, js/view/ground-material.js, in the stage).
 *
 * The grid is SEGMENTS² cells of two triangles each, laid out and wound as a three.js
 * PlaneGeometry, so away from the coast the mesh is the ground it was before #81. The ground
 * is probed on a grid COAST_PROBE times finer; a cell whose probes (edges included) are partly
 * under the water level and partly not is a coastal cell, drawn as COAST_SPLIT² sub-cells.
 * Where a coastal cell borders a whole one, the samples on their shared edge are put on that
 * edge's straight line, so the two meet without a crack: the waterline does not cross that
 * edge, or the neighbour would be coastal too.
 *
 * Every height comes from `grid` (map look design, component 2), the COAST_SPLIT grid; the mesh
 * makes no heightAt call itself. heightGrid(world) asks heightAt with the formula this function
 * used before the grid, so its mesh is bit for bit the one it built then.
 *
 * Each vertex has a uv onto the world-wide map, u = (x + H) / 2H and v = (H - z₃) / 2H in
 * three.js axes (v = 0 on the south edge, the map's row 0), and a normal from the grid's slope
 * at its grid point by central differences (one-sided on the grid's edge). Every vertex lies on
 * a grid point, so vertices at one position share one normal and the hills shade smoothly.
 * @param {WorldQuery} world
 * @param {HeightGrid} [grid] `heightGrid(world)` when left out
 * @param {THREE.Material} [material] a plain Lambert material when left out
 * @returns {THREE.Mesh}
 */
export function buildTerrainMesh(world, grid = heightGrid(world), material = new THREE.MeshLambertMaterial()) {
  const H = world.halfSize;
  const cell = (2 * H) / SEGMENTS;
  const s = COAST_SPLIT;
  const p = COAST_PROBE;
  const step = s / p;
  // The COAST_SPLIT grid: column k east from x = -H, row r south from the north edge
  // (sim z = +H, PlaneGeometry's first row after rotateX(-π/2)).
  const n = SEGMENTS * s + 1;
  if (grid.n !== n || grid.step !== cell / s) throw new Error(`terrain mesh: expected a ${n}² height grid ${cell / s} m apart`);
  const heights = grid.heights;
  /**
   * The ground at column k, row r of the COAST_SPLIT grid.
   * @param {number} k
   * @param {number} r
   * @returns {number}
   */
  const sample = (k, r) => /** @type {number} */ (heights[k + n * r]);
  /**
   * The unit normal at grid point (k, r) in three.js axes, from the grid's slope by central
   * differences (one-sided on the edge): (-∂h/∂x, 1, -∂h/∂z₃), normalised. Row r grows south,
   * which is +z₃.
   * @param {number} k
   * @param {number} r
   * @returns {[number, number, number]}
   */
  const gridNormal = (k, r) => {
    const [kw, ke] = [Math.max(0, k - 1), Math.min(n - 1, k + 1)];
    const [rn, rs] = [Math.max(0, r - 1), Math.min(n - 1, r + 1)];
    const dx = (sample(ke, r) - sample(kw, r)) / ((ke - kw) * grid.step);
    const dz3 = (sample(k, rs) - sample(k, rn)) / ((rs - rn) * grid.step);
    const len = Math.hypot(dx, 1, dz3);
    return [-dx / len, 1 / len, -dz3 / len];
  };

  const coastal = new Uint8Array(SEGMENTS * SEGMENTS);
  let coastCells = 0;
  for (let iy = 0; iy < SEGMENTS; iy++) {
    for (let ix = 0; ix < SEGMENTS; ix++) {
      let wet = 0;
      for (let r = iy * p; r <= (iy + 1) * p; r++) {
        for (let k = ix * p; k <= (ix + 1) * p; k++) if (sample(k * step, r * step) < WATER_LEVEL) wet++;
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
  const normals = new Float32Array(quads * 18);
  const uvs = new Float32Array(quads * 12);
  let o = 0;
  /**
   * Two triangles for the quad with corners a (north-west), b (south-west), c (south-east),
   * d (north-east), as PlaneGeometry winds them: (a, b, d) and (b, c, d). Each corner is
   * [x, y, three.js z, grid column k, grid row r].
   * @param {readonly number[]} a
   * @param {readonly number[]} b
   * @param {readonly number[]} c
   * @param {readonly number[]} d
   */
  const quad = (a, b, c, d) => {
    for (const v of [a, b, d, b, c, d]) {
      const [x = 0, y = 0, z3 = 0, k = 0, r = 0] = v;
      positions[o] = x;
      positions[o + 1] = y;
      positions[o + 2] = z3;
      normals.set(gridNormal(k, r), o);
      uvs[(o / 3) * 2] = (x + H) / (2 * H);
      uvs[(o / 3) * 2 + 1] = (H - z3) / (2 * H);
      o += 3;
    }
  };

  for (let iy = 0; iy < SEGMENTS; iy++) {
    for (let ix = 0; ix < SEGMENTS; ix++) {
      const x0 = ix * cell - H;
      const z0 = iy * cell - H; // three.js z of the cell's north edge
      const [k0, r0] = [ix * s, iy * s];
      if (!isCoastal(ix, iy)) {
        quad(
          [x0, sample(k0, r0), z0, k0, r0], [x0, sample(k0, r0 + s), z0 + cell, k0, r0 + s],
          [x0 + cell, sample(k0 + s, r0 + s), z0 + cell, k0 + s, r0 + s], [x0 + cell, sample(k0 + s, r0), z0, k0 + s, r0],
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
        return [x0 + t * cell, y, z0 + q * cell, k0 + u, r0 + w];
      };
      for (let w = 0; w < s; w++) {
        for (let u = 0; u < s; u++) quad(at(u, w), at(u, w + 1), at(u + 1, w + 1), at(u + 1, w));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'terrain';
  return mesh;
}

/**
 * Depth offsets for the runway decals (map look design, decision 4): the strip lies 5 cm above
 * the ground and the marks 10 cm (the outline and aim blocks in landing-aids.js 12 cm), less
 * than one depth-buffer step from about 500 m out at near 0.3 m / far 30 km. Polygon offset
 * counts in depth-buffer steps, not metres, so it keeps them in front at every distance, in
 * layers: the strip over the ground, the marks over the strip.
 */
export const DECAL_STRIP = Object.freeze({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
/** The marks', the outline's and the aim blocks' layer: in front of the strip (see DECAL_STRIP). */
export const DECAL_MARK = Object.freeze({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });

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
    new THREE.MeshLambertMaterial({ color: 0x4a4e57, ...DECAL_STRIP }),
  );
  strip.rotation.x = -Math.PI / 2;
  strip.position.y = 0.05;
  group.add(strip);

  const paint = new THREE.MeshLambertMaterial({ color: 0xf5f5f5, ...DECAL_MARK });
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
