// Harbor view, reverse waterline direction (#87). view-harbor.test.js floods the sea a ship can
// reach and checks no sea is drawn as land. This file checks the opposite over the whole
// reachable coast: land bordering that sea must not be drawn under water (a ship would see
// water where the hull cannot go, and the sim would say "land" over drawn sea). The oracle is
// the sim's own isWater, never the mesh under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { drawnHeightOf } from './support/drawn-height.js';

register('./support/three-hook.js', import.meta.url);

const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { HARBOR_SPAWN, WATER_LEVEL, WORLD, isWater } = await import('../js/world/terrain.js');

/** How far the drawn waterline may sit from the isWater shore, in metres (as view-harbor.test.js). */
const WATERLINE_TOLERANCE = 25;
/** Land within this many metres of reachable sea is checked. */
const COAST_BAND = 60;

const terrain = buildTerrainMesh(WORLD);
terrain.updateMatrixWorld(true);

/** The drawn terrain height at sim (x, z): the lookup view-harbor.test.js checks against a ray cast. */
const drawnHeight = drawnHeightOf(terrain, WORLD.halfSize);

/**
 * Metres from (x, z) to the nearest sample the sim calls water, by a local brute-force search
 * on a 1 m grid out to `radius`. Every distance is to a sample isWater calls water, so it is
 * never under the true distance, and over it by under a metre where the water is wider than a
 * metre. Infinity when no water lies within `radius`. Unlike distanceToShore, which is only
 * accurate to SHORE_TOLERANCE (40 m), it asks isWater itself.
 * @param {number} x
 * @param {number} z
 * @param {number} radius metres, a whole number
 * @returns {number}
 */
function nearestWaterWithin(x, z, radius) {
  let best = Infinity;
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const d = Math.hypot(dx, dz);
      if (d < best && isWater(x + dx, z + dz)) best = d;
    }
  }
  return best;
}

test('the local water search finds the nearest isWater sample (where distanceToShore says 22.18 m, as written, it finds 8.5 m), straight and diagonal', () => {
  // (10040, -10040) is in the (+x, -z) corner of the square sea, where distanceToShore says
  // 22.18 m (as written, not asserted here); the nearest water by an exhaustive 0.1 m search is
  // 8.50 m away.
  const d = nearestWaterWithin(10040, -10040, 30);
  assert.ok(Math.abs(d - 8.5) <= 1, `${d} m, expected 8.5 m within 1 m`);
  assert.ok(!isWater(10040, -10040), 'the sample is land');
  // (10580, -540) is one of the wet samples, with its nearest water diagonal: 11.96 m by an
  // independent 0.25 m search (12.08 m on the 1 m grid). A Chebyshev search would say 9, a
  // city-block or axis-only one 14, so only the Euclidean distance passes.
  const diagonal = nearestWaterWithin(10580, -540, 30);
  assert.ok(Math.abs(diagonal - 11.96) <= 1, `${diagonal} m, expected 11.96 m within 1 m`);
  assert.ok(!isWater(10580, -540), 'the sample is land');
  assert.equal(nearestWaterWithin(0, 0, 30), Infinity, 'no water within 30 m of the home runway');
});

test(`land within ${COAST_BAND} m of the reachable sea is not drawn under water beyond ${WATERLINE_TOLERANCE} m of the shore`, () => {
  const G = 20;
  const H = WORLD.halfSize;
  const n = Math.round((2 * H) / G) + 1;
  /** @type {(i: number) => number} */
  const at = (i) => -H + i * G;
  // Flood the sea from the harbor spawn through isWater samples (the ship's reachable sea).
  const sea = new Uint8Array(n * n);
  const start = Math.round((HARBOR_SPAWN.pos.x + H) / G) + n * Math.round((HARBOR_SPAWN.pos.z + H) / G);
  sea[start] = 1;
  const queue = [start];
  let reached = 0;
  while (queue.length > 0) {
    const c = /** @type {number} */ (queue.pop());
    const i = c % n;
    const j = (c - i) / n;
    reached++;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + /** @type {number} */ (di);
      const jj = j + /** @type {number} */ (dj);
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const k = ii + n * jj;
      if (sea[k] || !isWater(at(ii), at(jj))) continue;
      sea[k] = 1;
      queue.push(k);
    }
  }
  assert.ok(reached > 200000, `the whole sea ring is reached (${reached} samples)`);

  // Land samples with reachable sea within COAST_BAND metres.
  const r = Math.floor(COAST_BAND / G);
  /** @type {Array<readonly [number, number]>} */
  const coast = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (sea[i + n * j] || isWater(at(i), at(j))) continue;
      let near = false;
      for (let dj = -r; dj <= r && !near; dj++) {
        for (let di = -r; di <= r && !near; di++) {
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
          if (sea[ii + n * jj] && Math.hypot(di * G, dj * G) <= COAST_BAND) near = true;
        }
      }
      if (near) coast.push([at(i), at(j)]);
    }
  }
  assert.ok(coast.length > 5000, `the reachable coast is sampled (${coast.length} land samples)`);

  const wet = coast.filter(([x, z]) => drawnHeight(x, z) < WATER_LEVEL);
  // The distance is measured with isWater itself, searching one tolerance plus a margin out: a
  // wet sample with no water that close is far. distanceToShore is not used here: it is only
  // within SHORE_TOLERANCE (40 m) of the truth, and at (10040, -10040) it says 22.18 m where
  // the nearest water is 8.50 m away.
  const far = wet.filter(([x, z]) => nearestWaterWithin(x, z, WATERLINE_TOLERANCE + 5) > WATERLINE_TOLERANCE);
  /** @type {(list: Array<readonly [number, number]>) => string} */
  const show = (list) => list.slice(0, 5).map(([x, z]) => `(${x}, ${z}) drawn ${drawnHeight(x, z).toFixed(2)} m, land by isWater`).join(', ');
  assert.equal(far.length, 0, `${wet.length} of ${coast.length} land samples near the reachable sea are drawn under water, ${far.length} of them more than ${WATERLINE_TOLERANCE} m from the shore: ${show(far)}`);
});
