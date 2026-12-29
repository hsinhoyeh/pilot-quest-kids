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
import { REGISTRY } from '../js/vehicles/registry.js';
import { WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { rng } from './support/rng.js';
import { referenceOpenPose } from './support/ship-reset-reference.js';

/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */

/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */
const ship = /** @type {ShipModule} */ (SHIP);
/** Every ship model (vehicle models, M0): the bounded-reset cases run on each; the default keeps its test names. */
const SHIP_MODELS = (REGISTRY.find((e) => e.id === 'ship')?.models ?? []).map((m) => ({ id: m.spec.id, mod: /** @type {ShipModule} */ (m.module) }));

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

test('the bounded-reset cases run on every ship model, the default first', () => {
  assert.equal(SHIP_MODELS[0]?.mod, ship);
});

for (const { id, mod: ship } of SHIP_MODELS) for (const c of NO_SPOT) {
  test(`${id === 'ship' ? '' : `${id}: `}reset in place is bounded: ${c.name}`, () => {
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

// ---- the queries of one candidate spot are pinned (#135) ---------------------------------
// The budget tests above count queries; they do not say which points are asked. These record
// the points themselves, in order, on an all-water sea where the first spot succeeds, and
// compare them to literals written here, not to anything in dynamics.js.

/**
 * Every point `ship.resetAfterBump` asks `isWater` about, in order, on a sea that is all water.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {{ points: Array<readonly [number, number]>; s: ShipState }}
 */
function recorded(x, z, heading) {
  /** @type {Array<readonly [number, number]>} */
  const points = [];
  const world = { ...WORLD, distanceToShore: () => 5000, harborSpawn: HOME, isWater: (/** @type {number} */ px, /** @type {number} */ pz) => { points.push([px, pz]); return true; } };
  const s = ship.resetAfterBump(shipAt(x, z, heading), 'none', world);
  return { points, s };
}

/**
 * @param {ReadonlyArray<readonly [number, number]>} got
 * @param {ReadonlyArray<readonly [number, number]>} want
 * @param {string} what
 */
function samePoints(got, want, what) {
  assert.equal(got.length, want.length, `${what}: ${got.length} points, wanted ${want.length}`);
  got.forEach(([gx, gz], i) => {
    const [wx, wz] = want[i] ?? [NaN, NaN];
    assert.ok(Math.abs(gx - wx) < 1e-6 && Math.abs(gz - wz) < 1e-6, `${what} #${i}: (${gx}, ${gz}), wanted (${wx}, ${wz})`);
  });
}

/** The open-water test of a spot at (x, z): the centre, then rings of 48 bearings at 80 m (first), 20, 40, 60 m. */
function openWaterPoints(/** @type {number} */ x, /** @type {number} */ z) {
  /** @type {Array<readonly [number, number]>} */
  const pts = [[x, z]];
  for (const r of [80, 20, 40, 60]) {
    for (let k = 0; k < 48; k++) pts.push([x + r * Math.sin((k * 7.5 * Math.PI) / 180), z + r * Math.cos((k * 7.5 * Math.PI) / 180)]);
  }
  return pts;
}

test('the open-water test asks the centre and the 80, 20, 40 and 60 m rings, 48 bearings each, outer ring first', () => {
  const { points } = recorded(1000, -500, 0);
  const got = points.slice(0, 193);
  samePoints(got, openWaterPoints(1000, -500), 'open-water test');
  // A few of them as plain numbers, so the generator above cannot drift with the code.
  samePoints([0, 1, 13, 49, 53, 97, 145, 157, 192].map((i) => got[i] ?? [NaN, NaN]), [
    [1000, -500],           // the centre
    [1000, -420],           // 80 m ring, due north (+z)
    [1080, -500],           // 80 m ring, due east, bearing 90 degrees
    [1000, -480],           // 20 m ring, first point (the 80 m ring's 48 come before it)
    [1010, -482.679491924311], // 20 m ring, bearing 30 degrees
    [1000, -460],           // 40 m ring first point
    [1000, -440],           // 60 m ring first point
    [1060, -500],           // 60 m ring, due east, bearing 90 degrees
    [1000 - 60 * Math.sin(Math.PI / 24), -500 + 60 * Math.cos(Math.PI / 24)], // 60 m ring, last bearing 352.5 degrees
  ], 'literals');
});

test('after the open-water test the hull points of the chosen pose are queried last', () => {
  // Ship at the origin, bumped heading north: the reset faces back (south, heading pi) on a
  // sea with a full run, so the run along the first heading is the 90 points of clearRun and
  // the last 8 queries are the hull, bow first: bow, stern, amidships both sides, the quarters.
  const { points, s } = recorded(0, 0, 0);
  assert.equal(points.length, 193 + 90 + 8, 'open-water test + one full clear run + the hull');
  assert.ok(Math.abs(s.heading - Math.PI) < 1e-9 && s.pos.x === 0 && s.pos.z === 0, 'stays put, facing back');
  samePoints(points.slice(-8), [[0, -40], [0, 40], [-10, 0], [10, 0], [-10, -24], [10, -24], [-10, 24], [10, 24]], 'hull points');
});

// The 8 hull queries of a spot that is found open but whose hull is not afloat count against
// the budget like any other: the next spot starts only while 1,641 are left.

/**
 * An `isWater` answering by query count: 72 spots that fail on the last query of their
 * open-water test (193 each), `misses` spots that fail at the centre, then a spot that passes
 * the open-water test (193) and a full clear run (90) but fails its 8th and last hull point
 * (8 queries, 291 in all), then water everywhere.
 * @param {number} misses
 * @returns {(x: number, z: number) => boolean}
 */
function hullFails(misses) {
  let q = 0;
  return () => {
    const i = q++;
    if (i < 72 * 193) return i % 193 !== 192;
    const j = i - 72 * 193;
    if (j < misses) return false;
    return j - misses !== 290;
  };
}

test('the hull queries of a spot that is not afloat are counted: with 14,360 spent, the next spot is not started', () => {
  // 72 * 193 + 173 + 291 = 14,360, and 14,360 + 1,641 is 16,001: one over the budget.
  const w = counted(hullFails(173));
  const s = ship.resetAfterBump(shipAt(0, 0, 0), 'none', w.world);
  assert.deepEqual([s.pos.x, s.pos.z, s.heading], [HOME.pos.x, HOME.pos.z, HOME.heading], 'went home');
  assert.equal(w.queries(), 14360);
});

test('the hull queries of a spot that is not afloat are counted: with 14,359 spent, the next spot is started and found', () => {
  // 72 * 193 + 172 + 291 = 14,359, and 14,359 + 1,641 is exactly the budget.
  const w = counted(hullFails(172));
  const s = ship.resetAfterBump(shipAt(0, 0, 0), 'none', w.world);
  assert.notDeepEqual([s.pos.x, s.pos.z], [HOME.pos.x, HOME.pos.z], 'found the next spot, not home');
  assert.equal(w.queries(), 14359 + 291);
});
