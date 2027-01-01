// Payload budget (map look design, Test strategy §4; kid-pilot-sim.md: "≤ 400 KB gzipped in
// total"). Sums the gzipped size of every file the deploy copies into _site
// (.github/workflows/deploy.yml: index.html, .nojekyll, vendor, css, js, assets), each file
// gzipped on its own at zlib's default level. KB here is 1,024
// bytes, the unit the design's "today 304 KB" is measured in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { ROOT } from './support/scan.js';

const BUDGET = 400 * 1024;
/** The deploy whitelist, as deploy.yml copies it. */
const SHIPPED = ['index.html', '.nojekyll', 'vendor', 'css', 'js', 'assets'];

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

test('payload budget: every shipped file gzipped adds up to at most 400 KB', () => {
  const all = SHIPPED.filter((p) => existsSync(join(ROOT, p))).flatMap((p) => files(join(ROOT, p)));
  assert.ok(all.length > 50, `found the shipped files (${all.length})`);
  const total = all.reduce((sum, f) => sum + gzipSync(readFileSync(f)).length, 0);
  assert.ok(total <= BUDGET, `${(total / 1024).toFixed(1)} KB gzipped, budget ${BUDGET / 1024} KB`);
});
