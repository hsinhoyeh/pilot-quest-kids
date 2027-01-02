// Payload budget (map look design, Test strategy §4; kid-pilot-sim.md: "≤ 400 KB gzipped in
// total"). Sums the gzipped size of every file the deploy copies into _site
// (.github/workflows/deploy.yml: index.html, .nojekyll, vendor, css, js, assets), each file
// gzipped on its own at zlib's default level. KB here is 1,024
// bytes, the unit the design's "today 304 KB" is measured in.
// One explicit exclusion: assets/patches, the landmark photo patches (#55). The owner decided on
// 2027-01-02 that they get their own tested budget (test/patch-budget.test.js: 8 patches, at most
// 20 KB each, 160 KB in total) and load after the start screen appears, so they are not part of the
// first load this budget guards. The 400 KB number is unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

import { ROOT } from './support/scan.js';

const BUDGET = 400 * 1024;
/** The deploy whitelist, as deploy.yml copies it. */
const SHIPPED = ['index.html', '.nojekyll', 'vendor', 'css', 'js', 'assets'];
/** Shipped but measured by the imagery budget instead (see the header). */
const EXCLUDED = [join(ROOT, 'assets', 'patches')];

/**
 * Every file under `p` (a file or a directory), recursively.
 * @param {string} p
 * @returns {string[]}
 */
function files(p) {
  if (!statSync(p).isDirectory()) return [p];
  return readdirSync(p).flatMap((n) => files(join(p, n)));
}

test('the whitelist deploy.yml copies is the one this test measures', () => {
  const deploy = readFileSync(join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  assert.match(deploy, /cp -r index\.html \.nojekyll vendor _site\//);
  assert.match(deploy, /for p in css js assets; do/);
});

test('payload budget: every shipped file except assets/patches (the imagery budget) gzipped adds up to at most 400 KB', () => {
  const all = SHIPPED.filter((p) => existsSync(join(ROOT, p))).flatMap((p) => files(join(ROOT, p)))
    .filter((f) => !EXCLUDED.some((dir) => f.startsWith(dir + sep)));
  assert.ok(all.length > 50, `found the shipped files (${all.length})`);
  const total = all.reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);
  assert.ok(total <= BUDGET, `${(total / 1024).toFixed(1)} KB gzipped, budget ${BUDGET / 1024} KB`);
});

test('payload budget: the one exclusion is assets/patches, and the imagery budget test measures it', () => {
  assert.deepEqual(EXCLUDED, [join(ROOT, 'assets', 'patches')]);
  assert.match(readFileSync(join(ROOT, 'test/patch-budget.test.js'), 'utf8'), /const DIR = join\(ROOT, 'assets\/patches'\);/);
});
