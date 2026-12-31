// Vehicle models: every feel key reaches the built module (#186). A key that is in the allowlist
// but ignored by the factory or the dynamics would pass the allowlist test and tsc, and a model
// that sets it would feel like the default. For each key of PlaneFeel and ShipFeel, and for the
// ship's hull size (the reset search budget), build the default spec with that one key changed
// and measure a behaviour only that key moves. The expected numbers are worked out here from the
// formulas in the design (a rate times a time, an exponential approach), never read from the
// code under test; the changed values lie inside the ranges test/models.test.js allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createAirplane } from '../js/vehicles/airplane/index.js';
import { AIRLINER } from '../js/vehicles/airplane/models.js';
import { createShip } from '../js/vehicles/ship/index.js';
import { CRUISE_SHIP } from '../js/vehicles/ship/models.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { FEEL_KEYS } from './support/feel-keys.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

/** @typedef {import('../types/contracts.js').PlaneFeel} PlaneFeel */
/** @typedef {import('../types/contracts.js').ShipFeel} ShipFeel */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;

/** The airplane with one feel key changed. @param {Partial<PlaneFeel>} feel */
const plane = (feel) => createAirplane({ ...AIRLINER, feel });
/** The ship with one feel key changed, or a hull. @param {Partial<ShipFeel>} feel @param {import('../types/contracts.js').Hull} [hull] */
const ship = (feel, hull) => createShip(SHIP_PADS, hull ? { ...CRUISE_SHIP, feel, hull } : { ...CRUISE_SHIP, feel });

/**
 * A plane in the air, level, at `speed`, mid-world.
 * @param {PlaneModule} m
 * @param {Partial<PlaneState>} [over]
 */
const flying = (m, over = {}) => /** @type {PlaneState} */ ({
  ...m.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }), ...over,
});

/**
 * A ship in open sea (the spot the other model tests sail from), heading π.
 * @param {ShipModule} m
 * @param {Partial<ShipState>} [over]
 */
const sailing = (m, over = {}) => /** @type {ShipState} */ ({
  ...m.spawn({ pos: { x: -11000, y: WATER_LEVEL, z: -5000 }, heading: Math.PI, airborne: false }), ...over,
});

/**
 * @template {import('../types/contracts.js').BaseVehicleState} S
 * @param {import('../types/contracts.js').VehicleModule<S>} m
 * @param {S} start
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 * @param {number} seconds
 * @returns {S}
 */
function run(m, start, input, seconds) {
  let s = start;
  for (let i = 0; i < Math.round(seconds / DT); i++) s = m.step(s, { ...NEUTRAL_INPUT, ...input }, CTX).state;
  return s;
}

/** The signed angle from a to b, across the ±π wrap. @param {number} a @param {number} b */
const turned = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

// ---- the allowlist is covered ------------------------------------------------------------------
// The keys come from test/support/feel-keys.js, the allowlist test/models.test.js checks every
// spec against, which `tsc` ties to PlaneFeel and ShipFeel. `COVERED` lists the keys the cases
// below change: a key in the allowlist with no case here fails the last test of this section.

/** @type {{ airplane: string[]; ship: string[] }} */
const COVERED = { airplane: [], ship: [] };
/**
 * @param {'airplane' | 'ship'} vehicle
 * @param {string} key
 * @param {() => void} body
 */
function covers(vehicle, key, body) {
  COVERED[vehicle].push(key);
  test(`${vehicle} feel key ${key} reaches the built module`, body);
}

/**
 * The measured value lies within `tol` of the number the formula gives, for the default and for
 * the changed key.
 * @param {number} got
 * @param {number} want
 * @param {number} tol
 * @param {string} what
 */
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got} is not within ${tol} of ${want}`);

// ---- airplane ----------------------------------------------------------------------------------

covers('airplane', 'vMax', () => {
  // Full throttle for 120 s, many time constants: the speed settles at vMax.
  near(run(plane({}), flying(plane({})), { throttle: 1 }, 120).speed, 90, 0.5, 'default top speed');
  const m = plane({ vMax: 100 });
  near(run(m, flying(m), { throttle: 1 }, 120).speed, 100, 0.5, 'top speed with vMax 100');
});

covers('airplane', 'speedTau', () => {
  // Level, full throttle, 5 s: speed = vMax - (vMax - 60)·exp(-5 / tau) = 90 - 30·exp(-5 / tau).
  const at = (/** @type {PlaneModule} */ m) => run(m, flying(m), { throttle: 1 }, 5).speed;
  near(at(plane({})), 90 - 30 * Math.exp(-5 / 20), 0.3, 'default, tau 20');
  near(at(plane({ speedTau: 10 })), 90 - 30 * Math.exp(-5 / 10), 0.3, 'tau 10');
});

covers('airplane', 'pitchRateDeg', () => {
  // Full nose-up for 0.5 s from level: the nose rises at pitchRateDeg °/s, below the 15° limit.
  const at = (/** @type {PlaneModule} */ m) => run(m, flying(m), { throttle: 0.7, pitch: 1 }, 0.5).pitch / DEG;
  near(at(plane({})), 10 * 0.5, 0.05, 'default, 10 °/s');
  near(at(plane({ pitchRateDeg: 5 })), 5 * 0.5, 0.05, '5 °/s');
});

covers('airplane', 'bankRateDeg', () => {
  // Full bank input for 0.4 s from level: the roll rises at bankRateDeg °/s, below the 30° limit.
  const at = (/** @type {PlaneModule} */ m) => run(m, flying(m), { throttle: 0.7, bank: 1 }, 0.4).bank / DEG;
  near(at(plane({})), 45 * 0.4, 0.05, 'default, 45 °/s');
  near(at(plane({ bankRateDeg: 25 })), 25 * 0.4, 0.05, '25 °/s');
});

covers('airplane', 'kTurn', () => {
  // In the air the yaw rate is kTurn·g·tan(bank)/speed: one step at the same bank and speed turns
  // the heading in proportion to kTurn.
  const at = (/** @type {PlaneModule} */ m) => {
    const s = flying(m, { bank: 20 * DEG });
    return turned(s.heading, m.step(s, { ...NEUTRAL_INPUT, throttle: 0.7 }, CTX).state.heading);
  };
  assert.ok(at(plane({})) > 0, 'a positive bank turns the heading up');
  near(at(plane({ kTurn: 2 })) / at(plane({})), 2 / 3, 1e-9, 'heading change, kTurn 2 against 3');
});

test('airplane kTurn also sets the world-edge zone: at 120 m/s the edge assist starts where the zone says', () => {
  // The zone is (1 + √½)·R + the roll-in + 100 m, never under 1,000 m, with R = v² / (kTurn·g·tan 30°).
  // At 120 m/s: 1,706 m for kTurn 3 and 2,430 m for kTurn 2. A plane 2,000 m in from the east
  // edge, heading out, is outside the first zone and inside the second.
  const zone = (/** @type {number} */ k) => {
    const R = (120 * 120) / (k * 9.81 * Math.tan(30 * DEG));
    return (1 + Math.SQRT1_2) * R + 120 * 2 * 30 / 45 + 100;
  };
  assert.ok(zone(3) < 2000 && zone(2) > 2000, `precondition: zones ${zone(3).toFixed(0)} and ${zone(2).toFixed(0)} m around 2,000 m`);
  const bankAfterStep = (/** @type {PlaneModule} */ m) => {
    const s = flying(m, { pos: { x: WORLD.halfSize - 2000, y: 800, z: 0 }, heading: Math.PI / 2, speed: 120 });
    return m.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).state.bank;
  };
  assert.equal(bankAfterStep(plane({})), 0, 'kTurn 3: outside the zone, the pilot\'s centred stick stands');
  assert.ok(Math.abs(bankAfterStep(plane({ kTurn: 2 }))) > 0, 'kTurn 2: inside the wider zone, the assist banks the plane');
});

test('airplane bankRateDeg also sets the world-edge zone: at 120 m/s the roll-in part of the zone moves with it', () => {
  // Zone = (1 + √½)·R + 120 · 2 · 30 / bankRateDeg + 100 m, with R = 120² / (3·g·tan 30°) = 847.5 m.
  // So 1,446.8 + 100 + 160 = 1,706.8 m at 45 °/s, 1,834.8 m at 25 °/s and 1,666.8 m at 60 °/s.
  const bankAfterStep = (/** @type {PlaneModule} */ m, /** @type {number} */ inFromEdge) => {
    const s = flying(m, { pos: { x: WORLD.halfSize - inFromEdge, y: 800, z: 0 }, heading: Math.PI / 2, speed: 120 });
    return m.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).state.bank;
  };
  // 1,770 m in from the edge: outside the 45 °/s zone, inside the 25 °/s zone.
  assert.equal(bankAfterStep(plane({}), 1770), 0, 'default 45 °/s: outside the zone, the stick stands');
  assert.ok(Math.abs(bankAfterStep(plane({ bankRateDeg: 25 }), 1770)) > 0, '25 °/s: inside the longer zone, the assist banks the plane');
  // 1,690 m in: inside the 45 °/s zone, outside the 60 °/s zone.
  assert.ok(Math.abs(bankAfterStep(plane({}), 1690)) > 0, 'default 45 °/s: inside the zone, the assist banks the plane');
  assert.equal(bankAfterStep(plane({ bankRateDeg: 60 }), 1690), 0, '60 °/s: outside the shorter zone, the stick stands');
});

// ---- ship --------------------------------------------------------------------------------------

covers('ship', 'vMax', () => {
  const at = (/** @type {ShipModule} */ m) => run(m, sailing(m), { throttle: 1 }, 90).speed;
  near(at(ship({})), 16, 0.1, 'default top speed');
  near(at(ship({ vMax: 12 })), 12, 0.1, 'top speed with vMax 12');
});

covers('ship', 'speedTau', () => {
  // From stopped at full throttle, 4 s: speed = vMax·(1 - exp(-4 / tau)).
  const at = (/** @type {ShipModule} */ m) => run(m, sailing(m), { throttle: 1 }, 4).speed;
  near(at(ship({})), 16 * (1 - Math.exp(-4 / 8)), 0.1, 'default, tau 8');
  near(at(ship({ speedTau: 4 })), 16 * (1 - Math.exp(-4 / 4)), 0.1, 'tau 4');
});

/** At top speed with the rudder already hard over, for one second of full rudder. @param {ShipModule} m */
const hardOver = (m) => {
  const s = sailing(m, { speed: 16, throttle: 1, rudder: 1 });
  return { s, after: run(m, s, { throttle: 1, bank: 1 }, 1) };
};

covers('ship', 'maxTurnDeg', () => {
  // At full speed with full rudder the ship turns maxTurnDeg °/s.
  const at = (/** @type {ShipModule} */ m) => { const { s, after } = hardOver(m); return Math.abs(turned(s.heading, after.heading)) / DEG; };
  near(at(ship({})), 6, 0.01, 'default, 6 °/s');
  near(at(ship({ maxTurnDeg: 4 })), 4, 0.01, '4 °/s');
});

covers('ship', 'steerFloor', () => {
  // Stopped, with full rudder, the ship turns steerFloor × maxTurnDeg (6 °/s) per second.
  const at = (/** @type {ShipModule} */ m) => {
    const s = sailing(m, { rudder: 1 });
    return Math.abs(turned(s.heading, run(m, s, { bank: 1 }, 1).heading)) / DEG;
  };
  near(at(ship({})), 0.25 * 6, 0.01, 'default, floor 0.25');
  near(at(ship({ steerFloor: 0.4 })), 0.4 * 6, 0.01, 'floor 0.4');
});

covers('ship', 'rudderRate', () => {
  // The rudder travels rudderRate per second toward the input: 0.2 s from centre, full input.
  const at = (/** @type {ShipModule} */ m) => run(m, sailing(m), { bank: 1 }, 0.2).rudder;
  near(at(ship({})), 1.5 * 0.2, 1e-9, 'default, 1.5 per second');
  near(at(ship({ rudderRate: 2 })), 2 * 0.2, 1e-9, '2 per second');
});

covers('ship', 'heelMaxDeg', () => {
  // The ship heels heelMaxDeg into a full-rudder turn at full speed, on top of the wave roll,
  // which is the same for both (same tick, same place, same heading).
  const roll = (/** @type {ShipModule} */ m) => hardOver(m).after.bank / DEG;
  near(roll(ship({ heelMaxDeg: 4 })) - roll(ship({})), 4 - 2, 1e-6, 'heel 4° against 2°');
});

test("ship vMax also scales the steering way: at 12 m/s on a vMax 12 ship the way is 1, not the default's 0.75", () => {
  // Hard rudder for 1 s at 12 m/s on full throttle (the speed holds): rate = 6 °/s · (0.25 + 0.75 · way).
  // vMax 12: way 1, 6 °/s. (With the default 16 the way is 0.75 and the rate 6 · 0.8125 = 4.875 °/s.)
  const at = (/** @type {ShipModule} */ m) => {
    const s = sailing(m, { speed: 12, throttle: 1, rudder: 1 });
    return Math.abs(turned(s.heading, run(m, s, { throttle: 1, bank: 1 }, 1).heading)) / DEG;
  };
  near(at(ship({ vMax: 12 })), 6, 0.01, 'vMax 12, way 1');
});

test('every feel key of both vehicles has a case in this file', () => {
  assert.deepEqual([...COVERED.airplane].sort(), [...FEEL_KEYS.airplane].sort());
  assert.deepEqual([...COVERED.ship].sort(), [...FEEL_KEYS.ship].sort());
});

// ---- the hull and the reset budget -------------------------------------------------------------

const BUDGET = 16000;
/**
 * The reset search starts a candidate spot only while the most one spot can cost is left of the
 * 16,000 queries. For a hull of half length L that is the open-water test (the centre and
 * ceil((L + 40) / 20) rings of 48), 16 headings of 30 steps × 3 points, and 8 hull points.
 * @param {number} halfLength
 */
const spotWorst = (halfLength) => 1 + Math.ceil((halfLength + 40) / 20) * 48 + 16 * 30 * 3 + 8;

/**
 * An `isWater` that answers by its own query count: `fails` spots that fail on the last query of
 * their open-water test (`ring` queries), then `misses` that fail at the centre, then one spot
 * that costs the most a success can (every heading's 90 queries, then the 8 hull points).
 * @param {number} ring queries of one open-water test
 * @param {number} fails
 * @param {number} misses
 * @returns {(x: number, z: number) => boolean}
 */
function scripted(ring, fails, misses) {
  let q = 0;
  return () => {
    const i = q++;
    if (i < fails * ring) return i % ring !== ring - 1;
    const j = i - fails * ring;
    if (j < misses) return false;
    const k = j - misses - ring;
    if (k < 0) return true;
    return !(k < 15 * 90 && k % 90 === 89);
  };
}

test('ship hull size reaches the reset budget: a 20 × 5 m hull\'s worst-case spot is found, which a 40 m hull\'s reserve would have skipped', () => {
  const HOME = /** @type {const} */ ({ pos: { x: -7777, y: WATER_LEVEL, z: 5555 }, heading: 1.25, airborne: false });
  const attempt = (/** @type {ShipModule} */ m, /** @type {number} */ ring, /** @type {number} */ fails, /** @type {number} */ misses) => {
    let n = 0;
    const isWater = scripted(ring, fails, misses);
    const world = { ...WORLD, distanceToShore: () => 5000, harborSpawn: HOME, isWater: (/** @type {number} */ x, /** @type {number} */ z) => { n++; return isWater(x, z); } };
    const s = m.resetAfterBump({ ...sailing(m, { pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0 }), tick: 7 }, 'none', world);
    return { home: s.pos.x === HOME.pos.x && s.pos.z === HOME.pos.z, n };
  };
  // A half length of 20 m: 3 rings, so an open-water test is 145 queries and a spot costs at most 1,593.
  assert.equal(spotWorst(20), 1593);
  assert.equal(spotWorst(40), 1641);
  const small = ship({}, { halfLength: 20, halfBeam: 5 });
  const fails = 95;
  const fits = BUDGET - spotWorst(20) - fails * 145; // 632 misses: the spot starts with exactly its cost left
  const found = attempt(small, 145, fails, fits);
  assert.equal(found.home, false, 'the small hull\'s worst-case spot is started and found');
  assert.equal(found.n, BUDGET, 'it ends on exactly the budget');
  const late = attempt(small, 145, fails, fits + 1);
  assert.equal(late.home, true, 'one query later the spot is not started');
  assert.equal(late.n, BUDGET - spotWorst(20) + 1);
});
