// Geometry unchanged (map look design, Test strategy §1). The terrain mesh reads its heights from
// the shared height grid (js/world/height-grid.js); its positions must stay bit for bit what
// commit 8073d41 built, so every waterline, camera and budget test keeps holding unedited.
// The fingerprint literals come from test/support/terrain-fingerprint.js, recorded on 8073d41.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';

import { TERRAIN_POSITION_SHA256, TERRAIN_TRIANGLES } from './support/terrain-fingerprint.js';
import { rng } from './support/rng.js';

register('./support/three-hook.js', import.meta.url);

const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { heightGrid, sampleGrid } = await import('../js/world/height-grid.js');
const { WORLD } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */

/**
 * WORLD with a heightAt that counts its calls.
 * @returns {{ world: WorldQuery; calls: () => number }}
 */
function countingWorld() {
  let n = 0;
  return {
    world: { ...WORLD, heightAt: (x, z) => { n++; return WORLD.heightAt(x, z); } },
    calls: () => n,
  };
}

/**
 * @param {import('three').Mesh} mesh
 * @returns {Float32Array}
 */
function positions(mesh) {
  return /** @type {Float32Array} */ (mesh.geometry.getAttribute('position').array);
}

test("the terrain mesh's positions are bit-identical to 8073d41", () => {
  const p = positions(buildTerrainMesh(WORLD));
  const sha = createHash('sha256').update(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)).digest('hex');
  assert.equal(sha, TERRAIN_POSITION_SHA256);
});

test('the terrain mesh has the triangle count recorded on 8073d41', () => {
  assert.equal(positions(buildTerrainMesh(WORLD)).length / 9, TERRAIN_TRIANGLES);
});

// The grid's points, as the design states them: 513 per side, column k east from x = -H,
// row r south from the north edge z = +H, at (k / 4)·cell - H and H - (r / 4)·cell with
// cell = 2H / 128 (46.875 m apart in the 24 km world).
const H = WORLD.halfSize;
const CELL = (2 * H) / 128;

test('heightGrid is 513 × 513 points 46.875 m apart, row 0 north', () => {
  const grid = heightGrid(WORLD);
  assert.equal(grid.n, 513);
  assert.equal(grid.step, 46.875);
  assert.equal(grid.heights.length, 513 * 513);
  assert.equal(grid.heights[0], WORLD.heightAt(-H, H), 'point (0, 0) is the north-west corner');
  assert.equal(grid.heights[512 + 513 * 512], WORLD.heightAt(H, -H), 'the last point is the south-east corner');
});

test('heightGrid equals heightAt at 1,000 seeded grid points exactly', () => {
  const grid = heightGrid(WORLD);
  const next = rng(232);
  for (let i = 0; i < 1000; i++) {
    const k = Math.floor(next() * 513);
    const r = Math.floor(next() * 513);
    const want = WORLD.heightAt((k / 4) * CELL - H, H - (r / 4) * CELL);
    assert.equal(grid.heights[k + 513 * r], want, `point (${k}, ${r})`);
  }
});

test('heightGrid makes exactly 263,169 heightAt calls', () => {
  const { world, calls } = countingWorld();
  heightGrid(world);
  assert.equal(calls(), 263169);
});

test('buildTerrainMesh given a grid reads every height from it: no heightAt call', () => {
  const grid = heightGrid(WORLD);
  const { world, calls } = countingWorld();
  const p = positions(buildTerrainMesh(world, grid));
  assert.equal(calls(), 0);
  assert.equal(p.length / 9, TERRAIN_TRIANGLES);
});

test('sampleGrid is the bilinear lookup: exact on grid points, linear between them, clamped outside', () => {
  // A hand-made 3 × 3 grid 10 m apart: x from -10 to 10, row 0 at z = +10 (north).
  const grid = { n: 3, step: 10, heights: new Float64Array([
    0, 10, 20, // z = +10
    30, 40, 50, // z = 0
    60, 70, 80, // z = -10
  ]) };
  assert.equal(sampleGrid(grid, -10, 10), 0, 'north-west corner');
  assert.equal(sampleGrid(grid, 10, -10), 80, 'south-east corner');
  assert.equal(sampleGrid(grid, 0, 0), 40, 'centre');
  assert.equal(sampleGrid(grid, -5, 10), 5, 'halfway along the north row');
  assert.equal(sampleGrid(grid, -10, 5), 15, 'halfway down the west column');
  assert.equal(sampleGrid(grid, 5, -5), 60, 'the middle of the south-east square: (40 + 50 + 70 + 80) / 4');
  assert.equal(sampleGrid(grid, -50, 50), 0, 'clamped beyond the north-west corner');
  assert.equal(sampleGrid(grid, 50, -50), 80, 'clamped beyond the south-east corner');
});

test('sampleGrid on the world grid equals heightAt at grid points', () => {
  const grid = heightGrid(WORLD);
  for (const [k, r] of /** @type {const} */ ([[0, 0], [256, 256], [100, 400], [512, 3], [37, 512]])) {
    const x = (k / 4) * CELL - H;
    const z = H - (r / 4) * CELL;
    assert.equal(sampleGrid(grid, x, z), WORLD.heightAt(x, z), `point (${k}, ${r})`);
  }
});
