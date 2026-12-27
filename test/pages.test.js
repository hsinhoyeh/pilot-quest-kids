import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('index.html import map points "three" at a vendored file that exists', () => {
  const html = read('index.html');
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(m, 'import map present');
  const map = JSON.parse(m[1] ?? '{}');
  assert.equal(map.imports.three, './vendor/three/three.module.min.js');
  assert.ok(existsSync(new URL('../vendor/three/three.module.min.js', import.meta.url)));
  assert.ok(existsSync(new URL('../vendor/three/LICENSE', import.meta.url)));
});

test('index.html makes no non-same-origin reference', () => {
  assert.doesNotMatch(read('index.html'), /(?:src|href)=["']?(?:https?:)?\/\//);
});

test('.nojekyll exists', () => {
  assert.ok(existsSync(new URL('../.nojekyll', import.meta.url)));
});

test('deploy.yml publishes only on push to master, after the check job, from a whitelist', () => {
  const y = read('.github/workflows/deploy.yml');
  assert.match(y, /on:\s*\n\s+push:\s*\n\s+branches: \[master\]/);
  assert.doesNotMatch(y, /pull_request/);
  assert.match(y, /needs: check/);
  assert.match(y, /cp -r index\.html/);
  assert.doesNotMatch(y, /cp -r \.\s/);
});

test('index.html loads the zhuyin stylesheet, and the file exists', () => {
  assert.match(read('index.html'), /<link rel="stylesheet" href="\.\/css\/zhuyin\.css">/);
  assert.match(read('css/zhuyin.css'), /\.zy-b/);
});
