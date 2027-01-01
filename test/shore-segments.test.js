// shoreSegments (cockpit dashboard design, decision 3): the radar's coastline is the shoreline
// terrain.js already samples once for distanceToShore, never a second sample of the world. Its own
// file, so the shoreline cache starts cold here.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HARBOR, WORLD, distanceToShore, shoreSampleCount, shoreSegments, warmShore } from '../js/world/terrain.js';
import { rng } from './support/rng.js';

test('shoreSegments: after the warm-up it is the one shared sample, and asking again samples nothing', () => {
  assert.equal(shoreSampleCount(), 0, 'cold: nothing sampled at import');
  warmShore();
  assert.equal(shoreSampleCount(), 1);
  const shore = shoreSegments();
  assert.equal(shoreSegments(), shore, 'the same array every time, not a copy');
  distanceToShore(HARBOR.quay.x, HARBOR.quay.z);
  assert.equal(shoreSampleCount(), 1, 'the count, not wall-clock time, is the proof');
});

test('shoreSegments: cold, the first call samples once, as distanceToShore does', async () => {
  // A query makes a second instance of the module, with its own cold cache.
  const url = new URL('../js/world/terrain.js?cold', import.meta.url).href;
  /** @type {typeof import('../js/world/terrain.js')} */
  const cold = await import(url);
  assert.equal(cold.shoreSampleCount(), 0);
  const shore = cold.shoreSegments();
  assert.equal(cold.shoreSampleCount(), 1);
  cold.warmShore();
  cold.distanceToShore(0, 0);
  assert.equal(cold.shoreSampleCount(), 1);
  assert.deepEqual(shore, shoreSegments(), 'the sample is deterministic');
});

test('shoreSegments: whole finite segments, 2,096 of them', () => {
  const shore = shoreSegments();
  assert.ok(shore instanceof Float64Array);
  assert.equal(shore.length % 4, 0, 'flat [ax, az, bx, bz, ...]');
  assert.ok(shore.every(Number.isFinite));
  assert.equal(shore.length / 4, 2096, 'the real count (the design estimated about 1,700)');
});

test('shoreSegments: the nearest of these segments is the distance distanceToShore gives', () => {
  const shore = shoreSegments();
  const random = rng(243);
  for (let i = 0; i < 50; i++) {
    const x = (random() * 2 - 1) * WORLD.halfSize;
    const z = (random() * 2 - 1) * WORLD.halfSize;
    let best = Infinity;
    for (let k = 0; k < shore.length; k += 4) {
      const [ax, az, bx, bz] = /** @type {[number, number, number, number]} */ ([...shore.subarray(k, k + 4)]);
      const len = Math.hypot(bx - ax, bz - az);
      // Along and across the segment, in metres from its first end.
      const along = len > 0 ? ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len : 0;
      const end = Math.min(len, Math.max(0, along));
      const ux = len > 0 ? (bx - ax) / len : 0;
      const uz = len > 0 ? (bz - az) / len : 0;
      best = Math.min(best, Math.hypot(x - ax - ux * end, z - az - uz * end));
    }
    assert.ok(Math.abs(best - distanceToShore(x, z)) < 1e-6, `(${x}, ${z}): ${best} vs ${distanceToShore(x, z)}`);
  }
});
