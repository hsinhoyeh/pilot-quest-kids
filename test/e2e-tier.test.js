// The e2e tier rule (#267): every browser test flies the low tier (the 1024² ground map) unless
// its link names a tier, and one test alone asks for the high tier (the 2048² map). CI renders
// in software (SwiftShader), where the high tier about doubles the e2e job.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { lowTierByDefault } from '../e2e/support/low-tier.js';

const specs = readdirSync(new URL('../e2e/', import.meta.url))
  .filter((f) => f.endsWith('.spec.js'))
  .map((name) => ({ name, text: readFileSync(new URL(`../e2e/${name}`, import.meta.url), 'utf8') }));

/** @param {string} href the page's URL before the script runs @returns {string} the URL after */
function run(href) {
  let url = new URL(href);
  lowTierByDefault({
    location: { get href() { return url.href; } },
    history: { state: null, replaceState: (_state, _title, next) => { url = new URL(next, url); } },
  });
  return url.href;
}

const CASES = [
  ['http://127.0.0.1:8123/', 'http://127.0.0.1:8123/?tier=low'],
  ['http://127.0.0.1:8123/?test=1&mode=free', 'http://127.0.0.1:8123/?test=1&mode=free&tier=low'],
  ['http://127.0.0.1:8123/?test=1&tier=high', 'http://127.0.0.1:8123/?test=1&tier=high'],
  ['http://127.0.0.1:8123/?tier=low', 'http://127.0.0.1:8123/?tier=low'],
  ['about:blank', 'about:blank'],
];
for (const [from, to] of CASES) {
  test(`lowTierByDefault: ${from} → ${to}`, () => assert.equal(run(String(from)), to));
}

test('every e2e spec takes test and expect from e2e/support/test.js, which applies the low tier', () => {
  assert.ok(specs.length >= 10, `${specs.length} specs found`);
  for (const { name, text } of specs) {
    assert.match(text, /^import \{[^}]*\btest\b[^}]*\} from '\.\/support\/test\.js';$/m, name);
    assert.doesNotMatch(text, /^import [^\n]*from '@playwright\/test';$/m, name);
  }
});

test('exactly one e2e link asks for the high tier (ground.spec.js), and no link builds its tier from a variable', () => {
  const high = specs.flatMap(({ name, text }) => (text.match(/tier=high/g) ?? []).map(() => name));
  assert.deepEqual(high, ['ground.spec.js']);
  for (const { name, text } of specs) assert.doesNotMatch(text, /tier=\$\{/, name);
});
