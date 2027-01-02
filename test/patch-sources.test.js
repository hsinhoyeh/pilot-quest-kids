// The patch sources manifest (#55): js/world/patch-sources.js, written by tools/bake-patches.mjs,
// records for every landmark patch where it came from. Checked here against the owner's decision of
// 2027-01-02 (docs/product/map-look.md, Decided), written as literals: the four allowed sources and
// their credit lines. Also: the README names every real source, and the release guard: a
// placeholder patch must not reach users (a run on master, which deploys to Pages, fails).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PATCH_SOURCES } from '../js/world/patch-sources.js';
import { PATCH_SLOTS } from '../js/world/ground-layout.js';
import { ROOT } from './support/scan.js';

/** The allowed licences, each with the credit line its terms ask for (the owner's list, 2027-01-02). */
const ALLOWED = {
  'copernicus-sentinel': /^Contains modified Copernicus Sentinel data (\d{4})$/,
  'usgs-landsat-public-domain': /^Landsat [89] image courtesy of the U\.S\. Geological Survey$/,
  'usda-naip-public-domain': /^NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center$/,
  'eox-s2cloudless-2016-cc-by-4.0': /^Sentinel-2 cloudless 2016 - https:\/\/s2maps\.eu by EOX IT Services GmbH \(Contains modified Copernicus Sentinel data 2016\), CC BY 4\.0$/,
};

test('manifest: one record per patch slot, in PATCH_SLOTS order, each pointing at its own WebP file', () => {
  assert.deepEqual(PATCH_SOURCES.map((r) => r.landmarkId), PATCH_SLOTS.map((s) => s.landmarkId));
  for (const r of PATCH_SOURCES) {
    assert.equal(r.src, `assets/patches/${r.landmarkId}.webp`);
    assert.ok(existsSync(join(ROOT, r.src)), `${r.src} exists`);
  }
});

test('manifest: each record maps its image onto its landmark\'s 2 km slot, north up', () => {
  for (const [i, r] of PATCH_SOURCES.entries()) {
    const s = PATCH_SLOTS[i];
    assert.ok(s);
    assert.deepEqual(r.world, { x0: s.x - 1000, z0: s.z - 1000, x1: s.x + 1000, z1: s.z + 1000 }, r.landmarkId);
  }
});

test('manifest: a real patch names its provider, product, scene, date, cloud cover, an allowed licence with its credit line, URLs and its crop', () => {
  for (const r of PATCH_SOURCES.filter((p) => !p.placeholder)) {
    const s = r.source;
    assert.ok(s, `${r.landmarkId}: a real patch has a source`);
    for (const k of /** @type {const} */ (['provider', 'product', 'sceneId'])) assert.ok(s[k].trim().length > 0, `${r.landmarkId}: ${k}`);
    assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/, `${r.landmarkId}: acquisition date`);
    assert.ok(typeof s.cloudCover === 'number' && s.cloudCover >= 0 && s.cloudCover <= 100, `${r.landmarkId}: cloud cover is a percentage`);
    assert.match(s.termsCheckedOn, /^\d{4}-\d{2}-\d{2}$/, `${r.landmarkId}: terms checked on`);
    assert.match(s.url, /^https:\/\//, `${r.landmarkId}: url`);
    assert.match(s.termsUrl, /^https:\/\//, `${r.landmarkId}: terms url`);
    assert.ok(Object.hasOwn(ALLOWED, s.licence), `${r.landmarkId}: licence ${s.licence} is one the owner allowed`);
    const m = s.attribution.match(ALLOWED[s.licence]);
    assert.ok(m, `${r.landmarkId}: credit line "${s.attribution}" is the one ${s.licence} asks for`);
    if (s.licence === 'copernicus-sentinel') assert.equal(m[1], s.date.slice(0, 4), `${r.landmarkId}: the credit's year is the acquisition year`);
    if (s.licence === 'usda-naip-public-domain') assert.equal(r.landmarkId, 'liberty', 'NAIP only for the Statue of Liberty (United States only)');
    if (s.licence === 'eox-s2cloudless-2016-cc-by-4.0') assert.match(s.date, /^2016-/, 'EOX cloudless only in its 2016 mosaic');
    const b = s.bounds;
    assert.ok(b.west < b.east && b.south < b.north, `${r.landmarkId}: crop bounds`);
    assert.ok(b.west >= -180 && b.east <= 180 && b.south >= -90 && b.north <= 90, `${r.landmarkId}: crop in range`);
    // About 2 km north to south: 1 degree of latitude is 110.6 to 111.7 km.
    const km = (b.north - b.south) * 111.1;
    assert.ok(km > 1.9 && km < 2.1, `${r.landmarkId}: crop is ${km.toFixed(2)} km north to south`);
  }
});

test('manifest: a placeholder has no source and is marked as one', () => {
  for (const r of PATCH_SOURCES.filter((p) => p.placeholder)) assert.equal(r.source, null, r.landmarkId);
  for (const r of PATCH_SOURCES.filter((p) => !p.placeholder)) assert.notEqual(r.source, null, r.landmarkId);
});

test('README: the ground photos section names every real source\'s credit line, and says so while placeholders remain', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const start = readme.indexOf('\n## Ground photos');
  assert.ok(start >= 0, 'README has a "Ground photos" section');
  const next = readme.indexOf('\n## ', start + 1);
  const section = readme.slice(start, next < 0 ? undefined : next);
  for (const r of PATCH_SOURCES) if (r.source) assert.ok(section.includes(r.source.attribution), `README credits ${r.landmarkId}`);
  const placeholders = PATCH_SOURCES.filter((p) => p.placeholder).map((p) => p.landmarkId);
  if (placeholders.length > 0) {
    assert.match(section, /placeholder/i, 'README says placeholders remain');
    for (const id of placeholders) assert.ok(section.includes(`\`${id}\``), `README lists ${id} as a placeholder`);
  } else {
    assert.doesNotMatch(section, /placeholder/i, 'no placeholder talk once every patch is real');
  }
});

// The release guard. Every push to master deploys to Pages (deploy.yml runs this suite first), so
// master is the release build. compose.yaml passes the runner's GITHUB_REF into the check service.
// On a pull request or a local run this test is skipped, and says so.
const onMaster = process.env['GITHUB_REF'] === 'refs/heads/master';
test('release guard: no placeholder patch ships from master', { skip: onMaster ? false : `GITHUB_REF is "${process.env['GITHUB_REF'] ?? ''}", not refs/heads/master` }, () => {
  const left = PATCH_SOURCES.filter((p) => p.placeholder).map((p) => p.landmarkId);
  assert.deepEqual(left, [], `placeholder patches would ship: ${left.join(', ')}; bake the real imagery first (tools/bake-patches.mjs)`);
});

test('release guard: compose passes GITHUB_REF into the check service, so the guard above runs on master', () => {
  const compose = readFileSync(join(ROOT, 'compose.yaml'), 'utf8');
  const check = compose.slice(compose.indexOf('\n  check:'), compose.indexOf('\n  serve:'));
  assert.match(check, /\n {4}environment:\n(?: {6}.*\n)* {6}GITHUB_REF: \$\{GITHUB_REF:-\}\n/);
});
