// Ground budgets (map look design, Test strategy §4): the ground texture's size per tier, as
// literals. The texture bytes on the GPU include the mip chain (× 4/3).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { TIERS } from '../js/view/quality.js';
import { paintDetail } from '../js/view/ground-detail.js';

/**
 * RGBA8 bytes of a size² texture with its full mip chain, whole bytes.
 * @param {number} size
 * @returns {number}
 */
const gpuBytes = (size) => Math.floor((size * size * 4 * 4) / 3);

test('tiers: groundMap 2048 high / 1024 low, detail on only in high, anisotropy 8 / 4', () => {
  assert.equal(TIERS.high.groundMap, 2048);
  assert.equal(TIERS.low.groundMap, 1024);
  assert.equal(TIERS.high.groundDetail, true);
  assert.equal(TIERS.low.groundDetail, false);
  assert.equal(TIERS.high.anisotropy, 8);
  assert.equal(TIERS.low.anisotropy, 4);
});

test('GPU bytes per tier: the ground map with mips is at most 22,369,621 (high) and 5,592,405 (low)', () => {
  assert.ok(gpuBytes(TIERS.high.groundMap) <= 22369621, `high: ${gpuBytes(TIERS.high.groundMap)}`);
  assert.ok(gpuBytes(TIERS.low.groundMap) <= 5592405, `low: ${gpuBytes(TIERS.low.groundMap)}`);
});

test('GPU bytes: the 256² detail texture with mips is at most 349,525', () => {
  const bytes = Math.floor((paintDetail(256).length * 4) / 3);
  assert.ok(bytes <= 349525, `detail: ${bytes}`);
});

// ---- paint work and time (Test strategy §4) ----------------------------------------------------

const { paintGround } = await import('../js/view/ground-paint.js');
const { heightGrid } = await import('../js/world/height-grid.js');
const { groundLayout } = await import('../js/world/ground-layout.js');
const { WORLD } = await import('../js/world/terrain.js');

test('paint work: the grid and a 2048 paint make exactly 263,169 heightAt calls and at most 3 value-noise evaluations per texel', () => {
  let calls = 0;
  /** @type {import('../types/contracts.js').WorldQuery} */
  const counting = { ...WORLD, heightAt: (x, z) => { calls++; return WORLD.heightAt(x, z); } };
  const grid = heightGrid(counting);
  /** @type {{ noise: number, stamped: number }} */
  const work = { noise: 0, stamped: 0 };
  paintGround(grid, groundLayout(counting), 2048, { work });
  assert.equal(calls, 513 * 513, 'the painter reads the grid only, never heightAt');
  assert.equal(calls, 263169);
  assert.ok(work.noise > 0, 'the counter counts');
  assert.ok(work.noise <= 3 * 2048 * 2048, `${work.noise} value-noise evaluations`);
});

test('paint time guard: after a warm-up, the median of three 2048 paints is at most 2,000 ms in Node', () => {
  const grid = heightGrid(WORLD);
  const layout = groundLayout(WORLD);
  paintGround(grid, layout, 2048);
  /** @type {number[]} */
  const times = [];
  for (let i = 0; i < 3; i++) {
    const t0 = process.hrtime.bigint();
    paintGround(grid, layout, 2048);
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  times.sort((a, b) => a - b);
  assert.ok(/** @type {number} */ (times[1]) <= 2000, `median ${times[1]} ms of ${times.join(', ')}`);
});
