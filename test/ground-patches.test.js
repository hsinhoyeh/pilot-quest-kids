// Photo patches under the landmarks (#55; map look design, "Patch slots", the P1 seam): the pure
// blend weight and texture coordinates the ground shader mirrors, the GroundPatch list the runtime
// loads, and the credits line. Oracles: the design's numbers written here as literals (2 km
// squares, a 150 m edge fade, smoothstep's textbook formula) and hand-built record fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { PATCH_FADE, PATCH_TEXELS, creditLine, groundPatches, patchUv, patchWeight } from '../js/world/ground-patches.js';
import { PATCH_SLOTS } from '../js/world/ground-layout.js';

/** @typedef {import('../types/contracts.js').PatchRecord} PatchRecord */

/** smoothstep as GLSL defines it, written out here (not taken from the module). */
const smooth = (/** @type {number} */ e0, /** @type {number} */ e1, /** @type {number} */ x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const SLOT = { landmarkId: /** @type {const} */ ('eiffel'), x: -4500, z: 3500, halfSize: 1000 };

test('the design numbers: a 150 m edge fade and 256 texels per patch side', () => {
  assert.equal(PATCH_FADE, 150);
  assert.equal(PATCH_TEXELS, 256);
});

test('blend weight: 1 inside the slot, 0 outside it, fading over the last 150 m to the edge', () => {
  for (const [dx, dz] of /** @type {[number, number][]} */ ([[0, 0], [500, -300], [-849, 0], [0, 850], [850, -850]])) {
    assert.equal(patchWeight(SLOT, SLOT.x + dx, SLOT.z + dz), 1, `inside at (${dx}, ${dz})`);
  }
  for (const [dx, dz] of /** @type {[number, number][]} */ ([[1000, 0], [0, -1000], [1200, 40], [-3000, 2500], [1000, 1000]])) {
    assert.equal(patchWeight(SLOT, SLOT.x + dx, SLOT.z + dz), 0, `outside at (${dx}, ${dz})`);
  }
  assert.ok(Math.abs(patchWeight(SLOT, SLOT.x + 925, SLOT.z) - 0.5) < 1e-12, 'half way through the fade');
  for (const d of [860, 880, 900, 950, 980, 995]) {
    assert.ok(Math.abs(patchWeight(SLOT, SLOT.x - d, SLOT.z + 100) - (1 - smooth(850, 1000, d))) < 1e-12, `west, ${d} m`);
    assert.ok(Math.abs(patchWeight(SLOT, SLOT.x + 100, SLOT.z + d) - (1 - smooth(850, 1000, d))) < 1e-12, `north, ${d} m`);
  }
});

test('blend weight: the fade follows the square (the larger of the two offsets), so corners fade too', () => {
  assert.equal(patchWeight(SLOT, SLOT.x + 925, SLOT.z + 925), patchWeight(SLOT, SLOT.x + 925, SLOT.z));
  assert.equal(patchWeight(SLOT, SLOT.x + 700, SLOT.z + 925), patchWeight(SLOT, SLOT.x, SLOT.z - 925));
});

test('blend weight with the water mask (#351): times the photo\'s land share, so 0 over photo water whatever the fade; a land share of 1 changes nothing', () => {
  for (const [dx, dz] of /** @type {[number, number][]} */ ([[0, 0], [500, -300], [925, 0], [990, 990]])) {
    assert.equal(patchWeight(SLOT, SLOT.x + dx, SLOT.z + dz, 0), 0, `photo water at (${dx}, ${dz})`);
    assert.equal(patchWeight(SLOT, SLOT.x + dx, SLOT.z + dz, 1), patchWeight(SLOT, SLOT.x + dx, SLOT.z + dz), `photo land at (${dx}, ${dz})`);
  }
  assert.equal(patchWeight(SLOT, SLOT.x, SLOT.z, 0.25), 0.25, 'inside, a quarter land (the mask\'s soft edge)');
  assert.ok(Math.abs(patchWeight(SLOT, SLOT.x + 925, SLOT.z, 0.5) - 0.25) < 1e-12, 'half way through the fade, half land');
  assert.equal(patchWeight(SLOT, SLOT.x + 1200, SLOT.z, 1), 0, 'outside the slot, land or not');
});

test('texture coordinates: (0, 0) at the south-west corner, (1, 1) at the north-east, north is +v', () => {
  assert.deepEqual(patchUv(SLOT, -5500, 2500), [0, 0]);
  assert.deepEqual(patchUv(SLOT, -3500, 4500), [1, 1]);
  assert.deepEqual(patchUv(SLOT, -4500, 3500), [0.5, 0.5]);
  assert.deepEqual(patchUv(SLOT, -4500, 4000), [0.5, 0.75]);
  assert.deepEqual(patchUv(SLOT, -5000, 3500), [0.25, 0.5]);
});

/**
 * @param {import('../types/contracts.js').LandmarkId} id
 * @param {boolean} placeholder
 * @param {string} [attribution]
 * @returns {PatchRecord}
 */
function record(id, placeholder, attribution = 'Contains modified Copernicus Sentinel data 2024') {
  const world = { x0: 0, z0: 0, x1: 2000, z1: 2000 };
  const mask = /** @type {const} */ ({ method: 'none', waterShare: 0 });
  if (placeholder) return { landmarkId: id, src: `assets/patches/${id}.webp`, placeholder, world, source: null, mask };
  return {
    landmarkId: id, src: `assets/patches/${id}.webp`, placeholder, world, mask,
    source: {
      provider: 'Copernicus Sentinel-2 (ESA)', product: 'sentinel-2-l2a', sceneId: 'S2A_TEST', date: '2024-06-01', cloudCover: 0.1,
      licence: 'copernicus-sentinel', attribution, url: 'https://example.test/scene', termsUrl: 'https://example.test/terms',
      termsCheckedOn: '2027-01-02', bounds: { west: 0, south: 0, east: 0.02, north: 0.02 },
    },
  };
}

test('groundPatches: one GroundPatch per record, placeholders only when asked for (dev), credit from the source', () => {
  const records = [record('eiffel', false), record('fuji', true), record('bigben', false, 'Landsat 9 image courtesy of the U.S. Geological Survey')];
  assert.deepEqual(groundPatches(records, false), [
    { slotId: 'eiffel', src: 'assets/patches/eiffel.webp', credit: 'Contains modified Copernicus Sentinel data 2024' },
    { slotId: 'bigben', src: 'assets/patches/bigben.webp', credit: 'Landsat 9 image courtesy of the U.S. Geological Survey' },
  ]);
  assert.deepEqual(groundPatches(records, true).map((p) => [p.slotId, p.credit]), [
    ['eiffel', 'Contains modified Copernicus Sentinel data 2024'], ['fuji', ''], ['bigben', 'Landsat 9 image courtesy of the U.S. Geological Survey'],
  ]);
});

test('creditLine: each distinct source credit once, in record order; nothing for placeholders', () => {
  assert.equal(creditLine([record('fuji', true), record('eiffel', true)]), '');
  assert.equal(creditLine([]), '');
  assert.equal(creditLine([
    record('eiffel', false), record('fuji', true), record('bigben', false),
    record('liberty', false, 'NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center'),
  ]), 'Contains modified Copernicus Sentinel data 2024; NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center');
});

test('the slots the patches fill are the eight PATCH_SLOTS, 1,000 m half-size', () => {
  assert.equal(PATCH_SLOTS.length, 8);
  for (const s of PATCH_SLOTS) assert.equal(s.halfSize, 1000);
});
