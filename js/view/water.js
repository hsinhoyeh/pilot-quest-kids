// water.js — the sea surface (#69, ship slice 3). View code; may import three.
// One flat plane at WATER_LEVEL (-1 m) over the world and the open sea around it, so the drawn
// waterline is where the terrain mesh dips under -1 m. `isWater` uses the same level on
// heightAt; the mesh follows heightAt more finely at the coast (terrain-mesh.js), and
// test/view-harbor.test.js pins how closely the two agree: the drawn waterline within 25 m of
// the isWater shore along the west coast (z -9000..-2000), and every sea sample reachable from
// the harbor spawn drawn under the water, except within 25 m of the shore, where the ground may
// break the surface by at most 1.5 m. The plane costs two triangles in either tier.
// Map look G4 (#236, design decision 4): the water draws the terrain's own ground map (the same
// texture object, untinted, through UVs from the terrain's formula), so the painted sea gives
// the water its colour: turquoise shallows to deep blue, and deep sea out to the horizon by
// clamp-to-edge. Where the seabed is so close under the surface that the depth buffer cannot
// tell the two apart, both draw the same painted colour, so a pixel either surface wins looks alike.
// High tier: moving wave crests, a few lines added to the Lambert shader (it keeps three's
// lighting and fog, so the shared sun and day cycle light the water like the ground). The
// crests are weighted by a sea mask built from the height grid (#333): 0 at the waterline to
// full from 10 m deep, so they do not mark the band where seabed and water meet, and 0 on every
// texel within two grid points of ground at or above the water level. From about 2 km out the
// depth buffer cannot tell the plane from flat land 1 m above it, so the plane wins on land in
// patches; there it shows the ground's own colour and, with the mask at 0, no crest.
// Low tier: the stock material with the same map, no crests.
// Sim axes x east, y up, z north are drawn as three.js (x, y, -z), as in scene.js.

import * as THREE from 'three';
import { heightGrid } from '../world/height-grid.js';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * The wave pattern repeats every TILE metres in x and z (both wave vectors are whole multiples
 * of 2π / TILE), so the shader can work relative to a camera-following origin snapped to TILE
 * without a seam: small numbers keep the phase precise on a tablet GPU far from the origin.
 */
const TILE = 160;

/** The crests reach full weight this many metres below the water level. */
const FULL_DEPTH = 10;
/**
 * Grid points round any ground at or above the water level whose mask is 0. The terrain mesh's
 * triangles all have grid points as corners, and a whole (uncut) cell has a probed grid point
 * within one point of each of its points, so every texel a land triangle's bilinear samples
 * read lies within two points of ground at or above the water (test/water-crest.test.js checks
 * this on the mesh itself).
 */
const LAND_MARGIN = 2;

/**
 * The crest weight at every height-grid point, one byte each, in the grid's order (column k
 * east, row r south from the north edge): round(255 · min(1, depth / FULL_DEPTH)) at depth =
 * WATER_LEVEL - height, and 0 within LAND_MARGIN points (in x and z) of a point at or above
 * WATER_LEVEL.
 * @param {HeightGrid} grid
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function seaMask(grid) {
  const { n, heights } = grid;
  // land[i]: the point is at or above the water; then dilate it by LAND_MARGIN, rows then columns.
  const land = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) land[i] = /** @type {number} */ (heights[i]) >= WATER_LEVEL ? 1 : 0;
  const rows = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) {
      let any = 0;
      for (let d = Math.max(0, k - LAND_MARGIN); d <= Math.min(n - 1, k + LAND_MARGIN) && !any; d++) any = /** @type {number} */ (land[d + n * r]);
      rows[k + n * r] = any;
    }
  }
  const mask = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) {
      let near = 0;
      for (let d = Math.max(0, r - LAND_MARGIN); d <= Math.min(n - 1, r + LAND_MARGIN) && !near; d++) near = /** @type {number} */ (rows[k + n * d]);
      const i = k + n * r;
      const depth = WATER_LEVEL - /** @type {number} */ (heights[i]);
      mask[i] = near ? 0 : Math.round(255 * Math.min(1, depth / FULL_DEPTH));
    }
  }
  return mask;
}

/**
 * @typedef {object} Water
 * @property {THREE.Mesh} object the plane, named 'water'
 * @property {(waves: boolean) => void} setWaves high tier on, low tier off (TIERS[tier].waves)
 * @property {(seconds: number, eye: THREE.Vector3) => void} update the wave clock and the camera
 * @property {(map: THREE.Texture) => void} setMap draws `map` (the terrain's ground map) in both tiers' materials
 */

/**
 * @param {WorldQuery} world
 * @param {THREE.Texture} map the terrain's ground map (ground-material.js); setMap follows a tier swap
 * @param {HeightGrid} [grid] the terrain's height grid (the stage passes the kept one); `heightGrid(world)` when left out
 * @returns {Water}
 */
export function buildWater(world, map, grid = heightGrid(world)) {
  const size = world.halfSize * 8; // out past the fog, like the old open-sea strips
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, WATER_LEVEL, 0);
  // The terrain's UVs (terrain-mesh.js): u = (x + H) / 2H, v = (H - z3) / 2H. The plane is four
  // times the world across, so its UVs run from -1.5 to 2.5 and clamp-to-edge carries the map's
  // deep-sea border out to the plane's edge.
  const H = world.halfSize;
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + H) / (2 * H), (H - pos.getZ(i)) / (2 * H));
  uv.needsUpdate = true;
  // White, like the terrain's material: the map alone gives the colour, so seabed and water agree.
  const flat = new THREE.MeshLambertMaterial({ map });
  flat.userData['waves'] = false;
  const wavy = new THREE.MeshLambertMaterial({ map });
  wavy.userData['waves'] = true;
  // The sea mask: texel (k, r) centred on grid point (k, r), at x = k·step - H and drawn
  // z = r·step - H, so uv = (xz + H) / (n·step) + 0.5 / n. Linear and without mipmaps: a mip
  // would average a land texel with its sea neighbours into a non-zero weight.
  const seaTex = new THREE.DataTexture(seaMask(grid), grid.n, grid.n, THREE.RedFormat, THREE.UnsignedByteType);
  seaTex.generateMipmaps = false;
  seaTex.minFilter = THREE.LinearFilter;
  seaTex.magFilter = THREE.LinearFilter;
  seaTex.wrapS = THREE.ClampToEdgeWrapping;
  seaTex.wrapT = THREE.ClampToEdgeWrapping;
  seaTex.flipY = false;
  seaTex.needsUpdate = true;
  const gridH = ((grid.n - 1) * grid.step) / 2;
  const seaScale = 1 / (grid.n * grid.step);
  const seaOffset = gridH * seaScale + 0.5 / grid.n;
  const uniforms = {
    uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2() },
    uSeaMask: { value: seaTex }, uSeaScale: { value: new THREE.Vector2(seaScale, seaScale) }, uSeaOffset: { value: new THREE.Vector2(seaOffset, seaOffset) },
  };
  wavy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uOrigin;\nuniform vec2 uSeaScale;\nuniform vec2 uSeaOffset;\nvarying vec2 vWaterXZ;\nvarying vec2 vSeaUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz - uOrigin;
      vSeaUv = (modelMatrix * vec4(transformed, 1.0)).xz * uSeaScale + uSeaOffset;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform sampler2D uSeaMask;\nvarying vec2 vWaterXZ;\nvarying vec2 vSeaUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float k = 6.2831853 / ${TILE.toFixed(1)};
        float bend = 0.9 * sin(k * dot(vWaterXZ, vec2(-1.0, 3.0)) + uTime * 0.6);
        float a = sin(k * dot(vWaterXZ, vec2(4.0, 1.0)) + uTime * 1.3 + bend);
        float b = sin(k * dot(vWaterXZ, vec2(-2.0, 5.0)) + uTime * 1.7);
        float crest = smoothstep(0.7, 1.0, a) * (0.6 + 0.4 * b);
        float near = 1.0 - smoothstep(300.0, 2500.0, length(vViewPosition));
        // The sea mask: 0 over and near land, rising to 1 from 10 m deep.
        float sea = texture2D( uSeaMask, vSeaUv ).r;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.93, 1.0), 0.45 * crest * near * sea);
      }`);
  };
  const mesh = new THREE.Mesh(geo, wavy);
  mesh.name = 'water';
  return {
    object: mesh,
    setWaves(waves) {
      mesh.material = waves ? wavy : flat;
    },
    setMap(next) {
      flat.map = next;
      wavy.map = next;
    },
    update(seconds, eye) {
      uniforms.uTime.value = seconds;
      uniforms.uOrigin.value.set(Math.round(eye.x / TILE) * TILE, Math.round(eye.z / TILE) * TILE);
    },
  };
}
