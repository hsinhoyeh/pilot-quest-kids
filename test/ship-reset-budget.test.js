// Ship reset in place (#77): the search for open water runs inside the frame loop
// (js/app/flight.js), so its work is bounded. The work is counted, never timed: every world
// query the reset makes is one unit, and a reset in place spends at most 16,000 of them. It
// starts a candidate spot only while the most one spot can cost (1,641) is left, so a spot
// whose search would need more than the queries left after reserving that worst case is not
// found: the ship goes home (the world's harbor spawn), as it does when there is no open water
// within 3 km. Where the bounded search finds a spot, it is the same spot and heading the
// unbounded search of #68 found (test/support/ship-reset-reference.js, an equivalent copy).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP } from '../js/vehicles/ship/index.js';
import { WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { rng } from './support/rng.js';
import { referenceOpenPose } from './support/ship-reset-reference.js';

/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */

const ship = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (SHIP);

/** The most world queries one reset in place may make (#77). */
const BUDGET = 16000;

/** A harbor spawn no search would pick, so a home reset is unmistakable. */
const HOME = /** @type {const} */ ({ pos: { x: -7777, y: WATER_LEVEL, z: 5555 }, heading: 1.25, airborne: false });

/**
 * A world on `isWater`, counting every query the code under test makes of it.
 * @param {(x: number, z: number) => boolean} isWater
 * @param {WorldQuery} [base]
 * @returns {{ world: WorldQuery; queries: () => number; reset: () => void }}
 */
function counted(isWater, base = { ...WORLD, distanceToShore: () => 5000, harborSpawn: HOME }) {
  let n = 0;
  return {
    world: {
      ...base,
      isWater: (x, z) => { n++; return isWater(x, z); },
      distanceToShore: (x, z) => { n++; return base.distanceToShore(x, z); },
      heightAt: (x, z) => { n++; return base.heightAt(x, z); },
    },
    queries: () => n,
    reset: () => { n = 0; },
  };
}

/**
 * @param {number} v
 * @param {number} p
 * @returns {number} v modulo p, in [0, p)
 */
const mod = (v, p) => ((v % p) + p) % p;

/**
 * A stopped ship at a pose.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {ShipState}
 */
const shipAt = (x, z, heading) => ({ ...ship.spawn({ pos: { x, y: WATER_LEVEL, z }, heading, airborne: false }), tick: 7 });

/** 30 m walls of land on a 200 m grid: every cell is open in its middle, none has a 200 m run. */
const walls = (/** @type {number} */ x, /** @type {number} */ z) => mod(x, 200) >= 15 && mod(x, 200) <= 185 && mod(z, 200) >= 15 && mod(z, 200) <= 185;

/** @type {ReadonlyArray<{ name: string; isWater: (x: number, z: number) => boolean; at: readonly [number, number, number] }>} */
const NO_SPOT = [
  { name: 'rocks: 20 m rocks on a 60 m lattice, no open water anywhere', isWater: (x, z) => !(mod(x, 60) < 20 && mod(z, 60) < 20), at: [40, 40, 0] },
  { name: 'walls: open cells with no 200 m run anywhere', isWater: walls, at: [100, 100, 0.3] },
  { name: 'walls, with the open sea 2 km north: too far to search for', isWater: (x, z) => z >= 2000 || walls(x, z), at: [100, 100, Math.PI] },
];

for (const c of NO_SPOT) {
  test(`reset in place is bounded: ${c.name}`, () => {
    const w = counted(c.isWater);
    const [x, z, h] = c.at;
    const bumped = { ...shipAt(x, z, h), throttle: 0.8, rudder: -0.5, speed: 3 };
    assert.ok(w.world.isWater(x, z), 'the bumped ship is on water');
    w.reset();
    const s = ship.resetAfterBump(bumped, 'none', w.world);
    assert.ok(w.queries() <= BUDGET, `${w.queries()} world queries, the budget is ${BUDGET}`);
    assert.deepEqual([s.pos.x, s.pos.z, s.heading], [HOME.pos.x, HOME.pos.z, HOME.heading], 'gave up and went home');
    assert.deepEqual([s.speed, s.throttle, s.rudder, s.tick], [0, 0, 0, 7], 'calm, the tick carries on');
    // Deterministic: the same bump gives the same reset and the same count.
    const first = w.queries();
    w.reset();
    assert.deepEqual(ship.resetAfterBump(bumped, 'none', w.world), s);
    assert.equal(w.queries(), first);
  });
}

/**
 * Asserts the bounded reset picks the reference pose (or home where the reference has none),
 * within the budget, and returns the reset and its query count.
 * @param {ReturnType<typeof counted>} w
 * @param {WorldQuery} plain the same world, uncounted, for the reference
 * @param {number} x
 * @param {number} z
 * @param {number} h
 * @param {string} where
 * @returns {{ s: ShipState; queries: number }}
 */
function sameAsReference(w, plain, x, z, h, where) {
  const want = referenceOpenPose(plain, x, z, h) ?? { x: plain.harborSpawn.pos.x, z: plain.harborSpawn.pos.z, heading: plain.harborSpawn.heading };
  w.reset();
  const s = ship.resetAfterBump(shipAt(x, z, h), 'none', w.world);
  assert.deepEqual([s.pos.x, s.pos.z, s.heading], [want.x, want.z, want.heading], `${where}: the same pose as the unbounded search`);
  assert.ok(w.queries() <= BUDGET, `${where}: ${w.queries()} world queries, the budget is ${BUDGET}`);
  return { s, queries: w.queries() };
}

test('reset in place on the real coast: the same pose as the unbounded search, never home, far under the budget', () => {
  const w = counted(WORLD.isWater, WORLD);
  const rand = rng(7703);
  let spots = 0;
  let most = 0;
  while (spots < 300) {
    const x = (2 * rand() - 1) * (WORLD.halfSize - 200);
    const z = (2 * rand() - 1) * (WORLD.halfSize - 200);
    const h = (2 * rand() - 1) * Math.PI;
    if (!WORLD.isWater(x, z) || WORLD.distanceToShore(x, z) > 1500) continue;
    spots++;
    const { s, queries } = sameAsReference(w, WORLD, x, z, h, `(${x.toFixed(0)}, ${z.toFixed(0)}) heading ${h.toFixed(2)}`);
    most = Math.max(most, queries);
    assert.notDeepEqual(s.pos, WORLD.harborSpawn.pos, `(${x.toFixed(0)}, ${z.toFixed(0)}): found open water, not home`);
  }
  assert.ok(most <= BUDGET / 4, `the costliest real reset made ${most} queries, a quarter of the budget is ${BUDGET / 4}`);
});

test('reset in place where the search fits the budget: the same pose as the unbounded search', () => {
  /** @type {ReadonlyArray<{ name: string; isWater: (x: number, z: number) => boolean; at: ReadonlyArray<readonly [number, number, number]> }>} */
  const worlds = [
    // test/ship.test.js's pool: open water for the hull, no run in it, the sea up a creek.
    { name: 'pool', isWater: (x, z) => Math.hypot(x, z) <= 130 || (Math.abs(x) <= 15 && z > 0) || z >= 400, at: [[0, 0, 0], [0, 0, 2], [30, -20, -1]] },
    { name: 'walls, with the open sea 250 m north', isWater: (x, z) => z >= 250 || walls(x, z), at: [[100, 100, Math.PI], [100, 100, 0], [100, -100, 1]] },
    // A square basin: runs of the same length in several headings, so the turn breaks the tie.
    { name: 'square basin', isWater: (x, z) => Math.abs(x) <= 300 && Math.abs(z) <= 300, at: [[0, 0, 0], [0, 0, Math.PI / 2], [40, -30, 0.4]] },
    { name: 'straight coast', isWater: (_x, z) => z > 0, at: [[0, 50, Math.PI], [0, 50, 0.4], [500, 30, -3]] },
    { name: 'open sea', isWater: () => true, at: [[0, 0, 0], [10, -20, 2.5]] },
  ];
  for (const c of worlds) {
    const w = counted(c.isWater);
    const plain = { ...WORLD, isWater: c.isWater, distanceToShore: () => 5000, harborSpawn: HOME };
    for (const [x, z, h] of c.at) sameAsReference(w, plain, x, z, h, `${c.name} at (${x}, ${z}) heading ${h}`);
  }
});

// ---- the bound is tight: a spot is started only while its worst case still fits ----------

/** The most queries one candidate spot can cost, from the design doc's numbers: the centre and
 * four rings of 48 (open water), 16 headings × 30 points × 3 (clear runs), 8 hull points. */
const SPOT_WORST = 1 + 4 * 48 + 16 * 30 * 3 + 8;
/** A spot that fails on the last query of its open-water test. */
const RING_FAIL = 1 + 4 * 48;

/**
 * An `isWater` that answers by its own query count, not by place. First `fails` spots each
 * fail on the last query of their open-water test, then `misses` spots fail at the centre,
 * then one spot costs the most a success can: open water, 15 headings that stop at 580 m
 * (their 90th query is land), a 16th with the full 600 m run, then the hull.
 * @param {number} fails
 * @param {number} misses
 * @returns {(x: number, z: number) => boolean}
 */
function scripted(fails, misses) {
  let q = 0;
  return () => {
    const i = q++;
    if (i < fails * RING_FAIL) return i % RING_FAIL !== RING_FAIL - 1;
    const j = i - fails * RING_FAIL;
    if (j < misses) return false;
    const k = j - misses - RING_FAIL; // queries into the spot's clear runs
    if (k < 0) return true;
    return !(k < 15 * 90 && k % 90 === 89);
  };
}

test('the bound is tight: a worst-case spot that ends exactly on 16,000 queries is found', () => {
  assert.equal(SPOT_WORST, 1641);
  const fails = 74;
  const misses = BUDGET - SPOT_WORST - fails * RING_FAIL; // 77: the worst-case spot starts with exactly its cost left
  assert.equal(misses, 77);
  const w = counted(scripted(fails, misses));
  const s = ship.resetAfterBump(shipAt(0, 0, 0), 'none', w.world);
  assert.notDeepEqual([s.pos.x, s.pos.z], [HOME.pos.x, HOME.pos.z], 'found the spot, not home');
  assert.equal(w.queries(), BUDGET, 'exactly the budget');
});

test('the bound is tight: one query later, the worst-case spot is not started and the ship goes home', () => {
  const fails = 74;
  const misses = BUDGET - SPOT_WORST - fails * RING_FAIL + 1; // 78: one query short of the spot's worst case
  const w = counted(scripted(fails, misses));
  const s = ship.resetAfterBump(shipAt(0, 0, 0), 'none', w.world);
  assert.deepEqual([s.pos.x, s.pos.z, s.heading], [HOME.pos.x, HOME.pos.z, HOME.heading], 'went home');
  assert.equal(w.queries(), fails * RING_FAIL + misses, 'gave up before the spot: 14,360 queries');
  assert.equal(w.queries(), 14360);
});
