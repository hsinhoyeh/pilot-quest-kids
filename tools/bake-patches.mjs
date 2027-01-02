#!/usr/bin/env node
// bake-patches.mjs — bakes the landmark photo patches (#55; map look design, the P1 seam) from
// local files. It never downloads anything: a person fetches the source imagery (see
// docs/patches-download-plan.md), exports the area round each landmark as a north-up PNG, JPEG
// or WebP in longitude/latitude (for example with gdalwarp -t_srs EPSG:4326), and writes a job
// file naming that image, its bounds and its source. The tool then
//   1. refuses a source whose licence is not one the owner allowed on 2027-01-02
//      (docs/product/map-look.md, Decided), or whose credit line, date, URLs or terms check are
//      missing or wrong, or whose terms check is more than 30 days old;
//   2. crops the 2 km square round the landmark's real centre (its patch slot), resamples it to
//      256 x 256 and encodes WebP at the best quality that fits 20 KB, in headless Chromium (the
//      Playwright browser the repo's e2e tests already use, so no new dependency);
//   3. writes the photo-water mask into the patch (#351; tools/water-mask.mjs): the mask is worked
//      out from the encoded patch's own pixels with the landmark's settings (MASK_SPECS), encoded
//      losslessly as a WebP alpha chunk in the same headless Chromium, and spliced in before the
//      colour chunk, whose bytes stay as they are; a landmark whose settings are 'none' gets no
//      alpha. The result is decoded again and checked: its alpha is the mask, its colour unchanged;
//   4. writes assets/patches/<landmarkId>.webp and rewrites js/world/patch-sources.js, the
//      manifest: per patch its provider, product, scene, date, cloud cover, licence, credit line, URL, terms
//      check, the crop's lon/lat bounds, the slot it maps onto (west edge on x0, north up), and
//      its mask (method, settings, the share of the photo marked as water).
// The crop maps the input's bounds linearly onto its pixels, which is exact for a lon/lat
// (EPSG:4326) export; a UTM image must be warped first.
//
// Usage:
//   node tools/bake-patches.mjs <job.json>...   bake real patches
//   node tools/bake-patches.mjs --placeholders  (re)make a PLACEHOLDER patch for every slot that has no real one
//   node tools/bake-patches.mjs --mask          (re)write the water mask of every committed real patch from
//                                               its own colour (MASK_SPECS), without re-encoding the colour
// Job file: { "landmarkId": "eiffel", "input": "eiffel-4326.png" (relative to the job file),
//   "inputBounds": { "west", "south", "east", "north" }, "centre": { "lon", "lat" },
//   "source": { "provider", "product", "sceneId", "date", "cloudCover", "licence", "attribution", "url", "termsUrl", "termsCheckedOn" } }

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { MASK_SPECS, waterMask, waterShare, webpChunks, withAlpha, withoutAlpha } from './water-mask.mjs';

/** @typedef {import('../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../types/contracts.js').LonLatBounds} LonLatBounds */
/** @typedef {import('../types/contracts.js').PatchLicence} PatchLicence */
/** @typedef {import('../types/contracts.js').PatchRecord} PatchRecord */
/** @typedef {import('../types/contracts.js').PatchSource} PatchSource */
/** @typedef {import('../types/contracts.js').PatchMask} PatchMask */
/** @typedef {Omit<PatchSource, 'bounds'>} JobSource */
/** @typedef {{ landmarkId: LandmarkId; input: string; inputBounds: LonLatBounds; centre: { lon: number; lat: number }; source: JobSource }} Job */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 256;
/** At most 20 KB per patch (owner decision 2027-01-02); KB is 1,024 bytes. */
const MAX_BYTES = 20 * 1024;
/** A terms check older than this many days is refused: check the provider's terms again. */
const TERMS_MAX_AGE_DAYS = 30;

/**
 * The allowed licences and the credit line each one's terms ask for.
 * @type {Readonly<Record<PatchLicence, { credit: RegExp; check?: (s: JobSource, id: LandmarkId) => string | null }>>}
 */
export const LICENCES = {
  // Copernicus Sentinel data: free, full and open (the Legal Notice on the use of Copernicus
  // Sentinel Data and Service Information); the credit names the data's year.
  'copernicus-sentinel': {
    credit: /^Contains modified Copernicus Sentinel data (\d{4})$/,
    check: (s) => (s.attribution.slice(-4) === s.date.slice(0, 4) ? null : 'the credit line\'s year must be the acquisition year'),
  },
  // Landsat 8/9 from the USGS: public domain; the USGS asks for this credit.
  'usgs-landsat-public-domain': { credit: /^Landsat [89] image courtesy of the U\.S\. Geological Survey$/ },
  // USDA NAIP: public domain, United States only, so only for the Statue of Liberty.
  'usda-naip-public-domain': {
    credit: /^NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center$/,
    check: (_s, id) => (id === 'liberty' ? null : 'NAIP covers the United States only: allowed for liberty alone'),
  },
  // EOX Sentinel-2 cloudless: only the 2016 mosaic is CC BY 4.0 (later years are non-commercial).
  'eox-s2cloudless-2016-cc-by-4.0': {
    credit: /^Sentinel-2 cloudless 2016 - https:\/\/s2maps\.eu by EOX IT Services GmbH \(Contains modified Copernicus Sentinel data 2016\), CC BY 4\.0$/,
    check: (s) => (s.product === 's2cloudless-2016' && s.date.startsWith('2016-') ? null : 'EOX cloudless is allowed only as its 2016 mosaic (product s2cloudless-2016, a 2016 date)'),
  },
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Throws unless `source` is one the owner allowed, with every field the manifest needs.
 * @param {JobSource} source
 * @param {LandmarkId} landmarkId
 * @returns {void}
 */
export function checkSource(source, landmarkId) {
  const fail = (/** @type {string} */ why) => { throw new Error(`bake-patches: ${landmarkId}: ${why}`); };
  for (const k of /** @type {const} */ (['provider', 'product', 'sceneId'])) {
    if (typeof source[k] !== 'string' || source[k].trim() === '') fail(`${k} is missing`);
  }
  if (!DATE.test(source.date)) fail(`acquisition date "${source.date}" is not YYYY-MM-DD`);
  if (typeof source.cloudCover !== 'number' || !(source.cloudCover >= 0 && source.cloudCover <= 100)) fail(`cloud cover "${source.cloudCover}" is not a percentage`);
  if (!/^https:\/\//.test(source.url)) fail(`url "${source.url}" is not an https URL`);
  if (!/^https:\/\//.test(source.termsUrl)) fail(`termsUrl "${source.termsUrl}" is not an https URL`);
  if (!DATE.test(source.termsCheckedOn)) fail(`termsCheckedOn "${source.termsCheckedOn}" is not YYYY-MM-DD: check the provider's terms and record the day`);
  if (!Object.hasOwn(LICENCES, source.licence)) fail(`licence "${source.licence}" is not allowed (allowed: ${Object.keys(LICENCES).join(', ')})`);
  const rule = LICENCES[source.licence];
  if (!rule.credit.test(source.attribution)) fail(`credit line "${source.attribution}" is not the one ${source.licence} asks for (${rule.credit.source})`);
  const why = rule.check?.(source, landmarkId) ?? null;
  if (why) fail(why);
}

/**
 * Whether a terms check made on `checkedOn` (YYYY-MM-DD) is at most TERMS_MAX_AGE_DAYS old on `today`, and not in the future.
 * @param {string} checkedOn
 * @param {Date} today
 * @returns {boolean}
 */
export function termsFresh(checkedOn, today) {
  const t = Date.parse(`${checkedOn}T00:00:00Z`);
  const now = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Number.isFinite(t) && t <= now && now - t <= TERMS_MAX_AGE_DAYS * 86400000;
}

/**
 * The square of half-size `halfSize` metres round `centre`, in degrees (WGS84 degree lengths).
 * @param {{ lon: number; lat: number }} centre
 * @param {number} halfSize metres
 * @returns {LonLatBounds}
 */
export function cropBounds(centre, halfSize) {
  const phi = (centre.lat * Math.PI) / 180;
  const a = 6378137;
  const e2 = 0.00669437999014;
  const mLat = 111132.954 - 559.822 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLon = (Math.PI * a * Math.cos(phi)) / (180 * Math.sqrt(1 - e2 * Math.sin(phi) ** 2));
  const dLat = halfSize / mLat;
  const dLon = halfSize / mLon;
  return { west: centre.lon - dLon, south: centre.lat - dLat, east: centre.lon + dLon, north: centre.lat + dLat };
}

/**
 * The crop's rectangle in the input's pixels (row 0 is the north edge), the input's bounds mapped
 * linearly onto its width x height pixels; rounded to 1/1000 pixel.
 * @param {LonLatBounds} input
 * @param {LonLatBounds} crop
 * @param {number} width
 * @param {number} height
 * @returns {{ sx: number; sy: number; sw: number; sh: number }}
 */
export function cropRect(input, crop, width, height) {
  const eps = 1e-9;
  if (crop.west < input.west - eps || crop.east > input.east + eps || crop.south < input.south - eps || crop.north > input.north + eps) {
    throw new Error('bake-patches: the 2 km crop lies outside the input image\'s bounds');
  }
  const r = (/** @type {number} */ v) => Math.round(v * 1000) / 1000;
  const px = width / (input.east - input.west);
  const py = height / (input.north - input.south);
  return { sx: r((crop.west - input.west) * px), sy: r((input.north - crop.north) * py), sw: r((crop.east - crop.west) * px), sh: r((crop.north - crop.south) * py) };
}

/**
 * The manifest module's text.
 * @param {readonly PatchRecord[]} records
 * @returns {string}
 */
export function sourcesModule(records) {
  return `// patch-sources.js — the landmark photo patches' sources (#55), written by tools/bake-patches.mjs:
// rerun the tool rather than editing this file. One record per patch slot, in PATCH_SLOTS order.
// A record with placeholder: true is a locally made stand-in, not a photo: the app draws it only in
// the dev mode (?test=1) and never credits it, and test/patch-sources.test.js fails on master while
// one is left. Each record's mask says how the water mask in its file's alpha was made (#351,
// tools/water-mask.mjs): 0 photo water, 255 photo land; method 'none': no alpha, all land.

/** @typedef {import('../../types/contracts.js').PatchRecord} PatchRecord */

/** @type {readonly PatchRecord[]} */
const RECORDS = ${JSON.stringify(records, null, 2)};

export const PATCH_SOURCES = Object.freeze(RECORDS);
`;
}

// ---- the browser part ---------------------------------------------------------------------

/**
 * What the page draws: a crop of an input image, or a placeholder.
 * @typedef {{ kind: 'crop'; dataBase64: string; mime: string; rect: { sx: number; sy: number; sw: number; sh: number } } | { kind: 'placeholder'; label: string }} Drawing
 */

/**
 * Runs in the page: draws `d` on a 256² canvas and encodes WebP at the best quality that fits.
 * @param {{ d: Drawing; size: number; maxBytes: number }} arg
 * @returns {Promise<{ base64: string; quality: number; width: number; height: number }>}
 */
async function drawInPage({ d, size, maxBytes }) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (d.kind === 'crop') {
    const bin = atob(d.dataBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    /** @type {CanvasImageSource} */
    let src = await createImageBitmap(new Blob([bytes], { type: d.mime }));
    let { sx, sy, sw, sh } = d.rect;
    // Halve in steps until within 2x of the target, so a large crop (NAIP: about 3,300 px) does not alias.
    while (sw > 2 * size || sh > 2 * size) {
      const step = document.createElement('canvas');
      step.width = Math.max(size, Math.ceil(sw / 2));
      step.height = Math.max(size, Math.ceil(sh / 2));
      const sctx = /** @type {CanvasRenderingContext2D} */ (step.getContext('2d'));
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(src, sx, sy, sw, sh, 0, 0, step.width, step.height);
      src = step;
      sx = 0; sy = 0; sw = step.width; sh = step.height;
    }
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, size, size);
  } else {
    ctx.fillStyle = '#8a8f86';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#d23cc8';
    ctx.lineWidth = 14;
    for (let k = -size; k < 2 * size; k += 48) {
      ctx.beginPath();
      ctx.moveTo(k, 0);
      ctx.lineTo(k + size, size);
      ctx.stroke();
    }
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#fff';
    for (const [text, y] of /** @type {const} */ ([['PLACEHOLDER', size / 2 - 20], [d.label, size / 2 + 20]])) {
      ctx.strokeText(text, size / 2, y);
      ctx.fillText(text, size / 2, y);
    }
  }
  for (let q = 90; q >= 30; q -= 5) {
    const blob = await new Promise((res) => { canvas.toBlob(res, 'image/webp', q / 100); });
    if (!(blob instanceof Blob) || blob.type !== 'image/webp') throw new Error('this browser cannot encode WebP');
    if (blob.size > maxBytes) continue;
    const check = await createImageBitmap(blob);
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (const b of buf) bin += String.fromCharCode(b);
    return { base64: btoa(bin), quality: q / 100, width: check.width, height: check.height };
  }
  throw new Error(`no WebP quality down to 0.30 fits ${maxBytes} bytes`);
}

/**
 * Draws each drawing in headless Chromium and returns its WebP bytes, checked to decode as 256 x 256 and to fit 20 KB.
 * @param {readonly Drawing[]} drawings
 * @returns {Promise<{ bytes: Buffer; quality: number }[]>}
 */
async function encodeAll(drawings) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!DOCTYPE html><title>bake</title>');
    /** @type {{ bytes: Buffer; quality: number }[]} */
    const out = [];
    for (const d of drawings) {
      const r = await page.evaluate(drawInPage, { d, size: SIZE, maxBytes: MAX_BYTES });
      if (r.width !== SIZE || r.height !== SIZE) throw new Error(`bake-patches: the WebP decodes as ${r.width} x ${r.height}, not ${SIZE} x ${SIZE}`);
      const bytes = Buffer.from(r.base64, 'base64');
      if (bytes.length > MAX_BYTES) throw new Error(`bake-patches: ${bytes.length} bytes, over ${MAX_BYTES}`);
      out.push({ bytes, quality: r.quality });
    }
    return out;
  } finally {
    await browser.close();
  }
}

// ---- the water mask (#351) ------------------------------------------------------------------

/**
 * Runs in the page: decodes a WebP and returns its RGBA pixels (row 0 the top edge), base64.
 * @param {{ b64: string }} arg
 * @returns {Promise<{ width: number; height: number; rgba: string }>}
 */
async function pixelsInPage({ b64 }) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
  ctx.drawImage(bmp, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  let out = '';
  for (let i = 0; i < data.length; i += 8192) out += String.fromCharCode(...data.subarray(i, i + 8192));
  return { width: c.width, height: c.height, rgba: btoa(out) };
}

/**
 * Runs in the page: encodes a size² RGBA image (base64) as WebP, for its alpha chunk only.
 * @param {{ rgba: string; size: number }} arg
 * @returns {Promise<string>} the WebP's bytes, base64
 */
async function alphaWebpInPage({ rgba, size }) {
  const bin = atob(rgba);
  const img = new ImageData(size, size);
  for (let i = 0; i < bin.length; i++) img.data[i] = bin.charCodeAt(i);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).putImageData(img, 0, 0);
  const blob = await new Promise((res) => { c.toBlob(res, 'image/webp', 0.9); });
  if (!(blob instanceof Blob) || blob.type !== 'image/webp') throw new Error('this browser cannot encode WebP');
  const buf = new Uint8Array(await blob.arrayBuffer());
  let out = '';
  for (let i = 0; i < buf.length; i += 8192) out += String.fromCharCode(...buf.subarray(i, i + 8192));
  return btoa(out);
}

/**
 * Writes the water mask of each patch into its file: decodes the patch's colour (any alpha it
 * already has taken out first, so a rerun starts from the same pixels), works out the mask with
 * its settings, has the browser encode it as a WebP alpha chunk, splices that chunk in, and checks
 * the result decodes with exactly that alpha and the same colour on its land.
 * @param {readonly { id: LandmarkId; bytes: Uint8Array }[]} patches
 * @returns {Promise<{ bytes: Uint8Array; mask: PatchMask }[]>}
 */
async function maskAll(patches) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!DOCTYPE html><title>mask</title>');
    const pixels = async (/** @type {Uint8Array} */ file) => {
      const r = await page.evaluate(pixelsInPage, { b64: Buffer.from(file).toString('base64') });
      if (r.width !== SIZE || r.height !== SIZE) throw new Error(`bake-patches: the patch decodes as ${r.width} x ${r.height}, not ${SIZE} x ${SIZE}`);
      return new Uint8Array(Buffer.from(r.rgba, 'base64'));
    };
    /** @type {{ bytes: Uint8Array; mask: PatchMask }[]} */
    const out = [];
    for (const { id, bytes } of patches) {
      const colour = withoutAlpha(bytes);
      const spec = MASK_SPECS[id];
      if (spec.method === 'none') {
        out.push({ bytes: colour, mask: { method: 'none', waterShare: 0 } });
        continue;
      }
      const rgba = await pixels(colour);
      const alpha = waterMask(rgba, SIZE, spec);
      const withMask = Uint8Array.from(rgba);
      for (let i = 0; i < alpha.length; i++) withMask[i * 4 + 3] = alpha[i] ?? 255;
      const helper = Buffer.from(await page.evaluate(alphaWebpInPage, { rgba: Buffer.from(withMask).toString('base64'), size: SIZE }), 'base64');
      const alph = webpChunks(helper).find((c) => c.fourcc === 'ALPH');
      if (!alph) throw new Error(`bake-patches: ${id}: the browser's WebP has no alpha chunk`);
      const file = withAlpha(colour, alph.data);
      const back = await pixels(file);
      for (let i = 0; i < alpha.length; i++) {
        if (back[i * 4 + 3] !== alpha[i]) throw new Error(`bake-patches: ${id}: pixel ${i} decodes with alpha ${back[i * 4 + 3]}, not the mask's ${alpha[i]}`);
        if (alpha[i] === 255 && [0, 1, 2].some((c) => back[i * 4 + c] !== rgba[i * 4 + c])) throw new Error(`bake-patches: ${id}: pixel ${i}'s colour changed`);
      }
      if (file.length > MAX_BYTES) throw new Error(`bake-patches: ${id}: ${file.length} bytes with its mask, over ${MAX_BYTES}`);
      out.push({ bytes: file, mask: { method: spec.method, params: spec.params, waterShare: waterShare(alpha) } });
    }
    return out;
  } finally {
    await browser.close();
  }
}

// ---- the command line ---------------------------------------------------------------------

/**
 * @param {string} path
 * @returns {string}
 */
function mimeOf(path) {
  if (/\.png$/i.test(path)) return 'image/png';
  if (/\.jpe?g$/i.test(path)) return 'image/jpeg';
  if (/\.webp$/i.test(path)) return 'image/webp';
  throw new Error(`bake-patches: ${path}: the input must be a PNG, JPEG or WebP (warp a GeoTIFF to one first)`);
}

/**
 * The input image's pixel size, as the browser decodes it.
 * @param {Buffer} data
 * @param {string} mime
 * @returns {Promise<{ width: number; height: number }>}
 */
async function imageSize(data, mime) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<!DOCTYPE html><title>size</title>');
    return await page.evaluate(async ({ b64, type }) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([bytes], { type }));
      return { width: bmp.width, height: bmp.height };
    }, { b64: data.toString('base64'), type: mime });
  } finally {
    await browser.close();
  }
}

async function main() {
  const { PATCH_SLOTS } = await import('../js/world/ground-layout.js');
  const manifestPath = join(ROOT, 'js/world/patch-sources.js');
  /** @type {Map<LandmarkId, PatchRecord>} */
  const records = new Map();
  if (existsSync(manifestPath)) {
    const { PATCH_SOURCES } = /** @type {{ PATCH_SOURCES: readonly PatchRecord[] }} */ (await import(pathToFileURL(manifestPath).href));
    for (const r of PATCH_SOURCES) records.set(r.landmarkId, r);
  }
  const slotOf = (/** @type {string} */ id) => {
    const s = PATCH_SLOTS.find((p) => p.landmarkId === id);
    if (!s) throw new Error(`bake-patches: "${id}" is not a landmark with a patch slot (${PATCH_SLOTS.map((p) => p.landmarkId).join(', ')})`);
    return s;
  };
  const worldOf = (/** @type {import('../types/contracts.js').PatchSlot} */ s) => ({ x0: s.x - s.halfSize, z0: s.z - s.halfSize, x1: s.x + s.halfSize, z1: s.z + s.halfSize });
  const args = process.argv.slice(2);
  if (args.length === 0) throw new Error('usage: node tools/bake-patches.mjs <job.json>... | --placeholders | --mask');
  if (args[0] === '--mask') {
    const real = PATCH_SLOTS.flatMap((s) => { const r = records.get(s.landmarkId); return r && !r.placeholder ? [r] : []; });
    const masked = await maskAll(real.map((r) => ({ id: r.landmarkId, bytes: readFileSync(join(ROOT, r.src)) })));
    for (const [i, r] of real.entries()) {
      const m = masked[i];
      if (!m) throw new Error('bake-patches: missing output');
      writeFileSync(join(ROOT, r.src), m.bytes);
      records.set(r.landmarkId, { ...r, mask: m.mask });
      console.log(`${r.landmarkId}: ${m.bytes.length} bytes, mask ${m.mask.method}, ${m.mask.waterShare}% water`);
    }
    const ordered = PATCH_SLOTS.map((s) => records.get(s.landmarkId)).filter((r) => r !== undefined);
    writeFileSync(manifestPath, sourcesModule(ordered));
    console.log(`wrote ${manifestPath.slice(ROOT.length + 1)} (${ordered.length} records)`);
    return;
  }

  /** @type {{ id: LandmarkId; drawing: Drawing; record: (mask: PatchMask) => PatchRecord }[]} */
  const work = [];
  if (args[0] === '--placeholders') {
    for (const s of PATCH_SLOTS) {
      if (records.get(s.landmarkId)?.placeholder === false) continue; // never replace a real patch
      work.push({
        id: s.landmarkId, drawing: { kind: 'placeholder', label: s.landmarkId },
        record: (mask) => ({ landmarkId: s.landmarkId, src: `assets/patches/${s.landmarkId}.webp`, placeholder: true, world: worldOf(s), source: null, mask }),
      });
    }
  } else {
    for (const jobPath of args) {
      const job = /** @type {Job} */ (JSON.parse(readFileSync(jobPath, 'utf8')));
      const slot = slotOf(job.landmarkId);
      checkSource(job.source, job.landmarkId);
      if (!termsFresh(job.source.termsCheckedOn, new Date())) {
        throw new Error(`bake-patches: ${job.landmarkId}: the terms were checked on ${job.source.termsCheckedOn}, over ${TERMS_MAX_AGE_DAYS} days ago (or in the future): check ${job.source.termsUrl} again`);
      }
      const input = resolve(dirname(jobPath), job.input);
      const mime = mimeOf(input);
      const data = readFileSync(input);
      const { width, height } = await imageSize(data, mime);
      const crop = cropBounds(job.centre, slot.halfSize);
      const rect = cropRect(job.inputBounds, crop, width, height);
      const source = { ...job.source, bounds: crop };
      work.push({
        id: job.landmarkId, drawing: { kind: 'crop', dataBase64: data.toString('base64'), mime, rect },
        record: (mask) => ({ landmarkId: job.landmarkId, src: `assets/patches/${job.landmarkId}.webp`, placeholder: false, world: worldOf(slot), source, mask }),
      });
    }
  }
  const encoded = await encodeAll(work.map((w) => w.drawing));
  // A placeholder is no photo: it gets no mask. A real patch gets its water mask (MASK_SPECS).
  const real = work.flatMap((w, i) => (w.drawing.kind === 'crop' ? [{ id: w.id, bytes: /** @type {{ bytes: Buffer }} */ (encoded[i]).bytes }] : []));
  const masked = await maskAll(real);
  mkdirSync(join(ROOT, 'assets/patches'), { recursive: true });
  for (const [i, w] of work.entries()) {
    const e = encoded[i];
    if (!e) throw new Error('bake-patches: missing output');
    const m = w.drawing.kind === 'crop' ? masked[real.findIndex((r) => r.id === w.id)] : { bytes: e.bytes, mask: /** @type {PatchMask} */ ({ method: 'none', waterShare: 0 }) };
    if (!m) throw new Error('bake-patches: missing mask');
    writeFileSync(join(ROOT, 'assets/patches', `${w.id}.webp`), m.bytes);
    records.set(w.id, w.record(m.mask));
    console.log(`${w.id}: ${m.bytes.length} bytes, WebP quality ${e.quality.toFixed(2)}, mask ${m.mask.method} (${m.mask.waterShare}% water)${w.drawing.kind === 'placeholder' ? ' (PLACEHOLDER)' : ''}`);
  }
  const ordered = PATCH_SLOTS.map((s) => records.get(s.landmarkId)).filter((r) => r !== undefined);
  writeFileSync(manifestPath, sourcesModule(ordered));
  console.log(`wrote ${manifestPath.slice(ROOT.length + 1)} (${ordered.length} records, ${ordered.filter((r) => r.placeholder).length} placeholders)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
