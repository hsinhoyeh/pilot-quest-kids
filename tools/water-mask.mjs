// water-mask.mjs — the photo-water mask of the landmark photo patches (#351; map look design, the
// P1 seam), the companion step of tools/bake-patches.mjs. The made-up game world has land where
// the real photos show a harbour or a river, so each patch carries, in its WebP alpha channel, a
// mask of where the photo shows water: 0 photo water, 255 photo land, a soft edge between. The
// ground shader multiplies the patch's weight by it, so the painted ground shows through there.
// Pure (no browser, no files): the mask is worked out from the patch's own true-colour pixels,
// and the alpha goes into the patch's file without re-encoding its colour.
//
// The classifier (method 'colour-smooth-v1'), per pixel, on a 256² RGBA image:
//   1. a seed: the pixel is dark enough (the mean of R, G and B at most lumMax, and at least
//      lumMin), blue enough against red ((B + 1) / (R + 1) at least blueRed), and smooth (the
//      standard deviation of that mean over its 5 x 5 neighbourhood at most smoothMax): open water;
//   2. connected seeds (4-neighbours) that together cover fewer than minArea pixels are dropped:
//      a roof's shadow is dark and smooth too, but small;
//   3. the kept water grows, grow times, into 4-neighbours that pass the colour test alone (not
//      the smoothness test), so the shore line, where the 5 x 5 window is rough, joins it;
//   4. land enclosed by water (a body of 4-neighbours that does not touch the image's edge) that
//      covers fewer than holeMax pixels, such as a boat or its wake, turns to water;
//   5. the edge is softened: alpha is 255 times the land share of the 3 x 3 box round the pixel.
// A patch with no water in its photo gets method 'none' (alpha 255 everywhere; the bake writes no
// alpha into its file).

/** @typedef {import('../types/contracts.js').PatchWaterParams} WaterParams the settings (types/contracts.d.ts) */

/** @typedef {{ method: 'colour-smooth-v1'; params: WaterParams } | { method: 'none' }} MaskSpec */

/**
 * Per landmark, the classifier's settings, tuned by looking at each committed patch (2027-01-02):
 * the four with water in the photo (New York harbour, Sydney harbour, the Thames, the Seine), and
 * 'none' for the four without. The Thames is brown and turbid, so its colour test is a brightness
 * band round its olive brown with a low blue-to-red floor; its smoothness does most of the work.
 * @type {Readonly<Record<import('../types/contracts.js').LandmarkId, MaskSpec>>}
 */
export const MASK_SPECS = {
  taipei101: { method: 'none' },
  eiffel: { method: 'colour-smooth-v1', params: { lumMin: 0, lumMax: 45, blueRed: 0.95, smoothMax: 10, minArea: 60, grow: 3, holeMax: 40 } },
  pyramids: { method: 'none' },
  liberty: { method: 'colour-smooth-v1', params: { lumMin: 0, lumMax: 48, blueRed: 0.95, smoothMax: 4, minArea: 400, grow: 4, holeMax: 200 } },
  fuji: { method: 'none' },
  greatwall: { method: 'none' },
  sydney: { method: 'colour-smooth-v1', params: { lumMin: 0, lumMax: 32, blueRed: 1.3, smoothMax: 5, minArea: 400, grow: 2, holeMax: 200 } },
  bigben: { method: 'colour-smooth-v1', params: { lumMin: 50, lumMax: 95, blueRed: 0.6, smoothMax: 6, minArea: 400, grow: 2, holeMax: 80 } },
};

/**
 * The 4-connected bodies of `on` pixels, as a label per pixel (0: off) and each label's size.
 * @param {Uint8Array} on 1 where set
 * @param {number} n pixels per side
 * @returns {{ label: Int32Array; sizes: number[]; touchesEdge: boolean[] }}
 */
function bodies(on, n) {
  const label = new Int32Array(n * n);
  /** @type {number[]} */
  const sizes = [0];
  /** @type {boolean[]} */
  const touchesEdge = [false];
  const stack = new Int32Array(n * n);
  for (let start = 0; start < n * n; start++) {
    if (!on[start] || label[start]) continue;
    const id = sizes.length;
    let top = 0;
    let size = 0;
    let edge = false;
    stack[top++] = start;
    label[start] = id;
    while (top > 0) {
      const i = /** @type {number} */ (stack[--top]);
      size++;
      const x = i % n;
      const y = (i - x) / n;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) edge = true;
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1]) {
        if (j >= 0 && on[j] && !label[j]) { label[j] = id; stack[top++] = j; }
      }
    }
    sizes.push(size);
    touchesEdge.push(edge);
  }
  return { label, sizes, touchesEdge };
}

/**
 * The water mask of an RGBA image: 255 photo land, 0 photo water, a soft edge between.
 * @param {Uint8Array | Uint8ClampedArray} rgba n² x 4 bytes, row-major (any row order: the mask keeps it)
 * @param {number} n pixels per side
 * @param {MaskSpec} spec
 * @returns {Uint8Array} n² alpha bytes, in the image's pixel order
 */
export function waterMask(rgba, n, spec) {
  if (rgba.length !== n * n * 4) throw new Error(`water mask: ${rgba.length} bytes, expected ${n * n * 4} (${n}² RGBA)`);
  const alpha = new Uint8Array(n * n).fill(255);
  if (spec.method === 'none') return alpha;
  const p = spec.params;
  const lum = new Float32Array(n * n);
  const colourOk = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const r = rgba[i * 4] ?? 0;
    const g = rgba[i * 4 + 1] ?? 0;
    const b = rgba[i * 4 + 2] ?? 0;
    const l = (r + g + b) / 3;
    lum[i] = l;
    colourOk[i] = l >= p.lumMin && l <= p.lumMax && (b + 1) / (r + 1) >= p.blueRed ? 1 : 0;
  }
  // 1. seeds: colour and smoothness (5 x 5 standard deviation, the window clamped at the edges)
  const seed = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      if (!colourOk[i]) continue;
      let s = 0;
      let s2 = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const yy = Math.min(n - 1, Math.max(0, y + dy));
        for (let dx = -2; dx <= 2; dx++) {
          const v = lum[yy * n + Math.min(n - 1, Math.max(0, x + dx))] ?? 0;
          s += v;
          s2 += v * v;
        }
      }
      const sd = Math.sqrt(Math.max(0, s2 / 25 - (s / 25) ** 2));
      if (sd <= p.smoothMax) seed[i] = 1;
    }
  }
  // 2. drop small bodies
  const seeds = bodies(seed, n);
  const water = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const id = seeds.label[i] ?? 0;
    if (id && (seeds.sizes[id] ?? 0) >= p.minArea) water[i] = 1;
  }
  // 3. grow into colour-only matches
  for (let step = 0; step < p.grow; step++) {
    const next = water.slice();
    for (let i = 0; i < n * n; i++) {
      if (water[i] || !colourOk[i]) continue;
      const x = i % n;
      if ((x > 0 && water[i - 1]) || (x < n - 1 && water[i + 1]) || (i >= n && water[i - n]) || (i < n * n - n && water[i + n])) next[i] = 1;
    }
    water.set(next);
  }
  // 4. fill small enclosed land (not touching the image's edge)
  const land = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) land[i] = water[i] ? 0 : 1;
  const lands = bodies(land, n);
  for (let i = 0; i < n * n; i++) {
    const id = lands.label[i] ?? 0;
    if (id && !lands.touchesEdge[id] && (lands.sizes[id] ?? 0) < p.holeMax) water[i] = 1;
  }
  // 5. soft edge: the land share of the 3 x 3 box (clamped at the image's edge)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let wet = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = Math.min(n - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx++) wet += water[yy * n + Math.min(n - 1, Math.max(0, x + dx))] ?? 0;
      }
      alpha[y * n + x] = Math.round((255 * (9 - wet)) / 9);
    }
  }
  return alpha;
}

/**
 * How much of a mask is water: the mean of 1 - alpha / 255, in percent, rounded to 0.1.
 * @param {Uint8Array} alpha
 * @returns {number}
 */
export function waterShare(alpha) {
  let wet = 0;
  for (const a of alpha) wet += 255 - a;
  return Math.round((1000 * wet) / (255 * alpha.length)) / 10;
}

// ---- the WebP container: add an alpha chunk without touching the colour --------------------
// The WebP container spec (RIFF 'WEBP'): an extended file is a VP8X chunk (flags, canvas size),
// optional ICCP, then for a still lossy image an optional ALPH chunk followed by the VP8 chunk.
// Chunks are FourCC, a little-endian 32-bit payload size, the payload, one pad byte if odd.

/**
 * The chunks of a WebP file, in order.
 * @param {Uint8Array} file
 * @returns {{ fourcc: string; data: Uint8Array }[]}
 */
export function webpChunks(file) {
  const ascii = (/** @type {number} */ at) => String.fromCharCode(...file.subarray(at, at + 4));
  if (file.length < 12 || ascii(0) !== 'RIFF' || ascii(8) !== 'WEBP') throw new Error('not a WebP file');
  const u32 = (/** @type {number} */ at) => ((file[at] ?? 0) | ((file[at + 1] ?? 0) << 8) | ((file[at + 2] ?? 0) << 16) | ((file[at + 3] ?? 0) << 24)) >>> 0;
  if (u32(4) + 8 !== file.length) throw new Error('the RIFF size does not match the file');
  /** @type {{ fourcc: string; data: Uint8Array }[]} */
  const out = [];
  let at = 12;
  while (at < file.length) {
    if (at + 8 > file.length) throw new Error('truncated chunk header');
    const size = u32(at + 4);
    if (at + 8 + size > file.length) throw new Error('truncated chunk');
    out.push({ fourcc: ascii(at), data: file.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

/**
 * A WebP file made of `chunks`, in order.
 * @param {readonly { fourcc: string; data: Uint8Array }[]} chunks
 * @returns {Uint8Array}
 */
export function webpFile(chunks) {
  const body = chunks.reduce((n, c) => n + 8 + c.data.length + (c.data.length & 1), 0);
  const out = new Uint8Array(12 + body);
  const put32 = (/** @type {number} */ at, /** @type {number} */ v) => { out[at] = v & 255; out[at + 1] = (v >>> 8) & 255; out[at + 2] = (v >>> 16) & 255; out[at + 3] = (v >>> 24) & 255; };
  const putAscii = (/** @type {number} */ at, /** @type {string} */ s) => { for (let k = 0; k < 4; k++) out[at + k] = s.charCodeAt(k); };
  putAscii(0, 'RIFF');
  put32(4, 4 + body);
  putAscii(8, 'WEBP');
  let at = 12;
  for (const c of chunks) {
    putAscii(at, c.fourcc);
    put32(at + 4, c.data.length);
    out.set(c.data, at + 8);
    at += 8 + c.data.length + (c.data.length & 1);
  }
  return out;
}

/** The VP8X flag bit that says the image has alpha. */
const ALPHA_FLAG = 0x10;

/**
 * `colour` (a lossy WebP, simple or extended) with the ALPH chunk `alph` (from another WebP of
 * the same size) as its alpha: the VP8 colour bytes are copied as they are. Any alpha `colour`
 * already has is replaced.
 * @param {Uint8Array} colour
 * @param {Uint8Array} alph the ALPH chunk's payload
 * @returns {Uint8Array}
 */
export function withAlpha(colour, alph) {
  const chunks = webpChunks(colour).filter((c) => c.fourcc !== 'ALPH');
  const vp8 = chunks.findIndex((c) => c.fourcc === 'VP8 ');
  if (vp8 < 0) throw new Error('withAlpha: the colour file has no lossy VP8 chunk');
  let x = chunks.findIndex((c) => c.fourcc === 'VP8X');
  if (x < 0) {
    // A simple file: make the VP8X header from the VP8 frame's size (14-bit width and height at payload bytes 6..9).
    const f = /** @type {{ data: Uint8Array }} */ (chunks[vp8]).data;
    const w = (((f[6] ?? 0) | ((f[7] ?? 0) << 8)) & 0x3fff) - 1;
    const h = (((f[8] ?? 0) | ((f[9] ?? 0) << 8)) & 0x3fff) - 1;
    chunks.unshift({ fourcc: 'VP8X', data: Uint8Array.from([0, 0, 0, 0, w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255]) });
    x = 0;
  }
  const head = /** @type {{ fourcc: string; data: Uint8Array }} */ (chunks[x]);
  const flags = Uint8Array.from(head.data);
  flags[0] = (flags[0] ?? 0) | ALPHA_FLAG;
  chunks[x] = { fourcc: 'VP8X', data: flags };
  const at = chunks.findIndex((c) => c.fourcc === 'VP8 ');
  chunks.splice(at, 0, { fourcc: 'ALPH', data: alph });
  return webpFile(chunks);
}

/**
 * `file` without its alpha: the ALPH chunk dropped and the VP8X alpha flag cleared (an opaque
 * image with the same colour bytes), so the mask step can be rerun on its own output.
 * @param {Uint8Array} file
 * @returns {Uint8Array}
 */
export function withoutAlpha(file) {
  return webpFile(webpChunks(file).filter((c) => c.fourcc !== 'ALPH').map((c) => {
    if (c.fourcc !== 'VP8X') return c;
    const d = Uint8Array.from(c.data);
    d[0] = (d[0] ?? 0) & ~ALPHA_FLAG;
    return { fourcc: c.fourcc, data: d };
  }));
}
