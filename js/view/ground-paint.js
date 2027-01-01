// ground-paint.js — paints the map-wide ground picture from the height grid and the ground
// layout (map look design, component 4). Pure: no DOM, no three (tsconfig.core.json includes it).
// Axes: x east, z north (metres). Texel (k, r) has row 0 at the SOUTH edge, the order a
// DataTexture uploads with flipY = false.
//
// STUB until #235 (map look G3): paintGround paints each texel in today's height colours
// (sea, sand, one field green, then BANDS) and ignores the layout; alpha is 0 everywhere.
// The signatures, texelCentre, BANDS and downsample2x are final.

import { sampleGrid } from '../world/height-grid.js';
import { HALF_SIZE } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../../types/contracts.js').GroundLayout} GroundLayout */
/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */

/** Height bands above the fields, lowest first: [top of band in metres, colour]. */
export const BANDS = /** @type {const} */ ([[60, null], [180, 0x5fa052], [280, 0x8c8a5a], [340, 0x9b8b78], [Infinity, 0xf4f4f4]]);

/** The stub's colours: today's terrain mesh colours for sea, sand and its first field green. */
export const PALETTE = /** @type {const} */ ({ sea: 0x3f8fd2, sand: 0xe8d79a, field: 0x7cc46a });

/** Rows painted between two yields of paintChunks. */
const BAND_ROWS = 64;

/**
 * The world point at the centre of texel (k, r) of a size² map covering the whole world:
 * x = -H + (k + ½)·m, z = -H + (r + ½)·m with m = 2H / size. Row 0 is the south edge.
 * @param {number} k column, east from x = -H
 * @param {number} r row, north from z = -H
 * @param {number} size texels per side
 * @returns {[number, number]} [x, z] in metres
 */
export function texelCentre(k, r, size) {
  const m = (2 * HALF_SIZE) / size;
  return [-HALF_SIZE + (k + 0.5) * m, -HALF_SIZE + (r + 0.5) * m];
}

/**
 * The stub's colour for a ground height, as the terrain mesh colours a cell today.
 * @param {number} h metres
 * @returns {number} 0xRRGGBB
 */
function heightColor(h) {
  if (h < -1) return PALETTE.sea;
  if (h < 0) return PALETTE.sand;
  for (const [top, color] of BANDS) if (h < top) return color ?? PALETTE.field;
  return PALETTE.field;
}

/**
 * Paints the size² ground map in slices: yields after each band of up to 64 rows and returns the
 * finished image, byte for byte what paintGround returns.
 * @param {HeightGrid} grid
 * @param {GroundLayout} layout
 * @param {number} size texels per side
 * @returns {Generator<undefined, GroundImage, void>}
 */
export function* paintChunks(grid, layout, size) {
  void layout; // the stub paints heights only
  const data = new Uint8Array(size * size * 4);
  for (let r = 0; r < size; r++) {
    for (let k = 0; k < size; k++) {
      const [x, z] = texelCentre(k, r, size);
      const c = heightColor(sampleGrid(grid, x, z));
      const o = 4 * (k + size * r);
      data[o] = c >> 16;
      data[o + 1] = (c >> 8) & 0xff;
      data[o + 2] = c & 0xff;
      data[o + 3] = 0;
    }
    if ((r + 1) % BAND_ROWS === 0 || r === size - 1) yield undefined;
  }
  return { size, metresPerTexel: (2 * HALF_SIZE) / size, data };
}

/**
 * The size² ground map in one go.
 * @param {HeightGrid} grid
 * @param {GroundLayout} layout
 * @param {number} size texels per side
 * @returns {GroundImage}
 */
export function paintGround(grid, layout, size) {
  const gen = paintChunks(grid, layout, size);
  for (;;) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}

/**
 * The image at half the size: each texel the 2 × 2 box average of the four it covers, per
 * channel, rounded half up (what the GPU builds as mip level 1).
 * @param {GroundImage} image an even size
 * @returns {GroundImage}
 */
export function downsample2x(image) {
  const { size, data } = image;
  const half = size / 2;
  const out = new Uint8Array(half * half * 4);
  const at = (/** @type {number} */ i) => /** @type {number} */ (data[i]);
  for (let r = 0; r < half; r++) {
    for (let k = 0; k < half; k++) {
      const a = 4 * (2 * k + size * 2 * r);
      const b = a + 4 * size;
      for (let c = 0; c < 4; c++) {
        out[4 * (k + half * r) + c] = (at(a + c) + at(a + 4 + c) + at(b + c) + at(b + 4 + c) + 2) >> 2;
      }
    }
  }
  return { size: half, metresPerTexel: image.metresPerTexel * 2, data: out };
}
