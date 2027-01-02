// The imagery budget (#55, owner decision 2027-01-02): the landmark photo patches have their own
// tested budget, separate from the 400 KB first-load payload (test/payload-budget.test.js, which
// leaves assets/patches out for that reason): exactly 8 patches, each a 256 x 256 WebP of at most
// 20 KB, at most 160 KB in total. KB is 1,024 bytes, as in the payload test. Sizes are the files'
// raw bytes: WebP is already compressed, and the patches load after the start screen, one by one.
// Oracles: the owner's numbers as literals; the sizes read by test/support/webp.js from the
// WebP container spec, not by the bake tool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from './support/scan.js';
import { webpSize } from './support/webp.js';

const DIR = join(ROOT, 'assets/patches');
const EACH = 20 * 1024;
const TOTAL = 160 * 1024;
const IDS = ['taipei101', 'eiffel', 'pyramids', 'liberty', 'fuji', 'greatwall', 'sydney', 'bigben'];

test('imagery budget: assets/patches holds exactly one <landmark>.webp per landmark, and nothing else', () => {
  assert.deepEqual(readdirSync(DIR).sort(), IDS.map((id) => `${id}.webp`).sort());
});

test('imagery budget: each patch is a 256 x 256 WebP of at most 20 KB', () => {
  for (const id of IDS) {
    const bytes = readFileSync(join(DIR, `${id}.webp`));
    const size = webpSize(bytes);
    assert.ok(size, `${id}.webp is a WebP file`);
    assert.equal(size.width, 256, `${id}.webp width`);
    assert.equal(size.height, 256, `${id}.webp height`);
    assert.ok(bytes.length <= EACH, `${id}.webp is ${bytes.length} bytes, at most ${EACH}`);
  }
});

test('imagery budget: the 8 patches add up to at most 160 KB', () => {
  const total = IDS.reduce((sum, id) => sum + readFileSync(join(DIR, `${id}.webp`)).length, 0);
  assert.ok(total <= TOTAL, `${(total / 1024).toFixed(1)} KB, budget 160 KB`);
});

test('the WebP reader: reads a lossless, a lossy and an extended header, and refuses other bytes', () => {
  // Hand-made headers from the spec: 256 x 256 in each chunk kind; the payload after the header is padding.
  const riff = (/** @type {number[]} */ body) => {
    const size = 4 + body.length;
    return Uint8Array.from([0x52, 0x49, 0x46, 0x46, size & 255, (size >> 8) & 255, 0, 0, 0x57, 0x45, 0x42, 0x50, ...body]);
  };
  const tag = (/** @type {string} */ s) => [...s].map((c) => c.charCodeAt(0));
  const pad = Array(12).fill(0);
  // VP8L: signature 0x2f, then (width-1) in 14 bits and (height-1) in the next 14: 255 | 255 << 14.
  const lossless = riff([...tag('VP8L'), 0, 0, 0, 0, 0x2f, 0xff, 0xc0, 0x3f, 0x00, ...pad]);
  assert.deepEqual(webpSize(lossless), { width: 256, height: 256, chunk: 'VP8L' });
  const lossy = riff([...tag('VP8 '), 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x01, 0x00, 0x01, ...pad]);
  assert.deepEqual(webpSize(lossy), { width: 256, height: 256, chunk: 'VP8 ' });
  const extended = riff([...tag('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, 0xff, 0, 0, 0xff, 0, 0, ...pad]);
  assert.deepEqual(webpSize(extended), { width: 256, height: 256, chunk: 'VP8X' });
  assert.equal(webpSize(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...Array(40).fill(0)])), null, 'a PNG');
  assert.equal(webpSize(lossless.subarray(0, lossless.length - 1)), null, 'a truncated file');
});
