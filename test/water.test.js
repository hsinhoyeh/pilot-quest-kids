// Water, shore and harbor (#67, ship slice 1): the world answers "is this water, how far is
// the shore, where does a ship start". Pure queries over the same terrain the airplane flies,
// so the coast the ship sails along is the coast the plane sees.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HALF_SIZE, HARBOR, HARBOR_SPAWN, HOME_RUNWAY_START, PAD_RADIUS, SHORE_TOLERANCE, WATER_LEVEL, WORLD,
  distanceToShore, heightAt, isWater,
} from '../js/world/terrain.js';
import { LANDMARKS } from '../js/world/landmarks.js';

// ---- isWater ----------------------------------------------------------------

const WATER_CASES = [
  { name: 'home runway centre', x: 0, z: 0, water: false },
  { name: 'home runway start', x: HOME_RUNWAY_START.pos.x, z: HOME_RUNWAY_START.pos.z, water: false },
  { name: 'inland meadow near the west coast', x: -9500, z: -5500, water: false },
  { name: 'just off the west coast at the harbor', x: -10300, z: -5500, water: true },
  { name: 'north-east corner of the world', x: HALF_SIZE, z: HALF_SIZE, water: true },
  { name: 'middle of the south edge', x: 0, z: -HALF_SIZE, water: true },
  { name: 'open sea outside the square', x: -20000, z: 3000, water: true },
];
for (const c of WATER_CASES) {
  test(`isWater: ${c.name} → ${c.water}`, () => {
    assert.equal(isWater(c.x, c.z), c.water);
    assert.equal(WORLD.isWater(c.x, c.z), c.water, 'WORLD answers the same');
  });
}

test('isWater: no landmark pad is water', () => {
  for (const lm of LANDMARKS) assert.equal(isWater(lm.pos.x, lm.pos.z), false, lm.id);
});

test('isWater is exactly "ground below the water level" over a 250 m grid', () => {
  let water = 0;
  for (let x = -HALF_SIZE - 500; x <= HALF_SIZE + 500; x += 250) {
    for (let z = -HALF_SIZE - 500; z <= HALF_SIZE + 500; z += 250) {
      const w = isWater(x, z);
      assert.equal(w, heightAt(x, z) < WATER_LEVEL, `(${x}, ${z})`);
      if (w) water++;
    }
  }
  assert.ok(water > 0, 'there is water');
});

test('the water level sits between the sea floor and dry land: the coast the terrain draws', () => {
  assert.ok(WATER_LEVEL < 0, 'land at y = 0 (meadows, runway, pads) is dry');
  assert.ok(WATER_LEVEL > heightAt(HALF_SIZE, HALF_SIZE), 'the deep sea floor is under water');
});

// ---- distanceToShore ----------------------------------------------------------

// The west coast at the harbor is a straight north-south shoreline: the meadow there is flat,
// so the coast is where the sea blend first dips below the water level, at the same x for
// every z in the stretch. Distances across it are plain differences in x.
const SHORE_X = HARBOR.quay.x;

const SHORE_CASES = [
  { name: 'on the quay', x: SHORE_X, z: HARBOR.quay.z, d: 0 },
  { name: '500 m out to sea', x: SHORE_X - 500, z: HARBOR.quay.z, d: 500 },
  { name: '500 m inland', x: SHORE_X + 500, z: HARBOR.quay.z, d: 500 },
  { name: '300 m out, 400 m along the coast', x: SHORE_X - 300, z: HARBOR.quay.z + 400, d: 300 },
];
for (const c of SHORE_CASES) {
  test(`distanceToShore: ${c.name} → ${c.d} m (±${SHORE_TOLERANCE} m)`, () => {
    const d = distanceToShore(c.x, c.z);
    assert.ok(Math.abs(d - c.d) <= SHORE_TOLERANCE, `${d.toFixed(1)} m`);
    assert.equal(WORLD.distanceToShore(c.x, c.z), d, 'WORLD answers the same');
  });
}

test('distanceToShore: the home runway is far inland (more than 9 km)', () => {
  assert.ok(distanceToShore(0, 0) > 9000, `${distanceToShore(0, 0).toFixed(0)} m`);
});

/** A deterministic spread of points over and around the world, land and sea. */
const PROBES = /** @type {Array<[number, number]>} */ ([]);
for (let x = -HALF_SIZE - 1000; x <= HALF_SIZE + 1000; x += 1700) {
  for (let z = -HALF_SIZE - 1000; z <= HALF_SIZE + 1000; z += 1900) PROBES.push([x, z]);
}

test('distanceToShore is finite, non-negative and deterministic', () => {
  for (const [x, z] of PROBES) {
    const d = distanceToShore(x, z);
    assert.ok(Number.isFinite(d) && d >= 0, `${d} at (${x}, ${z})`);
    assert.equal(distanceToShore(x, z), d, `deterministic at (${x}, ${z})`);
  }
});

// The reported distance is the real one: nothing on the other side of the shore lies closer
// (within the tolerance), and the other side is reached just past it in some direction.
/**
 * Assert distanceToShore at each point agrees with isWater within SHORE_TOLERANCE.
 * @param {Array<readonly [number, number]>} points
 */
function assertAgreesWithIsWater(points) {
  const DIRS = 64;
  for (const [x, z] of points) {
    const d = distanceToShore(x, z);
    if (d > 3000) continue; // far inland or far out: the near-shore band is what a ship uses
    const here = isWater(x, z);
    let crossed = false;
    for (let i = 0; i < DIRS; i++) {
      const a = (2 * Math.PI * i) / DIRS;
      const [ux, uz] = [Math.cos(a), Math.sin(a)];
      for (let r = 0; r <= Math.max(0, d - SHORE_TOLERANCE); r += 10) {
        assert.equal(isWater(x + ux * r, z + uz * r), here, `(${x}, ${z}) d=${d.toFixed(0)}: crossed at r=${r}`);
      }
    }
    // The crossing just past d: walk the circle of radius d + tolerance in 5 m steps.
    const far = d + SHORE_TOLERANCE;
    const steps = Math.ceil((2 * Math.PI * far) / 5);
    for (let i = 0; i < steps && !crossed; i++) {
      const a = (2 * Math.PI * i) / steps;
      if (isWater(x + Math.cos(a) * far, z + Math.sin(a) * far) !== here) crossed = true;
    }
    assert.ok(crossed, `(${x}, ${z}): a shore within ${d.toFixed(0)} + ${SHORE_TOLERANCE} m`);
  }
}

test('distanceToShore agrees with isWater: no crossing inside it, a crossing just past it', () => {
  assertAgreesWithIsWater(PROBES);
});

// The sea is square, so the coast has a sharp corner where it is flat land (the (+x, -z)
// corner) and the sampled shore, straight within each grid cell, cuts it off: that is where the
// answer is furthest from the truth. Probe each corner's diagonal from a little landward to
// about 560 m out to sea, on the diagonal and about 40 m either side of it.
const CORNER = 10048.5; // where the straight west coast's x meets its mirror on the diagonal
for (const [sx, sz] of /** @type {const} */ ([[1, -1], [1, 1], [-1, 1], [-1, -1]])) {
  test(`distanceToShore agrees with isWater around the (${sx > 0 ? '+' : '-'}x, ${sz > 0 ? '+' : '-'}z) corner`, () => {
    /** @type {Array<readonly [number, number]>} */
    const points = [];
    for (let o = -60; o <= 400; o += 20) {
      for (const lane of [-30, 0, 30]) points.push([sx * (CORNER + o + lane), sz * (CORNER + o - lane)]);
    }
    assertAgreesWithIsWater(points);
  });
}

// ---- harbor -------------------------------------------------------------------

test('harbor: the quay is on the shore', () => {
  assert.ok(distanceToShore(HARBOR.quay.x, HARBOR.quay.z) <= SHORE_TOLERANCE);
});

test('harbor spawn: afloat at the water level, stopped, near the quay, on WORLD', () => {
  assert.deepEqual(WORLD.harborSpawn, HARBOR_SPAWN);
  const { pos } = HARBOR_SPAWN;
  assert.equal(isWater(pos.x, pos.z), true, 'in the water');
  assert.equal(pos.y, WATER_LEVEL, 'on the water surface');
  assert.equal(HARBOR_SPAWN.airborne, false);
  assert.equal(HARBOR_SPAWN.speed ?? 0, 0, 'starts stopped');
  const toQuay = Math.hypot(pos.x - HARBOR.quay.x, pos.z - HARBOR.quay.z);
  assert.ok(toQuay > 0 && toQuay <= 300, `${toQuay.toFixed(0)} m from the quay`);
});

test('harbor spawn: open water ahead, 1.5 km straight out to sea', () => {
  const { pos, heading } = HARBOR_SPAWN;
  const atSpawn = distanceToShore(pos.x, pos.z);
  for (let r = 0; r <= 1500; r += 25) {
    const x = pos.x + Math.sin(heading) * r;
    const z = pos.z + Math.cos(heading) * r;
    assert.equal(isWater(x, z), true, `water ${r} m ahead`);
    assert.ok(distanceToShore(x, z) >= atSpawn - SHORE_TOLERANCE, `no closer to the shore ${r} m ahead`);
  }
});

// Bow out to sea, not along the coast: sailing straight ahead from the spawn, the shore falls
// behind about as fast as the ship moves (off a straight coast, sailing square to it).
test('harbor spawn: the bow points out to sea (the shore falls behind along the heading)', () => {
  const { pos, heading } = HARBOR_SPAWN;
  const atSpawn = distanceToShore(pos.x, pos.z);
  for (let r = 250; r <= 1500; r += 250) {
    const d = distanceToShore(pos.x + Math.sin(heading) * r, pos.z + Math.cos(heading) * r);
    assert.ok(d >= atSpawn + r - 2 * SHORE_TOLERANCE, `${d.toFixed(0)} m from the shore ${r} m ahead (spawn ${atSpawn.toFixed(0)} m)`);
  }
});

test('harbor: far from the airplane world (runway and every landmark pad)', () => {
  const { pos } = HARBOR_SPAWN;
  assert.ok(Math.hypot(pos.x, pos.z) > 8000, 'far from the home runway');
  for (const lm of LANDMARKS) {
    assert.ok(Math.hypot(pos.x - lm.pos.x, pos.z - lm.pos.z) > PAD_RADIUS + 1000, `clear of ${lm.id}`);
  }
});
