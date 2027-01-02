#!/usr/bin/env node
// fetch-sentinel-window.mjs — a build-machine helper for #55, never loaded by the app. It reads
// ONE small window round a landmark from a Sentinel-2 L2A true-colour file (TCI.tif, a
// cloud-optimised GeoTIFF in the public AWS Open Data bucket `sentinel-cogs`, read with no
// credentials). It uses HTTP range requests, so only the file header and the few 1024 x 1024
// internal tiles that cover the window are downloaded, not the whole 100 to 250 MB file. It then
// resamples the window onto a north-up lon/lat grid (bilinear, UTM to WGS84 by the standard
// transverse Mercator series) and writes a PNG that tools/bake-patches.mjs can take as its input.
// It does the same job as `gdalwarp -t_srs EPSG:4326 -te ... /vsicurl/<TCI.tif>` without needing
// GDAL. It handles only what these files use: little-endian TIFF, 8-bit RGB, chunky, tiled,
// Deflate with horizontal predictor, and a UTM WGS84 projection (EPSG 326xx / 327xx).
//
// Usage: node tools/fetch-sentinel-window.mjs <TCI.tif URL> <lat> <lon> <out.png> [halfSizeMetres=1100] [pixels=512]
// Prints a JSON line: the output's lon/lat bounds, the tiles read and the bytes downloaded.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

import { cropBounds } from './bake-patches.mjs';

/** More tiles than this for one window means something is off: stop rather than download more. */
const MAX_TILES = 6;

let downloaded = 0;

/**
 * Bytes [from, to] of `url`, by one HTTP range request.
 * @param {string} url
 * @param {number} from
 * @param {number} to inclusive
 * @returns {Promise<Buffer>}
 */
async function range(url, from, to) {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
  if (res.status !== 206) throw new Error(`fetch-sentinel-window: expected 206 Partial Content for bytes ${from}-${to}, got ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  downloaded += buf.length;
  return buf;
}

/**
 * @typedef {object} Cog
 * @property {number} width
 * @property {number} height
 * @property {number} tile
 * @property {number[]} offsets
 * @property {number[]} counts
 * @property {number} x0 the west edge, UTM metres
 * @property {number} y0 the north edge, UTM metres
 * @property {number} res metres per pixel
 * @property {number} epsg
 */

/**
 * Reads the first IFD (the full-resolution image) of a COG.
 * @param {string} url
 * @returns {Promise<Cog>}
 */
async function readCog(url) {
  let head = await range(url, 0, 65535);
  const need = async (/** @type {number} */ end) => {
    if (end > head.length) head = Buffer.concat([head, await range(url, head.length, end + 65535)]);
  };
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) throw new Error('fetch-sentinel-window: not a little-endian classic TIFF');
  const ifd = head.readUInt32LE(4);
  await need(ifd + 2 + 12 * 64);
  const n = head.readUInt16LE(ifd);
  /** @type {Map<number, number[]>} */
  const tags = new Map();
  const SIZE = /** @type {Record<number, number>} */ ({ 1: 1, 2: 1, 3: 2, 4: 4, 12: 8 });
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + 12 * i;
    const tag = head.readUInt16LE(e);
    const type = head.readUInt16LE(e + 2);
    const count = head.readUInt32LE(e + 4);
    const size = (SIZE[type] ?? 1) * count;
    const at = size <= 4 ? e + 8 : head.readUInt32LE(e + 8);
    if (type === 2 || type === 1) continue; // text and bytes: not needed
    await need(at + size);
    /** @type {number[]} */
    const values = [];
    for (let k = 0; k < count; k++) {
      if (type === 3) values.push(head.readUInt16LE(at + 2 * k));
      else if (type === 4) values.push(head.readUInt32LE(at + 4 * k));
      else if (type === 12) values.push(head.readDoubleLE(at + 8 * k));
    }
    tags.set(tag, values);
  }
  const one = (/** @type {number} */ t) => {
    const v = tags.get(t)?.[0];
    if (v === undefined) throw new Error(`fetch-sentinel-window: TIFF tag ${t} missing`);
    return v;
  };
  const expect = (/** @type {number} */ t, /** @type {number} */ want, /** @type {string} */ what) => {
    if (one(t) !== want) throw new Error(`fetch-sentinel-window: ${what} is ${one(t)}, only ${want} is handled`);
  };
  expect(259, 8, 'compression');
  expect(317, 2, 'predictor');
  expect(277, 3, 'samples per pixel');
  expect(284, 1, 'planar configuration');
  expect(258, 8, 'bits per sample');
  const tile = one(322);
  if (one(323) !== tile) throw new Error('fetch-sentinel-window: tiles are not square');
  const scale = tags.get(33550) ?? [];
  const tie = tags.get(33922) ?? [];
  const keys = tags.get(34735) ?? [];
  let epsg = 0;
  for (let k = 4; k + 3 < keys.length; k += 4) if (keys[k] === 3072) epsg = keys[k + 3] ?? 0; // ProjectedCSTypeGeoKey
  if (!(epsg > 32600 && epsg <= 32660) && !(epsg > 32700 && epsg <= 32760)) throw new Error(`fetch-sentinel-window: EPSG ${epsg} is not a WGS84 UTM zone`);
  const res = scale[0] ?? 0;
  if (res <= 0 || scale[1] !== res || tie[0] !== 0 || tie[1] !== 0) throw new Error('fetch-sentinel-window: unexpected georeferencing');
  return {
    width: one(256), height: one(257), tile, offsets: tags.get(324) ?? [], counts: tags.get(325) ?? [],
    x0: tie[3] ?? 0, y0: tie[4] ?? 0, res, epsg,
  };
}

/**
 * WGS84 lat/lon to UTM easting and northing in `zone` (the Snyder series; cm-level near the landmarks).
 * @param {number} lat degrees
 * @param {number} lon degrees
 * @param {number} zone 1..60
 * @param {boolean} south
 * @returns {[number, number]}
 */
export function toUtm(lat, lon, zone, south) {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const lam = ((lon - (zone * 6 - 183)) * Math.PI) / 180;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const N = a / Math.sqrt(1 - e2 * sin * sin);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * cos * cos;
  const A = cos * lam;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M = a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi)
    + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi));
  const E = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  let Nn = k0 * (M + N * Math.tan(phi) * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));
  if (south) Nn += 10000000;
  return [E, Nn];
}

/** @type {Uint32Array} */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/**
 * @param {Buffer} buf
 * @returns {number}
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC[(c ^ b) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * An 8-bit RGB PNG.
 * @param {Uint8Array} rgb width x height x 3, top row first
 * @param {number} width
 * @param {number} height
 * @returns {Buffer}
 */
function png(rgb, width, height) {
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let r = 0; r < height; r++) raw.set(rgb.subarray(r * width * 3, (r + 1) * width * 3), r * (width * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function main() {
  const [url, latS, lonS, out, halfS = '1100', pxS = '512'] = process.argv.slice(2);
  if (!url || !latS || !lonS || !out) throw new Error('usage: node tools/fetch-sentinel-window.mjs <TCI.tif URL> <lat> <lon> <out.png> [halfSizeMetres] [pixels]');
  if (!/^https:\/\/sentinel-cogs\.s3\.us-west-2\.amazonaws\.com\/sentinel-s2-l2a-cogs\/.+\/TCI\.tif$/.test(url)) throw new Error('fetch-sentinel-window: only TCI.tif files of the public sentinel-cogs bucket');
  const lat = Number(latS);
  const lon = Number(lonS);
  const px = Number(pxS);
  const bounds = cropBounds({ lon, lat }, Number(halfS));
  const cog = await readCog(url);
  const zone = cog.epsg % 100;
  const south = cog.epsg > 32700;
  // Every output pixel's source position (raster column and row, pixel centres at +0.5).
  const pos = new Float64Array(px * px * 2);
  let c0 = Infinity; let c1 = -Infinity; let r0 = Infinity; let r1 = -Infinity;
  for (let r = 0; r < px; r++) {
    const la = bounds.north - ((r + 0.5) / px) * (bounds.north - bounds.south);
    for (let c = 0; c < px; c++) {
      const lo = bounds.west + ((c + 0.5) / px) * (bounds.east - bounds.west);
      const [E, N] = toUtm(la, lo, zone, south);
      const col = (E - cog.x0) / cog.res - 0.5;
      const row = (cog.y0 - N) / cog.res - 0.5;
      pos[2 * (r * px + c)] = col;
      pos[2 * (r * px + c) + 1] = row;
      c0 = Math.min(c0, col); c1 = Math.max(c1, col); r0 = Math.min(r0, row); r1 = Math.max(r1, row);
    }
  }
  if (c0 < 0 || r0 < 0 || c1 + 1 >= cog.width || r1 + 1 >= cog.height) throw new Error('fetch-sentinel-window: the window is not inside this tile');
  const across = Math.ceil(cog.width / cog.tile);
  /** @type {Map<number, Uint8Array>} */
  const tiles = new Map();
  const ids = [];
  for (let ty = Math.floor(r0 / cog.tile); ty <= Math.floor((r1 + 1) / cog.tile); ty++) {
    for (let tx = Math.floor(c0 / cog.tile); tx <= Math.floor((c1 + 1) / cog.tile); tx++) ids.push(ty * across + tx);
  }
  if (ids.length > MAX_TILES) throw new Error(`fetch-sentinel-window: the window needs ${ids.length} tiles, over ${MAX_TILES}: stopping`);
  for (const id of ids) {
    const off = cog.offsets[id];
    const count = cog.counts[id];
    if (off === undefined || count === undefined) throw new Error(`fetch-sentinel-window: no tile ${id}`);
    const data = inflateSync(await range(url, off, off + count - 1));
    const t = cog.tile;
    if (data.length !== t * t * 3) throw new Error(`fetch-sentinel-window: tile ${id} inflates to ${data.length} bytes`);
    for (let y = 0; y < t; y++) { // undo the horizontal predictor, per sample
      const row = y * t * 3;
      for (let i = 3; i < t * 3; i++) data[row + i] = ((data[row + i] ?? 0) + (data[row + i - 3] ?? 0)) & 255;
    }
    tiles.set(id, data);
  }
  const at = (/** @type {number} */ col, /** @type {number} */ row, /** @type {number} */ ch) => {
    const t = cog.tile;
    const tile = tiles.get(Math.floor(row / t) * across + Math.floor(col / t));
    return tile?.[((row % t) * t + (col % t)) * 3 + ch] ?? 0;
  };
  const rgb = new Uint8Array(px * px * 3);
  for (let i = 0; i < px * px; i++) {
    const col = pos[2 * i] ?? 0;
    const row = pos[2 * i + 1] ?? 0;
    const cx = Math.floor(col); const ry = Math.floor(row);
    const fx = col - cx; const fy = row - ry;
    for (let ch = 0; ch < 3; ch++) {
      const v = (1 - fy) * ((1 - fx) * at(cx, ry, ch) + fx * at(cx + 1, ry, ch)) + fy * ((1 - fx) * at(cx, ry + 1, ch) + fx * at(cx + 1, ry + 1, ch));
      rgb[i * 3 + ch] = Math.round(v);
    }
  }
  writeFileSync(out, png(rgb, px, px));
  console.log(JSON.stringify({ out, bounds, epsg: cog.epsg, tiles: ids, bytesDownloaded: downloaded }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
