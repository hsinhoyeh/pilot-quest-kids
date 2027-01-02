// ground-detail.js — the small tiling detail texture the high tier blends into the ground up close
// (map look design, decision 2 and component 4). Pure: no DOM, no three (tsconfig.core.json
// includes it).
//
// R is the field pattern (furrows across the tile plus grass speckle), G the canopy pattern (tree
// clumps); B repeats R and A is flat, so each channel keeps a mean of 0.5 and the far-field colour
// is unchanged when the shader multiplies by 1 + 0.35 (d - 0.5) fade. Every pattern is periodic in the
// tile, so the edges match.

/** Standard deviation of each pattern channel, as a share of the full range. */
const CONTRAST = 0.17;

/**
 * A hash of a lattice point to [0, 1).
 * @param {number} i
 * @param {number} j
 * @param {number} seed
 * @returns {number}
 */
function hash(i, j, seed) {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Periodic value noise: `cells` lattice cells per side, smoothly blended, wrapping at the edge.
 * @param {number} u 0..1 across the tile
 * @param {number} v 0..1 down the tile
 * @param {number} cells
 * @param {number} seed
 * @returns {number} 0..1
 */
function noise(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (/** @type {number} */ a, /** @type {number} */ b) => hash(a % cells, b % cells, seed);
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
  const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Maps a raw field to bytes with mean 0.5 and the given spread.
 * @param {Float64Array} raw
 * @param {Uint8Array} out
 * @param {number} channel
 */
function store(raw, out, channel) {
  let mean = 0;
  for (const v of raw) mean += v;
  mean /= raw.length;
  let varSum = 0;
  for (const v of raw) varSum += (v - mean) ** 2;
  const k = CONTRAST / Math.sqrt(varSum / raw.length);
  for (let n = 0; n < raw.length; n++) {
    const v = 0.5 + ((/** @type {number} */ (raw[n])) - mean) * k;
    out[n * 4 + channel] = Math.round(Math.min(1, Math.max(0, v)) * 255);
  }
}

/**
 * The size² RGBA8 detail texture, row after row, each channel averaging 0.5 within 0.01:
 * R the field pattern, G the canopy pattern, B a copy of R, A flat.
 * @param {number} size texels per side
 * @returns {Uint8Array<ArrayBuffer>} size² × 4 bytes
 */
export function paintDetail(size) {
  const out = new Uint8Array(size * size * 4);
  const field = new Float64Array(size * size);
  const canopy = new Float64Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = y * size + x;
      // Furrows: 16 stripes across the tile, bent by slow noise so they are not ruled lines.
      const furrow = Math.sin(2 * Math.PI * (16 * u + 0.6 * noise(u, v, 4, 1)));
      field[n] = 0.5 * furrow + 0.35 * noise(u, v, 32, 2) + 0.25 * hash(x, y, 3);
      // Canopy: clumps of about 6 m (8 per tile) with finer leaf-sized breakup.
      canopy[n] = 0.6 * noise(u, v, 8, 4) + 0.3 * noise(u, v, 24, 5) + 0.1 * noise(u, v, 64, 6);
    }
  }
  store(field, out, 0);
  store(canopy, out, 1);
  store(field, out, 2);
  for (let n = 3; n < out.length; n += 4) out[n] = 128;
  return out;
}
