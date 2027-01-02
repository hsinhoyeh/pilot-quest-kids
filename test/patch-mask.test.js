// The photo-water mask of the landmark photo patches (#351; owner decision 2027-01-02 on #55: the
// game shows only the photo's land over game land, the painted ground shows through where the
// photo has water). Here, without a browser: the classifier on hand-made images, the WebP alpha
// splice (the colour bytes copied as they are), the committed patches' files and the manifest's
// record of each mask. The decoded alpha of each committed patch, and the drawn result, are the
// e2e's (e2e/patches.spec.js).
// Oracles: hand-built pixel images with the expected mask written out; the WebP chunks read by
// test/support/webp.js (written from the container spec, not by the tool); the owner's decision
// (the Statue of Liberty patch is about 90% harbour water; Sydney, the Thames and the Seine have
// water too) as literals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MASK_SPECS, waterMask, waterShare, withAlpha, withoutAlpha } from '../tools/water-mask.mjs';
import { PATCH_SOURCES } from '../js/world/patch-sources.js';
import { ROOT } from './support/scan.js';
import { webpChunkList, webpSize } from './support/webp.js';

/** @typedef {import('../tools/water-mask.mjs').MaskSpec} MaskSpec */

const N = 64;
/** @type {MaskSpec} */
const SPEC = { method: 'colour-smooth-v1', params: { lumMin: 0, lumMax: 60, blueRed: 1.1, smoothMax: 4, minArea: 100, grow: 2, holeMax: 50 } };

/**
 * A 64² RGBA image from a colour per pixel.
 * @param {(x: number, y: number) => [number, number, number]} colour
 * @returns {Uint8Array}
 */
function image(colour) {
  const out = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out.set([...colour(x, y), 255], (y * N + x) * 4);
  return out;
}

const WATER = /** @type {[number, number, number]} */ ([20, 40, 60]); // dark, blue: mean 40, (B + 1) / (R + 1) = 2.9
/** Bright, rough land: a checkerboard of two light colours. */
const land = (/** @type {number} */ x, /** @type {number} */ y) => /** @type {[number, number, number]} */ ((x + y) % 2 ? [200, 180, 150] : [120, 110, 90]);

test('water mask: 0 over a smooth dark blue body, 255 over bright land, the shore softened over the 3 x 3 box', () => {
  // West half water (x 0..31), east half land; a 3 x 3 boat in the water; an 8 x 8 water-coloured pond in the land.
  const img = image((x, y) => {
    if (x >= 10 && x <= 12 && y >= 30 && y <= 32) return [220, 220, 220];
    if (x >= 40 && x <= 47 && y >= 40 && y <= 47) return WATER;
    return x < 32 ? WATER : land(x, y);
  });
  const a = waterMask(img, N, SPEC);
  assert.equal(a.length, N * N);
  const at = (/** @type {number} */ x, /** @type {number} */ y) => a[y * N + x];
  for (const [x, y] of /** @type {[number, number][]} */ ([[5, 5], [0, 0], [16, 60], [29, 20]])) assert.equal(at(x, y), 0, `water at (${x}, ${y})`);
  for (const [x, y] of /** @type {[number, number][]} */ ([[50, 5], [63, 63], [34, 20]])) assert.equal(at(x, y), 255, `land at (${x}, ${y})`);
  // The shore: seeds reach x = 29 (the last whose 5 x 5 window is all water); growing 2 steps by colour takes x = 30 and 31.
  assert.equal(at(31, 20), Math.round((255 * 3) / 9), 'the last water column: 3 of its 9 box pixels are land');
  assert.equal(at(32, 20), Math.round((255 * 6) / 9), 'the first land column: 3 of its 9 box pixels are water');
  assert.equal(at(11, 31), 0, 'a boat (9 pixels, under holeMax) enclosed by water turns to water');
  assert.equal(at(44, 44), 255, 'an 8 x 8 pond in the land (16 seeds, under minArea) stays land');
});

test('water mask: rough dark ground (a city\'s shadows) stays land; \'none\' is all land', () => {
  const rough = image((x, y) => ((x + y) % 2 ? [10, 30, 50] : [30, 50, 70])); // passes the colour test, standard deviation 10
  assert.ok(waterMask(rough, N, SPEC).every((v) => v === 255));
  assert.ok(waterMask(image(() => WATER), N, { method: 'none' }).every((v) => v === 255));
  assert.ok(waterMask(image(() => WATER), N, SPEC).every((v) => v === 0), 'the same colour, smooth: all water');
  assert.throws(() => waterMask(new Uint8Array(10), N, SPEC), /16384/); // 64² x 4 bytes
});

test('water share: the mean of 1 - alpha / 255, in percent to one decimal', () => {
  assert.equal(waterShare(Uint8Array.from([0, 255, 255, 255])), 25);
  assert.equal(waterShare(new Uint8Array(9).fill(255)), 0);
  assert.equal(waterShare(Uint8Array.from([0, 0, 85])), 88.9);
});

// ---- the WebP alpha splice -------------------------------------------------------------------

const TAIPEI = readFileSync(join(ROOT, 'assets/patches/taipei101.webp'));

test('alpha splice: the ALPH chunk goes in just before the VP8 chunk, the VP8X alpha flag is set, every other chunk is copied byte for byte', () => {
  const before = webpChunkList(TAIPEI);
  assert.ok(before);
  const alph = Uint8Array.from([1, 2, 3]); // any payload: the splice does not read it
  const after = webpChunkList(withAlpha(TAIPEI, alph));
  assert.ok(after);
  const names = before.map((c) => c.fourcc);
  const vp8 = names.indexOf('VP8 ');
  assert.deepEqual(after.map((c) => c.fourcc), [...names.slice(0, vp8), 'ALPH', ...names.slice(vp8)]);
  assert.deepEqual([...(after.find((c) => c.fourcc === 'ALPH')?.data ?? [])], [1, 2, 3]);
  for (const c of before) {
    /** @type {Uint8Array | undefined} */
    const d = after.find((k) => k.fourcc === c.fourcc)?.data;
    assert.ok(d, c.fourcc);
    if (c.fourcc === 'VP8X') {
      assert.equal((d[0] ?? 0) & 0x10, 0x10, 'the alpha flag');
      assert.deepEqual([...d.subarray(1)], [...c.data.subarray(1)], 'the canvas size and reserved bytes');
    } else assert.deepEqual(Buffer.from(d), Buffer.from(c.data), `${c.fourcc} unchanged`);
  }
  assert.deepEqual(withoutAlpha(withAlpha(TAIPEI, alph)), Uint8Array.from(TAIPEI), 'taking the alpha out gives the file back');
});

test('alpha splice: a simple lossy file gets a VP8X header with its frame\'s canvas size', () => {
  const vp8 = webpChunkList(TAIPEI)?.find((c) => c.fourcc === 'VP8 ')?.data;
  assert.ok(vp8);
  // The same VP8 frame, in a simple (RIFF, 'WEBP', 'VP8 ') file.
  const size = vp8.length;
  const simple = new Uint8Array(20 + size + (size & 1));
  simple.set([0x52, 0x49, 0x46, 0x46]);
  new DataView(simple.buffer).setUint32(4, simple.length - 8, true);
  simple.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20], 8);
  new DataView(simple.buffer).setUint32(16, size, true);
  simple.set(vp8, 20);
  assert.deepEqual(webpSize(simple), { width: 256, height: 256, chunk: 'VP8 ' });
  const out = withAlpha(simple, Uint8Array.from([9]));
  assert.deepEqual(webpSize(out), { width: 256, height: 256, chunk: 'VP8X' });
  assert.deepEqual(webpChunkList(out)?.map((c) => c.fourcc), ['VP8X', 'ALPH', 'VP8 ']);
  assert.equal((webpChunkList(out)?.[0]?.data[0] ?? 0) & 0x10, 0x10);
});

// ---- the committed patches and the manifest --------------------------------------------------

const WITH_WATER = ['liberty', 'sydney', 'bigben', 'eiffel']; // the owner's list: New York harbour, Sydney harbour, the Thames, the Seine

test('manifest: every record says how its mask was made (method, settings) and how much of the photo it marks as water', () => {
  for (const r of PATCH_SOURCES) {
    const m = r.mask;
    assert.ok(m, `${r.landmarkId}: a mask record`);
    assert.ok(m.method === 'colour-smooth-v1' || m.method === 'none', `${r.landmarkId}: method ${m.method}`);
    assert.ok(m.waterShare >= 0 && m.waterShare <= 100, `${r.landmarkId}: water share ${m.waterShare}%`);
    if (m.method === 'none') {
      assert.equal(m.waterShare, 0, `${r.landmarkId}: no water`);
    } else {
      const p = m.params;
      for (const [k, v] of Object.entries(p)) assert.ok(Number.isFinite(v) && v >= 0, `${r.landmarkId}: ${k} = ${v}`);
      assert.ok(p.lumMin <= p.lumMax && p.lumMax <= 255, `${r.landmarkId}: brightness range`);
      assert.ok(Number.isInteger(p.minArea) && Number.isInteger(p.grow) && Number.isInteger(p.holeMax), `${r.landmarkId}: whole-pixel counts`);
      assert.deepEqual(m.params, /** @type {{ params: unknown }} */ (MASK_SPECS[r.landmarkId]).params, `${r.landmarkId}: the settings the tool used`);
    }
    assert.equal(m.method, MASK_SPECS[r.landmarkId].method, `${r.landmarkId}: the tool's method`);
  }
  for (const id of WITH_WATER) {
    const m = PATCH_SOURCES.find((r) => r.landmarkId === id)?.mask;
    assert.equal(m?.method, 'colour-smooth-v1', `${id} has water in its photo`);
    assert.ok((m?.waterShare ?? 0) > 2, `${id}: ${m?.waterShare}% water`);
  }
  const liberty = PATCH_SOURCES.find((r) => r.landmarkId === 'liberty')?.mask?.waterShare ?? 0;
  assert.ok(liberty > 80 && liberty < 95, `the Statue of Liberty patch is about 90% harbour water: ${liberty}%`);
});

test('the committed patches: a patch with water carries its mask as WebP alpha (an ALPH chunk, the VP8X alpha flag); one without water has none (opaque: all land)', () => {
  for (const r of PATCH_SOURCES) {
    const chunks = webpChunkList(readFileSync(join(ROOT, r.src)));
    assert.ok(chunks, `${r.src} is a whole WebP file`);
    const flag = ((chunks.find((c) => c.fourcc === 'VP8X')?.data[0] ?? 0) & 0x10) !== 0;
    const alph = chunks.findIndex((c) => c.fourcc === 'ALPH');
    if (r.mask?.method === 'colour-smooth-v1') {
      assert.ok(flag, `${r.landmarkId}: alpha flag`);
      assert.ok(alph >= 0 && chunks[alph + 1]?.fourcc === 'VP8 ', `${r.landmarkId}: ALPH just before VP8`);
    } else {
      assert.equal(flag, false, `${r.landmarkId}: no alpha flag`);
      assert.equal(alph, -1, `${r.landmarkId}: no ALPH chunk`);
    }
  }
});
