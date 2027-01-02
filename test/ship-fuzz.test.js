// Ship fuzz (#68): random helm input, garbage values included, from the harbor and from
// random spots along the coast. No input sequence leaves the world, puts the hull on land or
// gets the ship stuck: from wherever the fuzz leaves it, the ship can always reach open water.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP, SHIP_GUIDANCE, createShip } from '../js/vehicles/ship/index.js';
import { CRUISE_SHIP, TUG } from '../js/vehicles/ship/models.js';
import { REGISTRY } from '../js/vehicles/registry.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { rng } from './support/rng.js';
import { HULL } from './support/ship-hull.js';
import { MODEL_HULLS, hullOf, modelHullAfloat } from './support/model-hulls.js';

/** @typedef {import('../types/contracts.js').Checkpoint} Checkpoint */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */

/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */
const SHIP_DEFAULT = /** @type {ShipModule} */ (SHIP);
const ship = SHIP_DEFAULT;
/**
 * Every ship model (vehicle models, M0): the fuzz seeds run on each. The default model's id is
 * 'ship', and its tests keep their names.
 */
const SHIP_MODELS = (REGISTRY.find((e) => e.id === 'ship')?.models ?? []).map((m) => ({ id: m.spec.id, mod: /** @type {ShipModule} */ (m.module) }));
/** @type {readonly Checkpoint[]} */
const CHECKPOINTS = ['none', 'none', 'none', 'runway-start', 'approach-start', 'dock-approach'];
/** Values a broken adapter might send, besides the honest range. */
const GARBAGE = [NaN, Infinity, -Infinity, 5, -5, 1e9];

/**
 * @param {() => number} rand
 * @returns {number} mostly in range, sometimes garbage
 */
function value(rand) {
  const r = rand();
  if (r < 0.05) return /** @type {number} */ (GARBAGE[Math.floor(rand() * GARBAGE.length)]);
  return r < 0.3 ? Math.round(rand()) * (rand() < 0.5 ? -1 : 1) : 2 * rand() - 1;
}

/**
 * Each ship model's top speed in m/s, the literal the speed invariant checks (the cruise ship's
 * is today's 16; the ferry's the design's 18; the container ship's 16, the cruise ship's, #151; the tugboat's 16, the cruise ship's, #153; the tall ship's 16, the cruise ship's, #152): never read back from the code under test.
 * @type {Readonly<Record<string, number>>}
 */
const TOP_SPEED = Object.freeze({ ship: 16, ferry: 18, container: 16, tug: 16, tallship: 16 });

/**
 * Steps of one fuzz run for a ship with this top speed (#223; owner: a time budget scaled to the
 * top speed, never a lower bump floor): 15,000 steps (250 s) at 16 m/s and above, and for a
 * slower ship the time in which it covers the same 4 km at full speed. It was a fixed 12,000 steps: seed 8 then
 * met the shore only near the end at 16 m/s, and scaling 12,000 alone left it short at 8 to 12.
 * @param {number} top m/s
 * @returns {number}
 */
const runSteps = (top) => Math.ceil(15000 * Math.max(1, 16 / top));

/**
 * Seconds the escape from the end of a fuzz run may take: 120 s at 16 m/s and above, and for a
 * slower ship the time in which it covers the same distance (#257; it was 180 s with the rudder
 * held centred).
 * @param {number} top m/s
 * @returns {number}
 */
const escapeSeconds = (top) => 120 * Math.max(1, 16 / top);

/**
 * What one model's fuzz counted across its seeds: the totals the "not vacuous" floors read, and
 * the bumps of every seed. Each model has its own, so no model's counts stand in for another's.
 * @typedef {object} FuzzCounts
 * @property {number} totalBumps
 * @property {number} resetsInPlace
 * @property {number} nearResets
 * @property {number} seekNegative seek segments that kept a raw negative throttle (counted by the helm)
 * @property {number} seekGarbage seek segments that kept a NaN or infinite throttle
 * @property {Map<number, { bumps: number }>} perSeed
 */

/** @type {Map<string, FuzzCounts>} keyed by model id, then by seed inside */
const COUNTS = new Map();

/**
 * @param {string} id
 * @returns {FuzzCounts}
 */
function countsOf(id) {
  let c = COUNTS.get(id);
  if (!c) {
    c = { totalBumps: 0, resetsInPlace: 0, nearResets: 0, seekNegative: 0, seekGarbage: 0, perSeed: new Map() };
    COUNTS.set(id, c);
  }
  return c;
}

/**
 * Every 0.1 to 4 seconds a new random throttle and rudder (pitch, flaps and gear too: the ship
 * must ignore them). Most segments (70%) seek the land instead: the rudder steers for the
 * world centre (inland), so the fuzz keeps meeting the shore.
 * @param {() => number} rand
 * @param {FuzzCounts} counts where the helm counts its raw seek throttles
 * @returns {(i: number, s: ShipState) => ControlInput}
 */
function randomHelm(rand, counts) {
  let next = 0;
  let seek = false;
  let current = NEUTRAL_INPUT;
  return (i, s) => {
    if (i >= next) {
      seek = rand() < 0.7;
      current = { throttle: value(rand), pitch: value(rand), bank: value(rand), flaps: rand() < 0.5, gear: rand() < 0.5 };
      // A seek segment keeps its raw throttle (negative, NaN, huge) one time in five.
      if (seek && rand() >= 0.2) current = { ...current, throttle: 0.3 + 0.7 * rand() };
      else if (seek) {
        const t = current.throttle;
        if (!Number.isFinite(t)) counts.seekGarbage++;
        else if (t < 0) counts.seekNegative++;
      }
      next = i + 6 + Math.floor(rand() * 234);
    }
    if (!seek) return current;
    let err = Math.atan2(-s.pos.x, -s.pos.z) - s.heading;
    err -= 2 * Math.PI * Math.round(err / (2 * Math.PI));
    return { ...current, bank: Math.max(-1, Math.min(1, err * 2)) };
  };
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} r
 * @returns {boolean} the centre and a ring of `r` metres are all sea
 */
function openWater(x, z, r) {
  if (!WORLD.isWater(x, z)) return false;
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * 2 * Math.PI;
    if (!WORLD.isWater(x + r * Math.sin(a), z + r * Math.cos(a))) return false;
  }
  return true;
}

/**
 * A start pose: the harbor, or a random sea spot near the coast put in open water by a
 * reset in place.
 * @param {number} seed
 * @param {() => number} rand
 * @param {ShipModule} [ship] the model to start
 * @returns {ShipState}
 */
function start(seed, rand, ship = SHIP_DEFAULT) {
  if (seed % 3 === 1) return ship.spawn(HARBOR_SPAWN);
  for (;;) {
    const side = Math.floor(rand() * 4);
    const along = (2 * rand() - 1) * 11000;
    const out = 10300 + rand() * 900;
    const [x, z] = side === 0 ? [out, along] : side === 1 ? [-out, along] : side === 2 ? [along, out] : [along, -out];
    if (!WORLD.isWater(x, z)) continue;
    const s = ship.spawn({ pos: { x, y: WATER_LEVEL, z }, heading: rand() * 2 * Math.PI - Math.PI, airborne: false });
    return ship.resetAfterBump(s, 'none', WORLD);
  }
}

/** @typedef {{ readonly hull: Readonly<import('./support/model-hulls.js').ModelHull>, readonly top: number | undefined }} Limits */

/**
 * Asserts the invariants on one state of one model: inside the world, every point of the model's
 * own literal hull (support/model-hulls.js) on water, speed within the model's literal top speed.
 * @param {ShipState} s
 * @param {string} where
 * @param {string} [id] the ship model's id
 * @param {Limits} [limits] the hull and top speed to hold it to; defaults to the model's literals
 */
function check(s, where, id = 'ship', { hull, top } = { hull: hullOf(id), top: TOP_SPEED[id] }) {
  assert.ok(top !== undefined, `${id}: a literal top speed in TOP_SPEED`);
  for (const [k, v] of Object.entries(s.pos)) assert.ok(Number.isFinite(v), `${where}: pos.${k} finite`);
  for (const k of /** @type {const} */ (['heading', 'pitch', 'bank', 'speed', 'throttle', 'rudder'])) {
    assert.ok(Number.isFinite(s[k]), `${where}: ${k} finite (${s[k]})`);
  }
  assert.ok(Math.abs(s.pos.x) <= WORLD.halfSize && Math.abs(s.pos.z) <= WORLD.halfSize, `${where}: inside the world (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
  assert.ok(modelHullAfloat(WORLD, hull, s), `${where}: hull on water (${s.pos.x.toFixed(1)}, ${s.pos.z.toFixed(1)})`);
  assert.ok(s.speed >= 0 && s.speed <= top, `${where}: speed in range (${s.speed}, top ${top})`);
  // The stored throttle is the clamped command: literal bounds, not read back from the code under test.
  assert.ok(s.throttle >= 0 && s.throttle <= 1, `${where}: throttle in [0, 1] (${s.throttle})`);
  // So is the stored rudder, slewed toward the clamped helm.
  assert.ok(s.rudder >= -1 && s.rudder <= 1, `${where}: rudder in [-1, 1] (${s.rudder})`);
}

/** Per-seed floor: every seed must meet the shore at least once, not just the total. */
const MIN_BUMPS = 1;

test('the fuzz runs on every ship model, the default first', () => {
  assert.equal(SHIP_MODELS[0]?.mod, SHIP_DEFAULT);
});

test('every ship model has its own literal hull and top speed; the cruise ship\'s hull is support/ship-hull.js\'s', () => {
  for (const { id } of SHIP_MODELS) {
    assert.ok(Object.hasOwn(MODEL_HULLS, id), `${id}: a hull in test/support/model-hulls.js`);
    assert.ok(Object.hasOwn(TOP_SPEED, id), `${id}: a top speed in TOP_SPEED`);
  }
  assert.deepEqual(hullOf('ship').points, Object.values(HULL));
  assert.throws(() => hullOf('rocket'), /rocket/);
});

test('check() rejects a stored rudder outside [-1, 1] and accepts the bounds themselves', () => {
  // Seed 1 starts at the harbor: a pose every invariant holds on.
  const s = start(1, rng(1));
  for (const rudder of [-1, 0, 1]) check({ ...s, rudder }, 'at the bounds');
  for (const rudder of [-1.001, 1.001, -3, 3]) {
    assert.throws(() => check({ ...s, rudder }, 'outside'), /rudder in \[-1, 1\]/, `rudder ${rudder}`);
  }
});

/**
 * One seed's fuzz run of one model, every invariant checked at every step: random helm from a
 * start pose for the model's time budget, a reset after every bump.
 * @param {ShipModule} ship
 * @param {string} id
 * @param {number} seed
 * @param {FuzzCounts} counts
 * @param {Limits} limits
 * @returns {{ readonly s: ShipState; readonly bumps: number }} where the run ends, and its bumps
 */
function fuzzRun(ship, id, seed, counts, limits) {
  const rand = rng(seed * 7919);
  let s = start(seed, rand, ship);
  check(s, 'start', id, limits);
  const helmAt = randomHelm(rand, counts);
  let bumps = 0;
  counts.perSeed.set(seed, { bumps: 0 });
  const steps = runSteps(limits.top ?? NaN);
  for (let i = 0; i < steps; i++) {
    const out = ship.step(s, helmAt(i, s), { world: WORLD, dt: DT });
    check(out.state, `step ${i}`, id, limits);
    s = out.state;
    if (out.events.some((e) => e.type === 'bump')) {
      bumps++;
      counts.totalBumps++;
      // The first bump of every seed is forced to reset in place, so every seed that bumps takes
      // that path (the per-seed bump floor is what guarantees it bumps); the rest are random.
      const pick = CHECKPOINTS[Math.floor(rand() * CHECKPOINTS.length)];
      const cp = /** @type {Checkpoint} */ (bumps === 1 ? 'none' : pick);
      const before = s;
      s = ship.resetAfterBump(s, cp, WORLD);
      check(s, `reset ${cp} after step ${i}`, id, limits);
      if (cp === 'none') {
        counts.resetsInPlace++;
        if (Math.hypot(s.pos.x - before.pos.x, s.pos.z - before.pos.z) <= 400) counts.nearResets++;
      }
    }
  }
  counts.perSeed.set(seed, { bumps });
  return { s, bumps };
}

/** @param {ShipState} s @returns {number} rudder toward the nearest world edge: out to sea */
function seaward(s) {
  const { x, z } = s.pos;
  const out = Math.abs(x) > Math.abs(z) ? Math.atan2(Math.sign(x), 0) : Math.atan2(0, Math.sign(z));
  let err = out - s.heading;
  err -= 2 * Math.PI * Math.round(err / (2 * Math.PI));
  return Math.max(-1, Math.min(1, err * 2));
}

/**
 * Full ahead from `s`, steering out to sea as a child would (#257: with the rudder held centred a
 * ship could bump to and fro along the coast beside the docks, and never be 200 m clear), a reset in place on any bump, until the ship is in open water (200 m
 * clear all round) more than 100 m from where it began, or the model's escape time is up.
 * @param {ShipModule} ship
 * @param {string} id
 * @param {ShipState} s
 * @param {Limits} limits
 * @returns {boolean} it reached open water
 */
function escapes(ship, id, s, limits) {
  const from = s.pos;
  for (let i = 0; i < escapeSeconds(limits.top ?? NaN) / DT; i++) {
    const out = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1, bank: seaward(s) }, { world: WORLD, dt: DT });
    s = out.events.some((e) => e.type === 'bump') ? ship.resetAfterBump(out.state, 'none', WORLD) : out.state;
    check(s, `escape step ${i}`, id, limits);
    if (openWater(s.pos.x, s.pos.z, 200) && Math.hypot(s.pos.x - from.x, s.pos.z - from.z) > 100) return true;
  }
  return false;
}

test('the time budget scales with the top speed, and no ship, however fast, runs for less than the base time', () => {
  assert.equal(runSteps(16), 15000);
  assert.equal(runSteps(18), 15000);
  assert.equal(runSteps(8), 30000);
  assert.equal(escapeSeconds(16), 120);
  assert.equal(escapeSeconds(18), 120);
  assert.equal(escapeSeconds(8), 240);
});

test('the escape check steers out to sea, toward the nearest world edge, and gives a trapped ship its time limit and no more (#257)', () => {
  /** @type {number[]} */
  const banks = [];
  /** A ship that never moves, whatever the helm says: a real trap. @type {ShipModule} */
  const trapped = { ...SHIP_DEFAULT, step: (state, input) => { banks.push(input.bank); return { state, events: [] }; } };
  // West coast, heading north: the nearest edge is west, a quarter turn to port.
  const s = SHIP_DEFAULT.spawn({ pos: { x: -11500, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false });
  const limits = { hull: hullOf('ship'), top: 16 };
  assert.equal(escapes(trapped, 'ship', s, limits), false);
  assert.equal(banks.length, Math.ceil(120 / DT));
  assert.notEqual(seaward(s), 0);
  assert.ok(banks.every((bank) => bank === seaward(s)), 'every step steers out to sea');
});

for (const { id, mod: ship } of SHIP_MODELS) for (let seed = 1; seed <= 12; seed++) {
  test(`${id === 'ship' ? '' : `${id}: `}fuzz seed ${seed}: random helm never leaves the world, never grounds, never gets stuck`, () => {
    const limits = { hull: hullOf(id), top: TOP_SPEED[id] };
    const { s, bumps } = fuzzRun(ship, id, seed, countsOf(id), limits);
    // Not stuck: full ahead, steering out to sea, reset in place on any bump, reaches open water.
    assert.ok(escapes(ship, id, s, limits), `reached open water from (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)}) after ${bumps} bumps`);
  });
}

// The floors hold for each model on its own counts: the same floors for every model, the
// default ship's exactly today's.
for (const { id } of SHIP_MODELS) {
  test(`${id === 'ship' ? '' : `${id}: `}the fuzz is not vacuous: it meets the shore often, and resets in place stay near the bump`, () => {
    const { totalBumps, resetsInPlace, nearResets, seekNegative, seekGarbage, perSeed } = countsOf(id);
    assert.ok(totalBumps >= 20, `${totalBumps} bumps across the seeds`);
    assert.ok(resetsInPlace >= 10, `${resetsInPlace} resets in place`);
    assert.ok(seekNegative >= 5, `${seekNegative} seek segments with a raw negative throttle`);
    assert.ok(seekGarbage >= 2, `${seekGarbage} seek segments with a NaN or infinite throttle`);
    assert.equal(perSeed.size, 12, 'every seed ran');
    for (const [seed, c] of perSeed) {
      assert.ok(c.bumps >= MIN_BUMPS, `seed ${seed}: ${c.bumps} bumps, floor ${MIN_BUMPS}`);
    }
    assert.equal(nearResets, resetsInPlace, 'every reset in place found open water within 400 m (never the harbor fallback)');
  });
}

/**
 * Ships nobody ships (#223): slower top speeds than any model's, and small hulls. Each is the
 * spec with a few numbers changed, and its literal hull, [half length, half beam].
 * @type {ReadonlyArray<{ readonly id: string; readonly spec: import('../js/vehicles/ship/models.js').ShipSpec; readonly feel: Partial<import('../types/contracts.js').ShipFeel>; readonly size: readonly [number, number]; readonly top: number }>}
 */
const PROBES = [
  { id: 'tug at 8 m/s', spec: TUG, feel: { vMax: 8 }, size: [15, 6], top: 8 },
  { id: 'tug at 11 m/s', spec: TUG, feel: { vMax: 11 }, size: [15, 6], top: 11 },
  { id: 'tug at 14 m/s', spec: TUG, feel: { vMax: 14 }, size: [15, 6], top: 14 },
  { id: 'cruise ship on a 15 x 7 hull', spec: CRUISE_SHIP, feel: {}, size: [15, 7], top: 16 },
  { id: 'cruise ship on a 25 x 6 hull', spec: CRUISE_SHIP, feel: {}, size: [25, 6], top: 16 },
  { id: 'tug with steerFloor 0.35 on a 17 x 6 hull', spec: TUG, feel: { steerFloor: 0.35 }, size: [17, 6], top: 16 },
];

// A slower model still meets the shore in every seed, by the same floor. And no reset traps a
// small hull beside the docks: steering out to sea always gets it clear.
for (const { id, spec, feel, size: [L, B], top } of PROBES) {
  test(`probe, ${id}: every seed meets the shore, and steering out to sea always reaches open water`, () => {
    const ship = createShip(SHIP_PADS, { ...spec, feel: { ...spec.feel, ...feel }, hull: { halfLength: L, halfBeam: B } }, SHIP_GUIDANCE);
    const limits = { hull: { halfLength: L, halfBeam: B, points: /** @type {ReadonlyArray<readonly [number, number]>} */ ([[L, 0], [-L, 0], [0, B], [0, -B], [0.6 * L, B], [0.6 * L, -B], [-0.6 * L, B], [-0.6 * L, -B]]) }, top };
    const counts = countsOf(`probe ${id}`);
    for (let seed = 1; seed <= 12; seed++) {
      const { s, bumps } = fuzzRun(ship, id, seed, counts, limits);
      assert.ok(bumps >= MIN_BUMPS, `seed ${seed}: ${bumps} bumps, floor ${MIN_BUMPS}`);
      assert.ok(escapes(ship, id, s, limits), `seed ${seed}: reached open water from (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
    }
  });
}

test('the world edge turns the ship back: full ahead into the open sea for 10 minutes stays inside', () => {
  /** @type {import('../types/contracts.js').WorldQuery} */
  const allWater = { ...WORLD, isWater: () => true };
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -3 * Math.PI / 4]) {
    let s = ship.spawn({ pos: { x: 9000 * Math.sin(heading), y: WATER_LEVEL, z: 9000 * Math.cos(heading) }, heading, airborne: false });
    for (let i = 0; i < 600 / DT; i++) {
      s = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: allWater, dt: DT }).state;
      assert.ok(Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) <= WORLD.halfSize - 50, `heading ${heading.toFixed(2)}, step ${i}`);
    }
  }
});

/** @type {import('../types/contracts.js').WorldQuery} */
const OPEN_SEA = { ...WORLD, isWater: () => true };

test('the hard clamp: 150 m from the edge heading straight out at full speed, the ship never gets within 100 m of the edge', () => {
  // Too close for the assist to turn it in time (its turning radius at full speed is about
  // 150 m), so the clamp 100 m inside the edge is what holds it.
  for (const heading of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
    const d = WORLD.halfSize - 150;
    let s = ship.spawn({ pos: { x: d * Math.sin(heading), y: WATER_LEVEL, z: d * Math.cos(heading) }, heading, airborne: false, speed: 16 });
    s = { ...s, throttle: 1 };
    let far = 0;
    for (let i = 0; i < 120 / DT; i++) {
      s = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: OPEN_SEA, dt: DT }).state;
      far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    }
    assert.ok(far <= WORLD.halfSize - 100, `heading ${heading.toFixed(2)}: reached ${far.toFixed(1)} m, the clamp is ${WORLD.halfSize - 100} m`);
    assert.ok(far > WORLD.halfSize - 101, `heading ${heading.toFixed(2)}: the run does reach the clamp (${far.toFixed(1)} m)`);
  }
});

test('the edge assist: from 3 km inside, full ahead straight out, the ship turns back by itself within 800 m of the edge and never touches the clamp', () => {
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -3 * Math.PI / 4]) {
    let s = ship.spawn({ pos: { x: 9000 * Math.sin(heading), y: WATER_LEVEL, z: 9000 * Math.cos(heading) }, heading, airborne: false });
    let far = 0;
    for (let i = 0; i < 600 / DT; i++) {
      s = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: OPEN_SEA, dt: DT }).state;
      far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    }
    assert.ok(far < WORLD.halfSize - 100 - 1, `heading ${heading.toFixed(2)}: reached ${far.toFixed(1)} m, at the clamp (${WORLD.halfSize - 100} m)`);
    assert.ok(far > WORLD.halfSize - 800, `heading ${heading.toFixed(2)}: the assist waits until 800 m from the edge (turned at ${far.toFixed(1)} m)`);
  }
});
