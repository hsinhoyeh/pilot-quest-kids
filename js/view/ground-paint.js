// ground-paint.js — paints the map-wide "soft satellite" ground picture from the height grid and
// the ground layout (map look design, decision 3 and component 4). Pure: no DOM, no three
// (tsconfig.core.json includes it). Axes: x east, z north (metres). Texel (k, r) has row 0 at the
// SOUTH edge, the order a DataTexture uploads with flipY = false.
//
// Layers, in order: field parcels, forest, height bands, coast bands (one pass over the rows,
// yielding every 64 rows), then the river, the roads, the towns and last the protected zones
// (runway, home field, landmark pads, harbor quay), each stamped over its own bounding box.
// Deterministic: integer hashes of fixed seeds, no Math.random, no Date; per texel only
// arithmetic, Math.min / max / floor / round and Math.sqrt (Math.cos and Math.sin run once per
// town, for its angle).
//
// Channels: RGB is the colour (sRGB). A is a surface weight: on land the forest weight (0 fields,
// 1 forest), on sea texels (ground below WATER_LEVEL) the shallowness (1 at the waterline, 0 at
// 10 m below it); roads, the river, towns and the protected zones carry 0.

import { KEEP_OUTS } from '../world/ground-layout.js';
import { HALF_SIZE, HOME_FLAT, RUNWAY, WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../../types/contracts.js').GroundLayout} GroundLayout */
/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */

/**
 * Work counters a test can pass in: `noise` counts value-noise evaluations, `stamped` counts the
 * texels the feature passes visit (river, roads, towns, protected zones).
 * @typedef {{ noise: number, stamped: number }} PaintWork
 */

/** Height bands above the fields, lowest first: [top of band in metres, colour]. */
export const BANDS = /** @type {const} */ ([[60, null], [180, 0x5fa052], [280, 0x8c8a5a], [340, 0x9b8b78], [Infinity, 0xf4f4f4]]);

/**
 * The soft-satellite palette (0xRRGGBB, sRGB): muted, realistic colours, with the runway and the
 * landmark pads set apart from everything round them.
 */
export const PALETTE = /** @type {const} */ ({
  fields: [0x6f9447, 0x86a857, 0x7b9a4e, 0xbcad72, 0xa4a063, 0x927454], // three greens, wheat, dry grass, ploughed brown
  forest: 0x35552b,
  rockOlive: 0x8a7e60,
  rock: 0x958a7c,
  snow: 0xf4f4f4,
  sand: 0xe6d49e,
  shallows: 0x5bc2bd, // at the waterline
  shallowsDeep: 0x3a9fb0, // 3 m below it
  sea: 0x1f5a8e, // deep sea, from 9 m below the waterline
  river: 0x4a86a8,
  road: 0x9c9a94,
  townBase: 0xd6ccba,
  townStreet: 0xa9a59c,
  townRoofs: [0x9a9a98, 0xb3ada3, 0xb2664c, 0xa5775d],
  townPark: 0x6f9a4e,
  homeGrass: 0x88b25c,
  padPlaza: 0xb4d08c,
  asphalt: 0x4a4e57, // the runway mesh's grey
  quay: 0xbdbab2,
});

/** Rows painted between two yields of paintChunks. */
const BAND_ROWS = 64;
/** Field parcels: one jittered seed point per PARCEL metres square. */
const PARCEL = 300;
/**
 * How often each of PALETTE.fields is picked, as running totals: mostly greens, less wheat and
 * dry grass, the odd ploughed field, so the patchwork stays calm.
 */
const FIELD_SHARE = [0.26, 0.5, 0.7, 0.82, 0.92, 1];
/** Forest shapes: value noise on a FOREST_COARSE grid plus a finer FOREST_FINE grid. */
const FOREST_COARSE = 1200;
const FOREST_FINE = 400;
/** Half the width of the soft blend at each band threshold (a 15 m blend in all). */
const BAND_BLEND = 7.5;
/** Town layout: blocks on a TOWN_PITCH grid with streets TOWN_STREET wide, roofs inset. */
const TOWN_PITCH = 84;
const TOWN_STREET = 24;
const TOWN_ROOF = 20;
/** The towns' outer edge fades into the ground over this many metres. */
const TOWN_FADE = 40;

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

// ---- small helpers ----------------------------------------------------------------------------

/**
 * An integer hash of two lattice coordinates and a seed, as a number in [0, 1).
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
 * @param {number} v
 * @returns {number} v clamped to [0, 1]
 */
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * 0xRRGGBB as three channels.
 * @param {number} c
 * @returns {[number, number, number]}
 */
const rgb = (c) => [c >> 16, (c >> 8) & 0xff, c & 0xff];

/**
 * A value-noise lattice of hashed values in [0, 1), `cells` per side plus a border.
 * @param {number} cells
 * @param {number} seed
 * @returns {Float64Array}
 */
function lattice(cells, seed) {
  const n = cells + 2;
  const out = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[i + n * j] = hash(i, j, seed);
  return out;
}

// ---- the base layers: parcels, forest, bands, coast -------------------------------------------

/**
 * Precomputed field parcels: a jittered seed point per PARCEL cell, with its colour.
 * @returns {{ n: number, lo: number, sx: Float64Array, sz: Float64Array, col: Float64Array }}
 */
function parcels() {
  const lo = Math.floor(-HALF_SIZE / PARCEL) - 1;
  const n = Math.floor(HALF_SIZE / PARCEL) + 2 - lo;
  const sx = new Float64Array(n * n);
  const sz = new Float64Array(n * n);
  const col = new Float64Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const c = i + n * j;
      sx[c] = (lo + i + 0.15 + 0.7 * hash(i, j, 11)) * PARCEL;
      sz[c] = (lo + j + 0.15 + 0.7 * hash(i, j, 12)) * PARCEL;
      const pick = hash(i, j, 13);
      let f = 0;
      while (f < FIELD_SHARE.length - 1 && pick >= /** @type {number} */ (FIELD_SHARE[f])) f++;
      const crop = PALETTE.fields[f] ?? PALETTE.fields[0];
      const shade = 0.97 + 0.06 * hash(i, j, 14); // a little variety between parcels of one crop
      const [r, g, b] = rgb(crop);
      col[3 * c] = r * shade;
      col[3 * c + 1] = g * shade;
      col[3 * c + 2] = b * shade;
    }
  }
  return { n, lo, sx, sz, col };
}

/**
 * Adds weight × value noise on a lattice of `cell` metres along the row z = `z` into out[k] for
 * every texel centre x of a size-wide row. Value noise: hashed lattice values, smoothly blended.
 * @param {Float64Array} out
 * @param {Float64Array} lat from lattice(cells, seed)
 * @param {number} cells
 * @param {number} cell metres
 * @param {number} weight
 * @param {number} z
 * @param {number} size
 * @returns {number} the value-noise evaluations made (one per texel written)
 */
function addNoiseRow(out, lat, cells, cell, weight, z, size) {
  const m = (2 * HALF_SIZE) / size;
  const n = cells + 2;
  const fz = (z + HALF_SIZE) / cell;
  const j = Math.min(cells, Math.max(0, Math.floor(fz)));
  const tz = Math.min(1, Math.max(0, fz - j));
  const v = tz * tz * (3 - 2 * tz);
  // The lattice blended between rows j and j + 1 once for the whole row.
  const row = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = /** @type {number} */ (lat[i + n * j]);
    row[i] = a + (/** @type {number} */ (lat[i + n * (j + 1)]) - a) * v;
  }
  let evaluations = 0;
  for (let k = 0; k < size; k++) {
    evaluations++;
    const fx = (k + 0.5) * m / cell;
    const i = Math.min(cells, Math.floor(fx));
    const tx = Math.min(1, fx - i);
    const u = tx * tx * (3 - 2 * tx);
    const a = /** @type {number} */ (row[i]);
    out[k] = /** @type {number} */ (out[k]) + weight * (a + (/** @type {number} */ (row[i + 1]) - a) * u);
  }
  return evaluations;
}

/**
 * The grid's height at every texel centre of the row z = `z`, into out[k]: sampleGrid
 * (js/world/height-grid.js) with the same formula in the same order, so the very doubles
 * sampleGrid returns. Every row reads the grid alike (four values per texel), so paintChunks'
 * slices read the grid evenly.
 * @param {Float64Array} out
 * @param {HeightGrid} grid
 * @param {number} z
 * @param {number} size
 */
function sampleRow(out, grid, z, size) {
  const m = (2 * HALF_SIZE) / size;
  const { n, step, heights } = grid;
  const H = ((n - 1) * step) / 2;
  const fr = Math.min(n - 1, Math.max(0, (H - z) / step));
  const r = Math.min(n - 2, Math.floor(fr));
  const u = fr - r;
  for (let k = 0; k < size; k++) {
    const x = -HALF_SIZE + (k + 0.5) * m;
    const fk = Math.min(n - 1, Math.max(0, (x + H) / step));
    const g = Math.min(n - 2, Math.floor(fk));
    const t = fk - g;
    const north = /** @type {number} */ (heights[g + n * r]) * (1 - t) + /** @type {number} */ (heights[g + 1 + n * r]) * t;
    const south = /** @type {number} */ (heights[g + n * (r + 1)]) * (1 - t) + /** @type {number} */ (heights[g + 1 + n * (r + 1)]) * t;
    out[k] = north * (1 - u) + south * u;
  }
}

const COARSE_CELLS = Math.ceil((2 * HALF_SIZE) / FOREST_COARSE);
const FINE_CELLS = Math.ceil((2 * HALF_SIZE) / FOREST_FINE);

/**
 * The field parcels' colour at every texel centre of the row z = `z`, into out (RGB triples):
 * the nearest of the 3 × 3 surrounding seed points, anti-aliased across the border with the
 * second nearest, with a soft darker hedge line along the border. Texels whose height is below
 * `skipBelow` (open sea, where the parcels do not show) get black, which the sea then covers.
 * @param {Float64Array} out 3 × size
 * @param {ReturnType<typeof parcels>} P
 * @param {number} z
 * @param {number} size
 * @param {Float64Array} hRow the row's heights
 * @param {number} skipBelow
 */
function parcelRow(out, P, z, size, hRow, skipBelow) {
  const m = (2 * HALF_SIZE) / size;
  const { n, lo, sx, sz, col } = P;
  const cj = Math.floor(z / PARCEL) - lo;
  /** @type {number[]} */
  const cand = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  // Squared distance to seed q, less x² (the same for every seed): K[q] + A[q]·x.
  const A = new Float64Array(9);
  const K = new Float64Array(9);
  let cellI = -1;
  for (let k = 0; k < size; k++) {
    if (/** @type {number} */ (hRow[k]) < skipBelow) {
      out[3 * k] = 0;
      out[3 * k + 1] = 0;
      out[3 * k + 2] = 0;
      continue;
    }
    const x = -HALF_SIZE + (k + 0.5) * m;
    const ci = Math.floor(x / PARCEL) - lo;
    if (ci !== cellI) {
      // A new column of cells: gather its 3 × 3 seed points.
      cellI = ci;
      let q = 0;
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (let i = ci - 1; i <= ci + 1; i++) {
          const c = i + n * j;
          const sxc = /** @type {number} */ (sx[c]);
          const ez = /** @type {number} */ (sz[c]) - z;
          cand[q] = c;
          A[q] = -2 * sxc;
          K[q] = sxc * sxc + ez * ez;
          q++;
        }
      }
    }
    let d1 = Infinity;
    let d2 = Infinity;
    let q1 = 0;
    let q2 = 0;
    for (let q = 0; q < 9; q++) {
      const d = /** @type {number} */ (K[q]) + /** @type {number} */ (A[q]) * x;
      if (d < d1) {
        d2 = d1;
        q2 = q1;
        d1 = d;
        q1 = q;
      } else if (d < d2) {
        d2 = d;
        q2 = q;
      }
    }
    const c1 = /** @type {number} */ (cand[q1]);
    const c2 = /** @type {number} */ (cand[q2]);
    const gx = /** @type {number} */ (sx[c2]) - /** @type {number} */ (sx[c1]);
    const gz = /** @type {number} */ (sz[c2]) - /** @type {number} */ (sz[c1]);
    const edge = (d2 - d1) / (2 * Math.sqrt(gx * gx + gz * gz)); // metres to the border
    const w2 = 0.5 * Math.max(0, 1 - (2 * edge) / m);
    const hedge = 1 - 0.05 * Math.max(0, 1 - edge / m);
    const p1 = 3 * c1;
    const p2 = 3 * c2;
    out[3 * k] = (/** @type {number} */ (col[p1]) * (1 - w2) + /** @type {number} */ (col[p2]) * w2) * hedge;
    out[3 * k + 1] = (/** @type {number} */ (col[p1 + 1]) * (1 - w2) + /** @type {number} */ (col[p2 + 1]) * w2) * hedge;
    out[3 * k + 2] = (/** @type {number} */ (col[p1 + 2]) * (1 - w2) + /** @type {number} */ (col[p2 + 2]) * w2) * hedge;
  }
}

/** The palette channels the base layers blend, as doubles: forest, rock-olive, rock, snow, sand, shallows, deep shallows, sea. */
const BASE_COLOURS = new Float64Array([
  ...rgb(PALETTE.forest), ...rgb(PALETTE.rockOlive), ...rgb(PALETTE.rock), ...rgb(PALETTE.snow),
  ...rgb(PALETTE.sand), ...rgb(PALETTE.shallows), ...rgb(PALETTE.shallowsDeep), ...rgb(PALETTE.sea),
]);

/**
 * Colours one row of the base layers into the image from its heights, forest noise and parcel
 * colours: forest over the fields, then the height bands, the beach and the sea. The blends are
 * written out with Math.min and Math.max rather than calls, so the numbers stay unboxed.
 * @param {Uint8Array} data the image's RGBA bytes
 * @param {number} size
 * @param {number} r the row
 * @param {Float64Array} hRow heights
 * @param {Float64Array} nRow forest noise
 * @param {Float64Array} pRow parcel colours (RGB triples)
 */
function colourRow(data, size, r, hRow, nRow, pRow) {
  const C = BASE_COLOURS;
  const at = (/** @type {number} */ i) => /** @type {number} */ (C[i]);
  const fr = at(0), fg = at(1), fb = at(2);
  const or = at(3), og = at(4), ob = at(5);
  const rr = at(6), rg = at(7), rb = at(8);
  const nr = at(9), ng = at(10), nb = at(11);
  const sr = at(12), sg = at(13), sb = at(14);
  const tr = at(15), tg = at(16), tb = at(17);
  const ur = at(18), ug = at(19), ub = at(20);
  const dr = at(21), dg = at(22), db = at(23);
  const b0 = BANDS[0][0];
  const t1 = BANDS[1][0];
  const t2 = BANDS[2][0];
  const t3 = BANDS[3][0];
  for (let k = 0; k < size; k++) {
    const h = /** @type {number} */ (hRow[k]);
    const depth = WATER_LEVEL - h;
    let cr = dr;
    let cg = dg;
    let cb = db;
    let alpha = 0 * h;
    // The sea's colour by depth: turquoise shallows (to 3 m), blending to deep sea by 9 m.
    let qr = dr;
    let qg = dg;
    let qb = db;
    if (depth < 9) {
      const s7 = Math.min(1, Math.max(0, depth / 3));
      const s8 = Math.max(0, (depth - 3) / 6);
      const deep = s8 * s8 * (3 - 2 * s8);
      qr = tr + (ur - tr) * s7 + (dr - ur) * deep;
      qg = tg + (ug - tg) * s7 + (dg - ug) * deep;
      qb = tb + (ub - tb) * s7 + (db - ub) * deep;
    }
    if (h <= WATER_LEVEL - 0.15) {
      cr = qr;
      cg = qg;
      cb = qb;
    } else {
      // Forest: the low-frequency value noise plus a bias that grows with height over the old
      // hill band (60 to 180 m), thresholded with a soft edge.
      const s1 = Math.min(1, Math.max(0, (h - b0) / (t1 - b0)));
      const v = /** @type {number} */ (nRow[k]) + 0.3 * s1 * s1 * (3 - 2 * s1);
      const s2 = Math.min(1, Math.max(0, (v - 0.6) / 0.06));
      let forest = s2 * s2 * (3 - 2 * s2);
      // Height bands: rock-olive, rock and snow, each with a 15 m blend round its threshold.
      let wo = 0 * h;
      let wr = wo;
      let ws = wo;
      if (h > t1 - BAND_BLEND) {
        const s3 = Math.min(1, (h - t1 + BAND_BLEND) / (2 * BAND_BLEND));
        wo = s3 * s3 * (3 - 2 * s3);
        const s4 = Math.min(1, Math.max(0, (h - t2 + BAND_BLEND) / (2 * BAND_BLEND)));
        wr = s4 * s4 * (3 - 2 * s4);
        const s5 = Math.min(1, Math.max(0, (h - t3 + BAND_BLEND) / (2 * BAND_BLEND)));
        ws = s5 * s5 * (3 - 2 * s5);
      }
      // Beach: ground between the water surface and the meadows' 0 m; sea over the last 0.15 m
      // each side of the water surface.
      let sandW = 0 * h;
      let seaW = sandW;
      if (h < 0) {
        const s6 = Math.max(0, (h + 0.25) / 0.25);
        sandW = 1 - s6 * s6 * (3 - 2 * s6);
        const s0 = Math.min(1, Math.max(0, (h - WATER_LEVEL + 0.15) / 0.3));
        seaW = 1 - s0 * s0 * (3 - 2 * s0);
      }
      forest *= (1 - wo) * (1 - sandW);
      cr = /** @type {number} */ (pRow[3 * k]);
      cg = /** @type {number} */ (pRow[3 * k + 1]);
      cb = /** @type {number} */ (pRow[3 * k + 2]);
      cr += (fr - cr) * forest;
      cg += (fg - cg) * forest;
      cb += (fb - cb) * forest;
      if (wo > 0) {
        cr += (or - cr) * wo;
        cg += (og - cg) * wo;
        cb += (ob - cb) * wo;
        cr += (rr - cr) * wr;
        cg += (rg - cg) * wr;
        cb += (rb - cb) * wr;
        cr += (nr - cr) * ws;
        cg += (ng - cg) * ws;
        cb += (nb - cb) * ws;
      }
      if (sandW > 0) {
        cr += (sr - cr) * sandW;
        cg += (sg - cg) * sandW;
        cb += (sb - cb) * sandW;
        cr += (qr - cr) * seaW;
        cg += (qg - cg) * seaW;
        cb += (qb - cb) * seaW;
      }
      alpha = forest;
    }
    if (h < WATER_LEVEL) alpha = Math.max(0, 1 - depth / 10);
    const o = 4 * (k + size * r);
    data[o] = cr + 0.5;
    data[o + 1] = cg + 0.5;
    data[o + 2] = cb + 0.5;
    data[o + 3] = alpha * 255 + 0.5;
  }
}

/**
 * Paints the base layers (parcels, forest, height bands, coast bands) of rows r0 to r1 - 1, a
 * row at a time through small typed-array passes (plain functions, so their numbers stay
 * unboxed, not part of the generator).
 * @param {Uint8Array} data the image's RGBA bytes
 * @param {number} size texels per side
 * @param {HeightGrid} grid
 * @param {ReturnType<typeof parcels>} P
 * @param {Float64Array} coarse lattice(COARSE_CELLS, 21)
 * @param {Float64Array} fine lattice(FINE_CELLS, 22)
 * @param {number} r0
 * @param {number} r1
 * @returns {number} the value-noise evaluations made
 */
function paintBase(data, size, grid, P, coarse, fine, r0, r1) {
  const m = (2 * HALF_SIZE) / size;
  const hRow = new Float64Array(size);
  const nRow = new Float64Array(size);
  const pRow = new Float64Array(3 * size);
  let noise = 0;
  for (let r = r0; r < r1; r++) {
    const z = -HALF_SIZE + (r + 0.5) * m;
    sampleRow(hRow, grid, z, size);
    nRow.fill(0);
    noise += addNoiseRow(nRow, coarse, COARSE_CELLS, FOREST_COARSE, 0.65, z, size);
    noise += addNoiseRow(nRow, fine, FINE_CELLS, FOREST_FINE, 0.35, z, size);
    parcelRow(pRow, P, z, size, hRow, WATER_LEVEL - 0.15);
    colourRow(data, size, r, hRow, nRow, pRow);
  }
  return noise;
}

/**
 * Paints the size² ground map in slices: yields after each band of up to 64 rows and after each
 * feature pass, and returns the finished image, byte for byte what paintGround returns.
 * @param {HeightGrid} grid
 * @param {GroundLayout} layout
 * @param {number} size texels per side
 * @param {{ work?: PaintWork }} [options] `work` counts the paint's work (tests)
 * @returns {Generator<undefined, GroundImage, void>}
 */
export function* paintChunks(grid, layout, size, options = {}) {
  const m = (2 * HALF_SIZE) / size;
  const data = new Uint8Array(size * size * 4);
  let noise = 0;
  const P = parcels();
  const coarse = lattice(COARSE_CELLS, 21);
  const fine = lattice(FINE_CELLS, 22);
  for (let r0 = 0; r0 < size; r0 += BAND_ROWS) {
    noise += paintBase(data, size, grid, P, coarse, fine, r0, Math.min(size, r0 + BAND_ROWS));
    yield undefined;
  }

  // ---- features, each over its own bounding box ----
  let stamped = 0;
  const cov = new Uint8Array(size * size); // this feature's coverage, 0..255
  const roadMask = new Uint8Array(size * size); // every road's coverage, for the home field's access road
  /** @type {number[]} */
  let touched = [];

  /**
   * The texel range [lo, hi] whose centres lie within [a, b] metres.
   * @param {number} a
   * @param {number} b
   * @returns {[number, number]}
   */
  const span = (a, b) => [Math.max(0, Math.ceil((a + HALF_SIZE) / m - 0.5)), Math.min(size - 1, Math.floor((b + HALF_SIZE) / m - 0.5))];

  /**
   * Blends `colour` into every touched texel by its coverage, zeroes its alpha by the same
   * weight, and clears the coverage.
   * @param {number} colour
   * @param {Uint8Array | null} mask also record the coverage here (roads)
   */
  const flush = (colour, mask) => {
    const [pr, pg, pb] = rgb(colour);
    for (const t of touched) {
      const c = /** @type {number} */ (cov[t]);
      const w = c / 255;
      const o = 4 * t;
      const at = (/** @type {number} */ i) => /** @type {number} */ (data[i]);
      data[o] = at(o) + (pr - at(o)) * w + 0.5;
      data[o + 1] = at(o + 1) + (pg - at(o + 1)) * w + 0.5;
      data[o + 2] = at(o + 2) + (pb - at(o + 2)) * w + 0.5;
      data[o + 3] = at(o + 3) * (1 - w) + 0.5;
      if (mask && c > /** @type {number} */ (mask[t])) mask[t] = c;
      cov[t] = 0;
    }
    touched = [];
  };

  /**
   * Records coverage `c` (0..1) at texel t, keeping the largest.
   * @param {number} t
   * @param {number} c
   */
  const cover = (t, c) => {
    const b = Math.round(c * 255);
    const old = /** @type {number} */ (cov[t]);
    if (old === 0 && b > 0) touched.push(t);
    if (b > old) cov[t] = b;
  };

  /**
   * Stamps a polyline whose width runs from w0 at its start to w1 at its end (never narrower
   * than two texels), anti-aliased over one texel.
   * @param {readonly (readonly [number, number])[]} pts
   * @param {number} w0
   * @param {number} w1
   */
  const stampLine = (pts, w0, w1) => {
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = /** @type {readonly [number, number]} */ (pts[i - 1]);
      const b = /** @type {readonly [number, number]} */ (pts[i]);
      const ex = b[0] - a[0];
      const ez = b[1] - a[1];
      total += Math.sqrt(ex * ex + ez * ez);
    }
    let s = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = /** @type {readonly [number, number]} */ (pts[i - 1]);
      const [bx, bz] = /** @type {readonly [number, number]} */ (pts[i]);
      const dx = bx - ax;
      const dz = bz - az;
      const len2 = dx * dx + dz * dz;
      const len = Math.sqrt(len2);
      const ha = Math.max(m, (w0 + ((w1 - w0) * s) / (total || 1)) / 2);
      const hb = Math.max(m, (w0 + ((w1 - w0) * (s + len)) / (total || 1)) / 2);
      s += len;
      const reach = Math.max(ha, hb) + m;
      const [k0, k1] = span(Math.min(ax, bx) - reach, Math.max(ax, bx) + reach);
      const [r0, r1] = span(Math.min(az, bz) - reach, Math.max(az, bz) + reach);
      for (let r = r0; r <= r1; r++) {
        const z = -HALF_SIZE + (r + 0.5) * m;
        for (let k = k0; k <= k1; k++) {
          stamped++;
          const x = -HALF_SIZE + (k + 0.5) * m;
          const t = len2 > 0 ? clamp01(((x - ax) * dx + (z - az) * dz) / len2) : 0;
          const ex = x - ax - t * dx;
          const ez = z - az - t * dz;
          const hw = ha + (hb - ha) * t;
          const c = clamp01((hw - Math.sqrt(ex * ex + ez * ez)) / m + 0.5);
          if (c > 0) cover(k + size * r, c);
        }
      }
    }
  };

  // The river: one polyline, widening from its source to its mouth.
  stampLine(layout.river.points, layout.river.widthStart, layout.river.widthEnd);
  flush(PALETTE.river, null);
  yield undefined;

  // Roads, painted over the river where they cross it (bridges).
  for (const road of layout.roads) {
    stampLine(road.points, road.width, road.width);
    flush(PALETTE.road, roadMask);
  }
  yield undefined;

  // Towns: a flat disc with a street grid turned to `angle` (radians from east towards north),
  // block roofs in muted greys and terracottas, the odd park, and a plain square at the centre.
  const [br, bg, bb] = rgb(PALETTE.townBase);
  const [er, eg, eb] = rgb(PALETTE.townStreet);
  const [pr, pg, pb] = rgb(PALETTE.townPark);
  const roofs = PALETTE.townRoofs.map(rgb);
  for (const town of layout.towns) {
    let seed = 7;
    for (let i = 0; i < town.landmarkId.length; i++) seed = Math.imul(seed, 31) + town.landmarkId.charCodeAt(i);
    const ca = Math.cos(town.angle);
    const sa = Math.sin(town.angle);
    const [k0, k1] = span(town.x - town.r - m, town.x + town.r + m);
    const [r0, r1] = span(town.z - town.r - m, town.z + town.r + m);
    for (let r = r0; r <= r1; r++) {
      const z = -HALF_SIZE + (r + 0.5) * m;
      for (let k = k0; k <= k1; k++) {
        stamped++;
        const x = -HALF_SIZE + (k + 0.5) * m;
        const dx = x - town.x;
        const dz = z - town.z;
        const w = clamp01((town.r - Math.sqrt(dx * dx + dz * dz)) / TOWN_FADE);
        if (w <= 0) continue;
        const u = dx * ca + dz * sa;
        const v = -dx * sa + dz * ca;
        const bi = Math.round(u / TOWN_PITCH);
        const bj = Math.round(v / TOWN_PITCH);
        const inner = Math.max(Math.abs(u - bi * TOWN_PITCH), Math.abs(v - bj * TOWN_PITCH));
        const street = clamp01((inner - (TOWN_PITCH - TOWN_STREET) / 2) / m + 0.5);
        let qr = br;
        let qg = bg;
        let qb = bb;
        if (bi !== 0 || bj !== 0) {
          const pick = hash(bi, bj, seed);
          if (pick < 0.12) {
            qr = pr;
            qg = pg;
            qb = pb;
          } else {
            const roof = roofs[Math.floor(((pick - 0.12) / 0.88) * roofs.length)] ?? rgb(PALETTE.townRoofs[0]);
            const rw = clamp01((TOWN_ROOF - inner) / m + 0.5);
            qr += (roof[0] - qr) * rw;
            qg += (roof[1] - qg) * rw;
            qb += (roof[2] - qb) * rw;
          }
        }
        qr += (er - qr) * street;
        qg += (eg - qg) * street;
        qb += (eb - qb) * street;
        const o = 4 * (k + size * r);
        const at = (/** @type {number} */ i) => /** @type {number} */ (data[i]);
        data[o] = at(o) + (qr - at(o)) * w + 0.5;
        data[o + 1] = at(o + 1) + (qg - at(o + 1)) * w + 0.5;
        data[o + 2] = at(o + 2) + (qb - at(o + 2)) * w + 0.5;
        data[o + 3] = at(o + 3) * (1 - w) + 0.5;
      }
    }
  }
  yield undefined;

  // ---- protected zones, last, from the world's own keep-outs (not the layout passed in) ----

  /**
   * Stamps an axis-aligned rectangle, anti-aliased over one texel.
   * @param {number} x0
   * @param {number} z0
   * @param {number} x1
   * @param {number} z1
   */
  const stampRect = (x0, z0, x1, z1) => {
    const [k0, k1] = span(x0 - m, x1 + m);
    const [r0, r1] = span(z0 - m, z1 + m);
    for (let r = r0; r <= r1; r++) {
      const z = -HALF_SIZE + (r + 0.5) * m;
      for (let k = k0; k <= k1; k++) {
        stamped++;
        const x = -HALF_SIZE + (k + 0.5) * m;
        const inside = Math.min(x - x0, x1 - x, z - z0, z1 - z);
        const c = clamp01(inside / m + 0.5);
        if (c > 0) cover(k + size * r, c);
      }
    }
  };
  /**
   * Stamps a disc, anti-aliased over one texel; with `roadsOnly`, only the roads' coverage
   * inside it.
   * @param {number} cx
   * @param {number} cz
   * @param {number} radius
   * @param {boolean} roadsOnly
   */
  const stampDisc = (cx, cz, radius, roadsOnly) => {
    const [k0, k1] = span(cx - radius - m, cx + radius + m);
    const [r0, r1] = span(cz - radius - m, cz + radius + m);
    for (let r = r0; r <= r1; r++) {
      const z = -HALF_SIZE + (r + 0.5) * m;
      for (let k = k0; k <= k1; k++) {
        stamped++;
        const x = -HALF_SIZE + (k + 0.5) * m;
        const d = Math.sqrt((x - cx) * (x - cx) + (z - cz) * (z - cz));
        const t = k + size * r;
        const c = clamp01((radius - d) / m + 0.5) * (roadsOnly ? /** @type {number} */ (roadMask[t]) / 255 : 1);
        if (c > 0) cover(t, c);
      }
    }
  };

  // The home field as mown grass: the HOME_FLAT circle round the runway centre, where one access
  // road may enter, so the roads are painted again on top of the grass there (and nothing else:
  // no town, river or forest shows through); then the runway's keep-out rectangle as grass again,
  // which no road may enter.
  stampDisc(0, 0, HOME_FLAT, false);
  flush(PALETTE.homeGrass, null);
  stampDisc(0, 0, HOME_FLAT, true);
  flush(PALETTE.road, null);
  for (const z of KEEP_OUTS) if (z.kind === 'runway' && z.shape === 'rect') stampRect(z.x0, z.z0, z.x1, z.z1);
  flush(PALETTE.homeGrass, null);
  // The runway itself, asphalt under the runway mesh.
  stampRect(-RUNWAY.width / 2, -RUNWAY.length / 2, RUNWAY.width / 2, RUNWAY.length / 2);
  flush(PALETTE.asphalt, null);
  // Each landmark pad's keep-out disc as a plain, light plaza so the landmark stands out.
  for (const z of KEEP_OUTS) if (z.kind === 'pad' && z.shape === 'circle') stampDisc(z.x, z.z, z.r, false);
  flush(PALETTE.padPlaza, null);
  // The harbor quay's box (its keep-out less the 40 m margin) as concrete.
  for (const z of KEEP_OUTS) if (z.kind === 'harbor' && z.shape === 'rect') stampRect(z.x0 + 40, z.z0 + 40, z.x1 - 40, z.z1 - 40);
  flush(PALETTE.quay, null);
  yield undefined;

  if (options.work) {
    options.work.noise += noise;
    options.work.stamped += stamped;
  }
  return { size, metresPerTexel: m, data };
}

/**
 * The size² ground map in one go.
 * @param {HeightGrid} grid
 * @param {GroundLayout} layout
 * @param {number} size texels per side
 * @param {{ work?: PaintWork }} [options] `work` counts the paint's work (tests)
 * @returns {GroundImage}
 */
export function paintGround(grid, layout, size, options = {}) {
  const gen = paintChunks(grid, layout, size, options);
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
