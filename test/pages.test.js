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

test('test.yml has an e2e job that runs every spec in e2e/ through the compose e2e service', () => {
  const y = read('.github/workflows/test.yml');
  const e2e = y.slice(y.indexOf('\n  e2e:'));
  assert.ok(y.includes('\n  e2e:'), 'an e2e job');
  assert.match(e2e, /docker compose run --rm e2e\s*\n/, 'the compose e2e service, with no spec filter');
  assert.match(read('compose.yaml'), /command: npx playwright test\n/, 'the e2e service runs every spec');
  assert.match(read('playwright.config.js'), /testDir: 'e2e'/);
});

test('deploy.yml is gated on the whole test workflow, so both the check and the e2e jobs gate it', () => {
  const y = read('.github/workflows/deploy.yml');
  assert.match(y, /check:\s*\n\s+uses: \.\/\.github\/workflows\/test\.yml/);
  assert.match(y, /needs: check/);
  assert.match(read('.github/workflows/test.yml'), /workflow_call:/);
});

test('the Playwright image in the Dockerfile matches the pinned @playwright/test', () => {
  const pinned = JSON.parse(read('package.json')).devDependencies['@playwright/test'];
  assert.match(pinned, /^\d+\.\d+\.\d+$/, 'pinned to an exact version');
  assert.match(read('Dockerfile'), new RegExp(`FROM mcr\\.microsoft\\.com/playwright:v${pinned.replace(/\./g, '\\.')}-`));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.packages['node_modules/@playwright/test'].version, pinned, 'the lockfile resolves the same version');
});
