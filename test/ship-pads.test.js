// Ship-only coastal pads (#69, owner decision 2026-12-28): the four coastal landmarks get a
// second pad on the west coast near the harbor, where a ship can reach them. Each pad is where
// the landmark model stands (on flat land a few hundred metres from the water) and has a dock
// beside it (on the water, beside the shore) that a ship reaches by sea from the harbor spawn.
// The airplane's ground and its landmark pads stay untouched: pure queries, no heightAt change.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP_PADS, SHIP_PAD_RADIUS, shipPadFor } from '../js/world/ship-pads.js';
import {
  HARBOR, HARBOR_SPAWN, PAD_RADIUS, RUNWAY, WATER_LEVEL, distanceToShore, heightAt, isWater,
} from '../js/world/terrain.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import { TUNING, hullPoints } from '../js/vehicles/ship/dynamics.js';

/** @type {readonly import('../types/contracts.js').LandmarkId[]} */
const COASTAL = ['sydney', 'liberty', 'bigben', 'taipei101'];

test('ship pads: exactly the coastal four, one pad each, ids from LANDMARKS', () => {
  assert.deepEqual(SHIP_PADS.map((p) => p.landmarkId).sort(), [...COASTAL].sort());
  for (const p of SHIP_PADS) {
    assert.ok(LANDMARKS.some((l) => l.id === p.landmarkId), `${p.landmarkId} is a landmark`);
    assert.equal(shipPadFor(p.landmarkId), p, `shipPadFor(${p.landmarkId})`);
  }
  assert.equal(shipPadFor('eiffel'), null, 'an inland landmark has no ship pad');
});

test('ship pads: deep-frozen data (a consumer cannot move a pad)', () => {
  assert.ok(Object.isFrozen(SHIP_PADS));
  for (const p of SHIP_PADS) {
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.pos) && Object.isFrozen(p.dockPos), p.landmarkId);
  }
});

for (const id of COASTAL) {
  test(`ship pad ${id}: on dry, flat land (−0.5..0 m) out to ${SHIP_PAD_RADIUS} m, model base on the ground`, () => {
    const p = /** @type {import('../js/world/ship-pads.js').ShipPad} */ (shipPadFor(id));
    assert.equal(p.pos.y, heightAt(p.pos.x, p.pos.z), 'pos.y is the ground under the model');
    for (let dx = -SHIP_PAD_RADIUS; dx <= SHIP_PAD_RADIUS; dx += 10) {
      for (let dz = -SHIP_PAD_RADIUS; dz <= SHIP_PAD_RADIUS; dz += 10) {
        if (dx * dx + dz * dz > SHIP_PAD_RADIUS ** 2) continue;
        const h = heightAt(p.pos.x + dx, p.pos.z + dz);
        assert.ok(h <= 0 && h >= -0.5, `h=${h.toFixed(3)} at (${dx}, ${dz})`);
        assert.equal(isWater(p.pos.x + dx, p.pos.z + dz), false, `dry at (${dx}, ${dz})`);
      }
    }
  });

  test(`ship pad ${id}: within a few hundred metres of the water, its dock beside it`, () => {
    const p = /** @type {import('../js/world/ship-pads.js').ShipPad} */ (shipPadFor(id));
    const toShore = distanceToShore(p.pos.x, p.pos.z);
    assert.ok(toShore >= SHIP_PAD_RADIUS && toShore <= 400, `${toShore.toFixed(0)} m to the shore`);
    const toDock = Math.hypot(p.pos.x - p.dockPos.x, p.pos.z - p.dockPos.z);
    assert.ok(toDock <= 400, `${toDock.toFixed(0)} m from the pad to its dock`);
  });

  test(`ship pad ${id}: the dock is afloat beside the shore, the whole hull on water`, () => {
    const p = /** @type {import('../js/world/ship-pads.js').ShipPad} */ (shipPadFor(id));
    const { dockPos: d, dockHeading } = p;
    assert.equal(d.y, WATER_LEVEL, 'on the water surface');
    assert.ok(Number.isFinite(dockHeading) && Math.abs(dockHeading) <= Math.PI, `heading ${dockHeading}`);
    for (const [x, z] of hullPoints(d.x, d.z, dockHeading)) assert.equal(isWater(x, z), true, `hull point (${x.toFixed(0)}, ${z.toFixed(0)})`);
    // Beside the shore: the hull side is close to the waterline, not out at sea.
    const toShore = distanceToShore(d.x, d.z);
    assert.ok(toShore <= TUNING.halfBeam + 40, `${toShore.toFixed(0)} m from the shore`);
    // Moored along the coast: the shoreward side of the hull is the side facing the pad.
    const across = Math.cos(dockHeading) * (p.pos.x - d.x) - Math.sin(dockHeading) * (p.pos.z - d.z);
    const along = Math.sin(dockHeading) * (p.pos.x - d.x) + Math.cos(dockHeading) * (p.pos.z - d.z);
    assert.ok(Math.abs(across) > Math.abs(along), 'the pad is abeam of the dock, not ahead or astern');
  });
}

test('ship pads: clear of each other, the harbor quay, the runway and every airplane landmark pad', () => {
  for (const [i, a] of SHIP_PADS.entries()) {
    for (const b of SHIP_PADS.slice(i + 1)) {
      const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
      assert.ok(d >= 2 * SHIP_PAD_RADIUS + 50, `${a.landmarkId}–${b.landmarkId}: ${d.toFixed(0)} m`);
      const docks = Math.hypot(a.dockPos.x - b.dockPos.x, a.dockPos.z - b.dockPos.z);
      assert.ok(docks >= 4 * TUNING.halfLength, `docks ${a.landmarkId}–${b.landmarkId}: ${docks.toFixed(0)} m`);
    }
    const quay = Math.hypot(a.pos.x - HARBOR.quay.x, a.pos.z - HARBOR.quay.z);
    assert.ok(quay >= SHIP_PAD_RADIUS + 150, `${a.landmarkId} from the quay: ${quay.toFixed(0)} m`);
    const dockToSpawn = Math.hypot(a.dockPos.x - HARBOR_SPAWN.pos.x, a.dockPos.z - HARBOR_SPAWN.pos.z);
    assert.ok(dockToSpawn >= 4 * TUNING.halfLength, `${a.landmarkId} dock from the spawn: ${dockToSpawn.toFixed(0)} m`);
    assert.ok(Math.hypot(a.pos.x, a.pos.z) > 8000, `${a.landmarkId} far from the home runway`);
    for (const lm of LANDMARKS) {
      const d = Math.hypot(a.pos.x - lm.pos.x, a.pos.z - lm.pos.z);
      assert.ok(d > PAD_RADIUS + 700 + SHIP_PAD_RADIUS, `${a.landmarkId} clear of the airplane pad ${lm.id}: ${d.toFixed(0)} m`);
    }
  }
});

test('ship pads: near the harbor (every dock within 2 km of the harbor spawn)', () => {
  for (const p of SHIP_PADS) {
    const d = Math.hypot(p.dockPos.x - HARBOR_SPAWN.pos.x, p.dockPos.z - HARBOR_SPAWN.pos.z);
    assert.ok(d <= 2000, `${p.landmarkId}: ${d.toFixed(0)} m`);
  }
});

// Reachable by sea: a breadth-first search over a 20 m grid from the harbor spawn, through
// cells where a hull fits (water at the cell and 8 points a half beam around it), must reach
// every dock. The window covers the coast from well south to well north of the pads.
test('ship pads: every dock is reachable by sea from the harbor spawn (grid search)', () => {
  const G = 20;
  const X0 = -11600;
  const X1 = -9900;
  const Z0 = -8000;
  const Z1 = -3000;
  const nx = Math.round((X1 - X0) / G) + 1;
  const nz = Math.round((Z1 - Z0) / G) + 1;
  const R = TUNING.halfBeam;
  /** @type {(i: number, j: number) => boolean} */
  const fits = (i, j) => {
    const x = X0 + i * G;
    const z = Z0 + j * G;
    if (!isWater(x, z)) return false;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 2 * Math.PI;
      if (!isWater(x + R * Math.sin(a), z + R * Math.cos(a))) return false;
    }
    return true;
  };
  /** @type {(x: number, z: number) => number} */
  const cell = (x, z) => Math.round((x - X0) / G) + nx * Math.round((z - Z0) / G);
  const seen = new Uint8Array(nx * nz);
  const start = cell(HARBOR_SPAWN.pos.x, HARBOR_SPAWN.pos.z);
  assert.ok(fits(start % nx, Math.floor(start / nx)), 'the spawn cell fits a hull');
  const queue = [start];
  seen[start] = 1;
  while (queue.length > 0) {
    const c = /** @type {number} */ (queue.pop());
    const i = c % nx;
    const j = Math.floor(c / nx);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + /** @type {number} */ (di);
      const jj = j + /** @type {number} */ (dj);
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const k = ii + nx * jj;
      if (seen[k] || !fits(ii, jj)) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  for (const p of SHIP_PADS) {
    assert.equal(seen[cell(p.dockPos.x, p.dockPos.z)], 1, `${p.landmarkId}: dock at (${p.dockPos.x}, ${p.dockPos.z}) reached`);
  }
});

// #67's promise, kept by the owner's decision: the airplane's ground does not change. The ship
// pads are data only, so heightAt over the airplane's landmark pads and the runway area is the
// same grid it was on master before this slice (pinned checksum, rounded to the millimetre).
test('ship pads do not change the airplane ground: heightAt grid over its pads and runway matches master', () => {
  let sum = 0;
  let n = 0;
  /** @type {(x: number, z: number) => void} */
  const add = (x, z) => {
    const mm = Math.round(heightAt(x, z) * 1000);
    sum = (sum * 31 + mm + n) % 1000000007;
    n++;
  };
  for (const lm of LANDMARKS) {
    for (let dx = -1000; dx <= 1000; dx += 50) for (let dz = -1000; dz <= 1000; dz += 50) add(lm.pos.x + dx, lm.pos.z + dz);
  }
  for (let x = -RUNWAY.width - 400; x <= RUNWAY.width + 400; x += 25) {
    for (let z = -RUNWAY.length / 2 - 3000; z <= RUNWAY.length / 2 + 3000; z += 50) add(x, z);
  }
  assert.equal(n, 8 * 41 * 41 + 36 * 145);
  assert.equal(sum, MASTER_GRID_CHECKSUM);
});

/** heightAt grid checksum on master at e97b68b (before #69), computed by the test above. */
const MASTER_GRID_CHECKSUM = 492563986;
