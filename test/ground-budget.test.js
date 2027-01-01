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
