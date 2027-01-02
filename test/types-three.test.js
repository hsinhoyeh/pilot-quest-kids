// The design pins the three.js types to the vendored release (#26): newer types would let
// tsc accept an API that the shipped build does not have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('@types/three is pinned to the vendored three.js minor release, in package.json and the lockfile', () => {
  const minor = read('vendor/three/VERSION').trim().split('.').slice(0, 2).join('.');
  const release = new RegExp(`^${minor.replace('.', '\\.')}\\.\\d+$`);
  const pinned = JSON.parse(read('package.json')).devDependencies['@types/three'];
  const lock = JSON.parse(read('package-lock.json')).packages;
  assert.match(pinned, release, 'exact version, no range');
  assert.equal(lock[''].devDependencies['@types/three'], pinned);
  assert.equal(lock['node_modules/@types/three'].version, pinned);
});
