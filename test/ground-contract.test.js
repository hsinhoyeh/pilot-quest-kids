// The map look's contract slice (map look design, slice G0): the keep-out zones and patch slots
// the layout returns, and the painter seams every later slice builds against. These assert only
// what the design fixes for good (shapes, sizes, the texel formula, the 2 × 2 average, the
// chunked paint equal to the one-shot paint), never a stub's placeholder content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { KEEP_OUTS, PATCH_SLOTS, groundLayout } = await import('../js/world/ground-layout.js');
const { heightGrid } = await import('../js/world/height-grid.js');
const { downsample2x, paintChunks, paintGround, texelCentre } = await import('../js/view/ground-paint.js');
const { paintDetail } = await import('../js/view/ground-detail.js');
const { buildHarbor } = await import('../js/view/harbor.js');
const { LANDMARKS } = await import('../js/world/landmarks.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR, WORLD } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').KeepOut} KeepOut */

/**
 * @param {import('../types/contracts.js').KeepOutKind} kind
 * @returns {KeepOut[]}
 */
const keepOuts = (kind) => KEEP_OUTS.filter((k) => k.kind === kind);

test('keep-outs: the runway rectangle + 60 m', () => {
  // RUNWAY is 45 m wide and 1,200 m long, centred on the origin along z.
  assert.deepEqual(keepOuts('runway'), [{ kind: 'runway', shape: 'rect', x0: -82.5, z0: -660, x1: 82.5, z1: 660 }]);
});

test('keep-outs: the home field, a 400 m circle round the runway centre', () => {
  assert.deepEqual(keepOuts('home'), [{ kind: 'home', shape: 'circle', x: 0, z: 0, r: 400 }]);
});

test('keep-outs: a 320 m circle round each of the eight landmarks', () => {
  assert.deepEqual(keepOuts('pad'), LANDMARKS.map((l) => ({ kind: 'pad', shape: 'circle', x: l.pos.x, z: l.pos.z, r: 320 })));
});

test('keep-outs: a 170 m circle round each ship pad', () => {
  assert.deepEqual(keepOuts('ship-pad'), SHIP_PADS.map((p) => ({ kind: 'ship-pad', shape: 'circle', x: p.pos.x, z: p.pos.z, r: 170 })));
});

test("keep-outs: the harbor quay's drawn box (js/view/harbor.js) + 40 m", () => {
  const quay = buildHarbor(HARBOR, SHIP_PADS).getObjectByName('quay');
  assert.ok(quay, 'the harbor has a quay');
  const box = new THREE.Box3().setFromObject(quay);
  // three.js z is sim -z.
  const want = { x0: box.min.x - 40, z0: -box.max.z - 40, x1: box.max.x + 40, z1: -box.min.z + 40 };
  const got = keepOuts('harbor');
  assert.equal(got.length, 1);
  const k = /** @type {KeepOut} */ (got[0]);
  assert.equal(k.shape, 'rect');
  if (k.shape !== 'rect') return;
  for (const key of /** @type {const} */ (['x0', 'z0', 'x1', 'z1'])) {
    assert.ok(Math.abs(k[key] - want[key]) < 1e-6, `${key}: ${k[key]} vs ${want[key]}`);
  }
});

test('keep-outs: exactly the runway, home, 8 pads, the harbor and 4 ship pads', () => {
  assert.equal(KEEP_OUTS.length, 1 + 1 + 8 + 1 + 4);
});

test('patch slots: one 2 km square (half-size 1,000 m) centred on each landmark', () => {
  assert.deepEqual(PATCH_SLOTS, LANDMARKS.map((l) => ({ landmarkId: l.id, x: l.pos.x, z: l.pos.z, halfSize: 1000 })));
});

test('groundLayout returns the keep-outs and patch slots, a river with widths, and is deterministic', () => {
  const a = groundLayout(WORLD);
  assert.deepEqual(a.keepOuts, KEEP_OUTS);
  assert.deepEqual(a.patchSlots, PATCH_SLOTS);
  assert.ok(Array.isArray(a.roads) && Array.isArray(a.towns));
  assert.ok(a.river.points.length >= 2, 'the river has a start and an end');
  assert.ok(a.river.widthStart > 0 && a.river.widthEnd > 0);
  assert.deepEqual(groundLayout(WORLD), a);
});

test('texelCentre: texel (k, r) is at x = -12000 + (k + ½)·m, z = -12000 + (r + ½)·m, row 0 south', () => {
  const m = 24000 / 2048; // 11.71875
  assert.deepEqual(texelCentre(0, 0, 2048), [-12000 + m / 2, -12000 + m / 2]);
  assert.deepEqual(texelCentre(2047, 2047, 2048), [12000 - m / 2, 12000 - m / 2]);
  assert.deepEqual(texelCentre(1024, 1024, 2048), [m / 2, m / 2]);
  assert.deepEqual(texelCentre(3, 0, 2048), [-12000 + 3.5 * m, -12000 + m / 2]);
  assert.deepEqual(texelCentre(0, 0, 1024), [-12000 + m, -12000 + m], 'the 1024 texel is twice as big');
});

test('downsample2x is a 2 × 2 box average (rounded half up) of a hand-made 4 × 4 image', () => {
  // Texel (k, r) has RGBA (v, v + 1, 255 - v, 4k + r) with v = 10·(k + 4r); row 0 first.
  const data = new Uint8Array(4 * 4 * 4);
  for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) {
      const v = 10 * (k + 4 * r);
      data.set([v, v + 1, 255 - v, 4 * k + r], 4 * (k + 4 * r));
    }
  }
  const half = downsample2x({ size: 4, metresPerTexel: 6000, data });
  assert.equal(half.size, 2);
  assert.equal(half.metresPerTexel, 12000);
  // Block (0, 0) holds v = 0, 10, 40, 50 → R 25, G 26, B 230; A = (0 + 4 + 1 + 5) / 4 = 2.5 → 3.
  // Block (1, 0): v = 20, 30, 60, 70 → R 45, G 46, B 210; A = (8 + 12 + 9 + 13) / 4 = 10.5 → 11.
  // Block (0, 1): v = 80, 90, 120, 130 → R 105, G 106, B 150; A = (2 + 6 + 3 + 7) / 4 = 4.5 → 5.
  // Block (1, 1): v = 100, 110, 140, 150 → R 125, G 126, B 130; A = (10 + 14 + 11 + 15) / 4 = 12.5 → 13.
  assert.deepEqual([...half.data], [25, 26, 230, 3, 45, 46, 210, 11, 105, 106, 150, 5, 125, 126, 130, 13]);
});

const grid = heightGrid(WORLD);
const layout = groundLayout(WORLD);

test('paintGround returns an RGBA8 GroundImage covering the 24 km square', () => {
  const img = paintGround(grid, layout, 256);
  assert.equal(img.size, 256);
  assert.equal(img.metresPerTexel, 24000 / 256);
  assert.ok(img.data instanceof Uint8Array);
  assert.equal(img.data.length, 256 * 256 * 4);
});

test('paintGround is deterministic and paintChunks drained gives the same bytes', () => {
  const once = paintGround(grid, layout, 256);
  assert.deepEqual(paintGround(grid, layout, 256).data, once.data);
  const gen = paintChunks(grid, layout, 256);
  let step = gen.next();
  while (!step.done) step = gen.next();
  assert.equal(step.value.size, 256);
  assert.equal(step.value.metresPerTexel, once.metresPerTexel);
  assert.deepEqual(step.value.data, once.data);
});

test("paintChunks yields at least once per 64 rows: no slice reads more than 64 rows' share of the grid", () => {
  // Counts reads of the height grid between yields. Every row of the map reads the grid alike, so
  // a slice of at most 64 of the 256 rows reads at most 64 / 256 of the whole paint's reads.
  let reads = 0;
  const heights = new Proxy(grid.heights, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key);
    },
  });
  const counted = { n: grid.n, step: grid.step, heights };
  /** @type {number[]} */
  const slices = [];
  const gen = paintChunks(counted, layout, 256);
  let last = 0;
  let step = gen.next();
  while (!step.done) {
    slices.push(reads - last);
    last = reads;
    step = gen.next();
  }
  slices.push(reads - last);
  assert.ok(reads > 0, 'the paint reads the grid');
  assert.ok(slices.length - 1 >= 256 / 64, `${slices.length - 1} yields`);
  const most = Math.max(...slices);
  assert.ok(most <= (reads * 64) / 256, `a slice read ${most} of ${reads} grid values`);
});

test('paintDetail returns size² RGBA texels with a mean of 0.5 ± 0.01 per channel', () => {
  const d = paintDetail(256);
  assert.ok(d instanceof Uint8Array);
  assert.equal(d.length, 256 * 256 * 4);
  for (let c = 0; c < 4; c++) {
    let sum = 0;
    for (let i = c; i < d.length; i += 4) sum += /** @type {number} */ (d[i]);
    const mean = sum / (256 * 256) / 255;
    assert.ok(Math.abs(mean - 0.5) <= 0.01, `channel ${c}: mean ${mean}`);
  }
});
