// The bake tool's pure parts (#55, tools/bake-patches.mjs): the licence gate, the 2 km crop in
// degrees, the crop in the input's pixels, and the manifest module it writes. The browser work
// (decode, resample, WebP encode) is exercised by running the tool (the placeholders were made by
// it). Oracles: the owner's allowed list (2027-01-02) as literals; WGS84 degree lengths from
// published tables (1 degree of latitude: 110,574 m at the equator, 111,132 m at 45, 111,412 m at
// 60; of longitude: 111,320 m, 78,847 m, 55,800 m).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { checkSource, cropBounds, cropRect, sourcesModule, termsFresh } from '../tools/bake-patches.mjs';

/** @typedef {import('../types/contracts.js').PatchSource} PatchSource */

/** @returns {PatchSource} */
function sentinel() {
  return {
    provider: 'Copernicus Sentinel-2 (ESA), via Earth Search on AWS Open Data', product: 'sentinel-2-l2a', sceneId: 'S2B_31UDQ_20240612_0_L2A',
    date: '2024-06-12', cloudCover: 0.4, licence: 'copernicus-sentinel', attribution: 'Contains modified Copernicus Sentinel data 2024',
    url: 'https://example.test/TCI.tif', termsUrl: 'https://example.test/terms', termsCheckedOn: '2027-01-05',
    bounds: { west: 2.28, south: 48.85, east: 2.31, north: 48.87 },
  };
}

test('licence gate: accepts each of the four allowed sources with its credit line', () => {
  assert.doesNotThrow(() => checkSource(sentinel(), 'eiffel'));
  assert.doesNotThrow(() => checkSource({ ...sentinel(), provider: 'USGS Landsat 9', product: 'landsat-c2-l2', licence: 'usgs-landsat-public-domain', attribution: 'Landsat 9 image courtesy of the U.S. Geological Survey' }, 'eiffel'));
  assert.doesNotThrow(() => checkSource({ ...sentinel(), provider: 'USDA NAIP', product: 'naip', licence: 'usda-naip-public-domain', attribution: 'NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center' }, 'liberty'));
  assert.doesNotThrow(() => checkSource({
    ...sentinel(), provider: 'EOX IT Services GmbH', product: 's2cloudless-2016', date: '2016-12-31', licence: 'eox-s2cloudless-2016-cc-by-4.0',
    attribution: 'Sentinel-2 cloudless 2016 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0',
  }, 'eiffel'));
});

test('licence gate: refuses any other licence, a wrong credit line, NAIP outside the Statue of Liberty, EOX outside 2016', () => {
  const refuse = (/** @type {object} */ change, /** @type {import('../types/contracts.js').LandmarkId} */ id, /** @type {RegExp} */ why) =>
    assert.throws(() => checkSource(/** @type {PatchSource} */ ({ ...sentinel(), ...change }), id), why);
  refuse({ licence: 'cc-by-nc-sa-4.0' }, 'eiffel', /licence "cc-by-nc-sa-4.0" is not allowed/);
  refuse({ licence: 'google-earth' }, 'eiffel', /not allowed/);
  refuse({ attribution: 'Copernicus' }, 'eiffel', /credit line/);
  refuse({ attribution: 'Contains modified Copernicus Sentinel data 2023' }, 'eiffel', /year/);
  refuse({ licence: 'usda-naip-public-domain', attribution: 'NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center' }, 'eiffel', /NAIP.*liberty/);
  refuse({
    product: 's2cloudless-2020', date: '2020-12-31', licence: 'eox-s2cloudless-2016-cc-by-4.0',
    attribution: 'Sentinel-2 cloudless 2016 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0',
  }, 'eiffel', /2016/);
  refuse({ url: 'http://example.test/x' }, 'eiffel', /url/);
  refuse({ termsCheckedOn: '' }, 'eiffel', /terms/);
  refuse({ date: '12/06/2024' }, 'eiffel', /date/);
  refuse({ sceneId: ' ' }, 'eiffel', /sceneId/);
  refuse({ cloudCover: 120 }, 'eiffel', /cloud cover/);
  refuse({ cloudCover: undefined }, 'eiffel', /cloud cover/);
});

test('terms check: at most 30 days old on the day of the bake, never in the future', () => {
  const today = new Date(Date.UTC(2027, 0, 20, 15, 0));
  assert.equal(termsFresh('2027-01-20', today), true, 'checked today');
  assert.equal(termsFresh('2026-12-21', today), true, '30 days ago');
  assert.equal(termsFresh('2026-12-20', today), false, '31 days ago');
  assert.equal(termsFresh('2027-01-21', today), false, 'tomorrow');
  assert.equal(termsFresh('', today), false, 'no date');
});

test('crop: a 2 km square round the centre, in degrees (WGS84 degree lengths)', () => {
  const near = (/** @type {number} */ got, /** @type {number} */ want, /** @type {string} */ what) =>
    assert.ok(Math.abs(got - want) / want < 0.002, `${what}: ${got} vs ${want}`);
  for (const [lat, mLat, mLon] of /** @type {[number, number, number][]} */ ([[0, 110574, 111320], [45, 111132, 78847], [60, 111412, 55800], [-45, 111132, 78847]])) {
    const b = cropBounds({ lon: 10, lat }, 1000);
    near(b.north - b.south, 2000 / mLat, `lat span at ${lat}`);
    near(b.east - b.west, 2000 / mLon, `lon span at ${lat}`);
    near((b.north + b.south) / 2 - lat + 1, 1, `centred on ${lat}`);
    near((b.east + b.west) / 2, 10, 'centred on lon 10');
  }
});

test('crop in pixels: the crop bounds mapped linearly into the input image (row 0 is the north edge)', () => {
  const input = { west: 0, south: 0, east: 0.1, north: 0.05 };
  assert.deepEqual(cropRect(input, { west: 0.02, south: 0.01, east: 0.04, north: 0.03 }, 1000, 500), { sx: 200, sy: 200, sw: 200, sh: 200 });
  assert.deepEqual(cropRect(input, input, 1000, 500), { sx: 0, sy: 0, sw: 1000, sh: 500 });
  assert.throws(() => cropRect(input, { west: -0.01, south: 0.01, east: 0.04, north: 0.03 }, 1000, 500), /outside the input/);
});

test('manifest module: valid JS exporting PATCH_SOURCES, frozen, with the records as given', async () => {
  /** @type {import('../types/contracts.js').PatchRecord[]} */
  const records = [
    { landmarkId: 'eiffel', src: 'assets/patches/eiffel.webp', placeholder: false, world: { x0: -5500, z0: 2500, x1: -3500, z1: 4500 }, source: sentinel(),
      mask: { method: 'colour-smooth-v1', params: { lumMin: 0, lumMax: 45, blueRed: 1, smoothMax: 8, minArea: 60, grow: 3, holeMax: 40 }, waterShare: 5 } },
    { landmarkId: 'fuji', src: 'assets/patches/fuji.webp', placeholder: true, world: { x0: 500, z0: -8000, x1: 2500, z1: -6000 }, source: null, mask: { method: 'none', waterShare: 0 } },
  ];
  const text = sourcesModule(records);
  assert.match(text, /^\/\/ patch-sources\.js/);
  assert.match(text, /written by tools\/bake-patches\.mjs/);
  const mod = await import(`data:text/javascript,${encodeURIComponent(text)}`);
  assert.deepEqual(mod.PATCH_SOURCES, records);
  assert.ok(Object.isFrozen(mod.PATCH_SOURCES));
});
