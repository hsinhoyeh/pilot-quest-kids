// record-terrain-fingerprint.mjs — prints the terrain fingerprint (test/support/terrain-fingerprint.js)
// of the tree at <root>: the SHA-256 of the terrain mesh's position array and its triangle count,
// built by that tree's own buildTerrainMesh and WORLD with that tree's vendored three.js. Used once
// to record the fixture on commit 8073d41, before the map look (docs/architecture/map-look.md):
//
//   mkdir /tmp/pqk-8073d41 && git archive 8073d41 | tar -x -C /tmp/pqk-8073d41
//   node tools/record-terrain-fingerprint.mjs /tmp/pqk-8073d41

import { createHash } from 'node:crypto';
import { register } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
if (!root) {
  console.error('usage: node tools/record-terrain-fingerprint.mjs <root of the tree to record>');
  process.exit(2);
}

/** @param {string} rel */
const url = (rel) => pathToFileURL(path.resolve(root, rel)).href;

register(url('test/support/three-hook.js'));
const { buildTerrainMesh } = await import(url('js/view/terrain-mesh.js'));
const { WORLD } = await import(url('js/world/terrain.js'));

const position = buildTerrainMesh(WORLD).geometry.getAttribute('position');
const array = /** @type {Float32Array} */ (position.array);
const sha256 = createHash('sha256').update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)).digest('hex');
console.log(JSON.stringify({ sha256, triangles: position.count / 3 }));
