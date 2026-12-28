// Harbor view, reverse waterline direction (#87). view-harbor.test.js floods the sea a ship can
// reach and checks no sea is drawn as land. This file checks the opposite over the whole
// reachable coast: land bordering that sea must not be drawn under water (a ship would see
// water where the hull cannot go, and the sim would say "land" over drawn sea). The oracle is
// the sim's own isWater / distanceToShore, never the mesh under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { HARBOR_SPAWN, WATER_LEVEL, WORLD, distanceToShore, isWater } = await import('../js/world/terrain.js');

/** How far the drawn waterline may sit from the isWater shore, in metres (as view-harbor.test.js). */
const WATERLINE_TOLERANCE = 25;
/** Land within this many metres of reachable sea is checked. */
const COAST_BAND = 60;

const terrain = buildTerrainMesh(WORLD);
terrain.updateMatrixWorld(true);

/**
 * The drawn terrain height at sim (x, z), read off the mesh's triangles through a bucket grid.
 * @type {(x: number, z: number) => number}
 */
const drawnHeight = (() => {
  const pos = terrain.geometry.getAttribute('position');
  const H = WORLD.halfSize;
  const B = 125;
  const nb = Math.ceil((2 * H) / B);
  /** @type {number[][]} */
  const buckets = Array.from({ length: nb * nb }, () => []);
  /** @type {(v: number) => number} */
  const bucketOf = (v) => Math.min(nb - 1, Math.max(0, Math.floor((v + H) / B)));
  // Per triangle corner: [x, z, y] in sim axes (north is -z in three.js).
  const tri = new Float64Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) tri.set([pos.getX(v), -pos.getZ(v), pos.getY(v)], v * 3);
  for (let t = 0; t < pos.count / 3; t++) {
    const o = t * 9;
    const xs = [tri[o], tri[o + 3], tri[o + 6]].map(Number);
    const zs = [tri[o + 1], tri[o + 4], tri[o + 7]].map(Number);
    for (let i = bucketOf(Math.min(...xs)); i <= bucketOf(Math.max(...xs)); i++) {
      for (let j = bucketOf(Math.min(...zs)); j <= bucketOf(Math.max(...zs)); j++) buckets[i + nb * j]?.push(o);
    }
  }
  return (x, z) => {
    for (const o of buckets[bucketOf(x) + nb * bucketOf(z)] ?? []) {
      const [ax, az, ay, bx, bz, by, cx, cz, cy] = /** @type {[number, number, number, number, number, number, number, number, number]} */ (Array.from(tri.subarray(o, o + 9)));
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * ay + l2 * by + l3 * cy;
    }
    assert.fail(`no terrain triangle under (${x}, ${z})`);
  };
})();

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
  const far = wet.filter(([x, z]) => distanceToShore(x, z) > WATERLINE_TOLERANCE);
  /** @type {(list: Array<readonly [number, number]>) => string} */
  const show = (list) => list.slice(0, 5).map(([x, z]) => `(${x}, ${z}) drawn ${drawnHeight(x, z).toFixed(2)} m, land by isWater`).join(', ');
  assert.equal(far.length, 0, `${wet.length} of ${coast.length} land samples near the reachable sea are drawn under water, ${far.length} of them more than ${WATERLINE_TOLERANCE} m from the shore: ${show(far)}`);
});
