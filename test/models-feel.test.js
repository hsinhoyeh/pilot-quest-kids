// Vehicle models: the feel guard (docs/architecture/vehicle-models.md, Test strategy §3, M0).
// The airplane and ship property tables, run on every model of the registry with literal
// limits (never a model's own numbers), so a model's feel may differ but never makes the flight
// leave the limits a child relies on. Plus the factories: createAirplane(spec) and
// createShip(pads, spec) really fly the spec's feel and hull, and the default spec is today's
// tuning table itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY } from '../js/vehicles/registry.js';
import { AIRPLANE, createAirplane } from '../js/vehicles/airplane/index.js';
import { AIRLINER } from '../js/vehicles/airplane/models.js';
import {
  TUNING, classifyContact, createPlaneDynamics, edgeZone, resetAfterBump, stepPlane,
} from '../js/vehicles/airplane/dynamics.js';
import { createPlaneGauges, planeGauges } from '../js/vehicles/airplane/gauges.js';
import { SHIP, createShip } from '../js/vehicles/ship/index.js';
import { CRUISE_SHIP } from '../js/vehicles/ship/models.js';
import {
  TUNING as SHIP_TUNING, createShipDynamics, hullPoints, resetShipAfterBump, stepShip, waveAt,
} from '../js/vehicles/ship/dynamics.js';
import { createShipGauges, shipGauges } from '../js/vehicles/ship/gauges.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;

// Literal limits, the module-wide thresholds a model may not move (Q3).
const V_ROTATE = 40;
const V_MIN_AIR = 32;
const MAX_PITCH_DEG = 15;
const MAX_BANK_DEG = 30;
const CEILING = 1500;
// The speed step in js/vehicles/airplane/dynamics.js (accel = (throttle*vMax - speed)/speedTau
// - g*sin(pitch)) settles at vMax + speedTau*g*sin(15 deg) in a full dive; for the worst case of
// 110 + g*sin(15 deg)*30 ~ 186 m/s this limit is 190. The dive test below flies 180 s per model
// from the ceiling, is reset after each ground bump, and checks the peak it reaches stays under it.
const MAX_SPEED = 190;

const models = (/** @type {import('../types/contracts.js').VehicleId} */ v) =>
  (REGISTRY.find((e) => e.id === v)?.models ?? []).map((m) => ({ id: m.spec.id, module: m.module }));
const PLANES = models('airplane').map((m) => ({ id: m.id, module: /** @type {PlaneModule} */ (m.module) }));
const SHIPS = models('ship').map((m) => ({ id: m.id, module: /** @type {ShipModule} */ (m.module) }));

test('the guard runs on at least the default models', () => {
  assert.deepEqual(PLANES.map((m) => m.id).slice(0, 1), ['airplane']);
  assert.deepEqual(SHIPS.map((m) => m.id).slice(0, 1), ['ship']);
});

// ---- the factories ---------------------------------------------------------------------------

test('the default airplane is built from today\'s functions: the same step, reset and tuning', () => {
  assert.equal(AIRPLANE.step, stepPlane);
  assert.equal(AIRPLANE.resetAfterBump, resetAfterBump);
  assert.equal(AIRPLANE.gauges, planeGauges);
  assert.equal(AIRPLANE.modelId, AIRLINER.id);
  assert.equal(createAirplane(AIRLINER).step, stepPlane, 'the default spec reuses today\'s functions (no copy of TUNING)');
  assert.equal(createPlaneDynamics(TUNING).classifyContact({ airborne: true, sink: 2, gear: true, onRunway: true, speed: 50 })?.type,
    classifyContact({ airborne: true, sink: 2, gear: true, onRunway: true, speed: 50 })?.type);
  assert.equal(createPlaneDynamics(TUNING).edgeZone(120), edgeZone(120));
});

test('the default ship is built from today\'s functions: the same step core, reset search, hull and gauges', () => {
  assert.equal(SHIP.gauges, shipGauges);
  assert.equal(SHIP.modelId, CRUISE_SHIP.id);
  const d = createShipDynamics(SHIP_TUNING);
  assert.deepEqual(d.hullPoints(100, 200, 0.4), hullPoints(100, 200, 0.4));
  assert.deepEqual(d.waveAt(3.5, 10, 20), waveAt(3.5, 10, 20));
  const s = SHIP.spawn(HARBOR_SPAWN);
  assert.deepEqual(d.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX), stepShip(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX));
  assert.deepEqual(d.resetAfterBump(s, 'none', WORLD), resetShipAfterBump(s, 'none', WORLD));
});

test('createAirplane(spec) flies the spec\'s feel: top speed, gauge max and turn rate follow it; thresholds do not', () => {
  const probe = createAirplane({ ...AIRLINER, feel: { vMax: 100, kTurn: 2 } });
  assert.notEqual(probe.step, stepPlane);
  assert.equal(probe.guidance, AIRPLANE.guidance, 'the same co-pilot script');
  let a = /** @type {PlaneState} */ (AIRPLANE.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }));
  let b = a;
  for (let i = 0; i < 120 / DT; i++) {
    a = AIRPLANE.step(a, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).state;
    b = probe.step(b, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).state;
  }
  assert.ok(Math.abs(a.speed - 90) < 1, `today's plane tops out near 90 m/s (${a.speed.toFixed(2)})`);
  assert.ok(Math.abs(b.speed - 100) < 1, `the probe tops out near 100 m/s (${b.speed.toFixed(2)})`);
  assert.equal(probe.gauges(b, 'cruise')[0]?.max, 100);
  assert.equal(planeGauges(b, 'cruise')[0]?.max, 90);
  // Same bank, same speed: kTurn 2 turns at two thirds of kTurn 3.
  const banked = { ...a, speed: 60, bank: 20 * DEG, heading: 0 };
  // Idle throttle, so vMax (which differs) does not reach this step's speed.
  const da = AIRPLANE.step(banked, { ...NEUTRAL_INPUT, throttle: 0, bank: 0.5 }, CTX).state.heading;
  const db = probe.step(banked, { ...NEUTRAL_INPUT, throttle: 0, bank: 0.5 }, CTX).state.heading;
  assert.ok(Math.abs(db / da - 2 / 3) < 1e-9, `turn ratio ${db / da}`);
  // A threshold is not feel: the speed zone turns green at rotate speed (40 m/s) on both.
  assert.equal(createPlaneGauges({ ...TUNING, vMax: 100 })({ ...a, speed: 40 }, 'takeoff')[0]?.zone, 'green');
  assert.equal(createPlaneGauges({ ...TUNING, vMax: 100 })({ ...a, speed: 39.9 }, 'takeoff')[0]?.zone, 'yellow');
});

test('createShip(pads, spec) sails the spec\'s feel and hull; createShip(pads) is the cruise ship', () => {
  const probe = createShip(SHIP_PADS, { ...CRUISE_SHIP, feel: { vMax: 12 }, hull: { halfLength: 20, halfBeam: 5 } });
  assert.equal(createShip(SHIP_PADS).modelId, 'ship');
  assert.equal(probe.gauges(SHIP.spawn(HARBOR_SPAWN), 'cruise')[0]?.max, 12);
  assert.equal(createShipGauges(SHIP_TUNING)(SHIP.spawn(HARBOR_SPAWN), 'cruise')[0]?.max, 16);
  let s = /** @type {ShipState} */ (probe.spawn({ pos: { x: -11000, y: WATER_LEVEL, z: -5000 }, heading: Math.PI, airborne: false }));
  for (let i = 0; i < 60 / DT; i++) s = probe.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).state;
  assert.ok(Math.abs(s.speed - 12) < 0.1, `tops out at 12 m/s (${s.speed.toFixed(2)})`);
  // The hull: a 40 m long ship's bow point is 20 m ahead of its centre, the cruise ship's 40 m.
  assert.deepEqual(createShipDynamics({ ...SHIP_TUNING, halfLength: 20, halfBeam: 5 }).hullPoints(0, 0, 0)[0], [0, 20]);
  assert.deepEqual(hullPoints(0, 0, 0)[0], [0, 40]);
});

/**
 * The eight hull points the design names (bow, stern, both sides amidships, the four quarters),
 * worked out here, not with the code's hullPoints.
 * @param {number} x @param {number} z @param {number} h @param {number} L @param {number} B
 */
const hullOnWater = (x, z, h, L, B) => [[L, 0], [-L, 0], [0, B], [0, -B], [0.6 * L, B], [0.6 * L, -B], [-0.6 * L, B], [-0.6 * L, -B]]
  .every(([a, c]) => WORLD.isWater(x + Math.sin(h) * /** @type {number} */ (a) + Math.cos(h) * /** @type {number} */ (c),
    z + Math.cos(h) * /** @type {number} */ (a) - Math.sin(h) * /** @type {number} */ (c)));

test('createShip(pads, spec) carries the spec\'s hull into the module: at a spot where a 40 m bow is on land and a 20 m one is not, only the cruise ship bumps', () => {
  // Facing east toward the coast west of the harbor (a spot found by a scan with hullOnWater).
  const spot = { x: -10760, z: -3000, heading: Math.PI / 2 };
  assert.equal(hullOnWater(spot.x, spot.z, spot.heading, 40, 10), false, 'precondition: the 80 × 20 m hull touches land here');
  assert.equal(hullOnWater(spot.x, spot.z, spot.heading, 20, 5), true, 'precondition: a 40 × 10 m hull is afloat here');
  const small = createShip(SHIP_PADS, { ...CRUISE_SHIP, hull: { halfLength: 20, halfBeam: 5 } });
  const at = (/** @type {ShipModule} */ m) => /** @type {ShipState} */ (m.spawn({ pos: { x: spot.x, y: WATER_LEVEL, z: spot.z }, heading: spot.heading, airborne: false }));
  assert.deepEqual(SHIP.step(at(SHIP), NEUTRAL_INPUT, CTX).events, [{ type: 'bump', reason: 'shore' }], 'the cruise ship meets the shore');
  assert.deepEqual(small.step(at(small), NEUTRAL_INPUT, CTX).events, [], 'the smaller hull is afloat');
});

test('createShip(pads, spec) takes only the hull\'s sizes from spec.hull: an edge key smuggled in beside them changes nothing', () => {
  const sneaky = /** @type {import('../types/contracts.js').Hull} */ (/** @type {unknown} */ (
    Object.freeze({ halfLength: 40, halfBeam: 10, edgeHard: 10, edgeMargin: 50 })));
  const ship = createShip(SHIP_PADS, { ...CRUISE_SHIP, hull: sneaky });
  // 150 m from the east edge of an all-water world, heading straight out at full speed: the
  // edge assist (800 m) and the hard clamp (100 m from the edge) are the cruise ship's.
  const sea = { ...WORLD, isWater: () => true };
  let s = /** @type {ShipState} */ (ship.spawn({ pos: { x: WORLD.halfSize - 150, y: WATER_LEVEL, z: 0 }, heading: Math.PI / 2, airborne: false, speed: 16 }));
  let closest = Infinity;
  for (let i = 0; i < 60 / DT; i++) {
    s = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: sea, dt: DT }).state;
    closest = Math.min(closest, WORLD.halfSize - s.pos.x);
  }
  assert.ok(closest >= 100 - 1e-9, `came within ${closest.toFixed(1)} m of the edge`);
});

// ---- every airplane model ------------------------------------------------------------------

/**
 * @param {PlaneModule} mod
 * @param {Partial<PlaneState>} [over]
 * @returns {PlaneState}
 */
const flying = (mod, over = {}) => ({ ...mod.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }), ...over });

for (const { id, module: mod } of PLANES) {
  test(`${id}: full throttle on the runway reaches rotate speed (${V_ROTATE} m/s) within 20 s, still on the ground`, () => {
    let s = mod.spawn(HOME_RUNWAY_START);
    let i = 0;
    for (; i < 20 / DT && s.speed < V_ROTATE; i++) {
      const out = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX);
      assert.deepEqual(out.events, []);
      s = out.state;
    }
    assert.ok(s.speed >= V_ROTATE, `${s.speed.toFixed(1)} m/s after ${(i * DT).toFixed(1)} s`);
    assert.equal(s.onGround, true);
  });

  test(`${id}: releasing the controls levels the plane within 3 s`, () => {
    for (const over of [{ pitch: 15 * DEG }, { pitch: -15 * DEG, bank: 30 * DEG }, { bank: -30 * DEG }]) {
      let s = flying(mod, over);
      for (let i = 0; i < 3 / DT; i++) {
        const out = mod.step(s, { ...NEUTRAL_INPUT, throttle: 0.6 }, CTX);
        assert.deepEqual(out.events, []);
        s = out.state;
      }
      assert.ok(Math.abs(s.pitch) < 1 * DEG && Math.abs(s.bank) < 1 * DEG, `pitch ${s.pitch / DEG}°, bank ${s.bank / DEG}°`);
    }
  });

  test(`${id}: no stall: 60 s of idle throttle and full nose-up keeps the speed at or above ${V_MIN_AIR} m/s`, () => {
    let s = flying(mod, { pos: { x: 0, y: 1000, z: 0 }, pitch: 15 * DEG });
    for (let i = 0; i < 60 / DT; i++) {
      s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 0, pitch: 1 }, CTX).state;
      assert.ok(s.speed >= V_MIN_AIR, `${s.speed} m/s at tick ${i}`);
    }
    assert.equal(s.onGround, false);
  });

  test(`${id}: a full climb never goes more than 50 m over the ${CEILING} m ceiling`, () => {
    let s = flying(mod, { pos: { x: 0, y: 1300, z: 0 }, speed: 70 });
    let top = 0;
    for (let i = 0; i < 180 / DT; i++) {
      s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 }, CTX).state;
      top = Math.max(top, s.pos.y);
    }
    assert.ok(top <= CEILING + 50, `topped out at ${top.toFixed(1)} m`);
  });

  test(`${id}: the world edge turns the plane back, with no event`, () => {
    const edge = WORLD.halfSize - 1000;
    for (const [x, z, heading] of /** @type {Array<[number, number, number]>} */ ([[edge, 0, 90 * DEG], [-3000, edge, 0], [edge, edge, 45 * DEG]])) {
      let s = flying(mod, { pos: { x, y: 800, z }, heading, speed: 90 });
      let far = 0;
      for (let i = 0; i < 120 / DT; i++) {
        const out = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX);
        assert.deepEqual(out.events, []);
        s = out.state;
        far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
      }
      assert.ok(far < WORLD.halfSize, `from (${x}, ${z}): furthest ${far.toFixed(0)} m`);
    }
  });

  test(`${id}: full-throttle dives, nose-down and nose-up, from 1,500 m at 100 m/s stays under the speed limit`, () => {
    for (const pitch of [-1, 1]) {
      let s = flying(mod, { pos: { x: 0, y: CEILING, z: 0 }, heading: 0, speed: 100 });
      let peak = 0;
      for (let i = 0; i < 180 / DT; i++) {
        const out = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1, pitch }, CTX);
        s = out.events.some((e) => e.type === 'bump') ? mod.resetAfterBump(out.state, 'none', WORLD) : out.state;
        peak = Math.max(peak, s.speed);
      }
      assert.ok(peak <= MAX_SPEED, `pitch ${pitch}: peak ${peak.toFixed(2)} m/s`);
    }
  });

  test(`${id}: 100 seeded random input streams stay finite and inside the pitch, bank, altitude and speed limits`, () => {
    for (let seed = 1; seed <= 100; seed++) {
      const rand = rng(seed);
      const span = WORLD.halfSize - 200;
      let s = flying(mod, {
        pos: { x: span * (2 * rand() - 1), y: 400 + 1100 * rand(), z: span * (2 * rand() - 1) },
        heading: Math.PI * (2 * rand() - 1), speed: V_MIN_AIR + 60 * rand(),
      });
      /** @type {ControlInput} */
      let input = NEUTRAL_INPUT;
      for (let i = 0; i < 600; i++) {
        if (i % 30 === 0) input = { throttle: rand(), pitch: 2 * rand() - 1, bank: 2 * rand() - 1, flaps: rand() < 0.5, gear: rand() < 0.5 };
        const out = mod.step(s, input, CTX);
        s = out.events.some((e) => e.type === 'bump') ? mod.resetAfterBump(out.state, 'none', WORLD) : out.state;
        const where = `seed ${seed}, tick ${i}`;
        for (const v of [s.pos.x, s.pos.y, s.pos.z, s.heading, s.pitch, s.bank, s.speed]) assert.ok(Number.isFinite(v), where);
        assert.ok(Math.abs(s.pitch) <= MAX_PITCH_DEG * DEG + 1e-12, `${where}: pitch`);
        assert.ok(Math.abs(s.bank) <= MAX_BANK_DEG * DEG + 1e-12, `${where}: bank`);
        assert.ok(s.pos.y <= CEILING + 50, `${where}: altitude ${s.pos.y}`);
        assert.ok(s.speed <= MAX_SPEED, `${where}: speed ${s.speed}`);
        if (!s.onGround) assert.ok(s.speed >= V_MIN_AIR, `${where}: below the floor`);
      }
    }
  });
}

// ---- every ship model ------------------------------------------------------------------------

/**
 * A ship in the open sea west of the harbor, heading south, after `seconds` at `throttle` and `rudder`.
 * @param {ShipModule} mod
 * @param {number} throttle
 * @param {number} rudder
 * @param {number} seconds
 */
function sail(mod, throttle, rudder, seconds) {
  let s = /** @type {ShipState} */ (mod.spawn({ pos: { x: -11000, y: WATER_LEVEL, z: -5000 }, heading: Math.PI, airborne: false }));
  for (let i = 0; i < seconds / DT; i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle, bank: rudder }, CTX).state;
  return s;
}

/**
 * The turn rate (rad/s) at a steady speed, measured over one second of full rudder.
 * @param {ShipModule} mod
 * @param {number} throttle
 */
function turnRate(mod, throttle) {
  let s = sail(mod, throttle, 0, 60);
  s = { ...s, rudder: 1 };
  const h0 = s.heading;
  for (let i = 0; i < 1 / DT; i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle, bank: 1 }, CTX).state;
  return Math.abs(Math.atan2(Math.sin(s.heading - h0), Math.cos(s.heading - h0))); // across the ±π wrap
}

for (const { id, module: mod } of SHIPS) {
  test(`${id}: more throttle is faster, and the speed never goes backwards or past 20 m/s`, () => {
    const [idle, quarter, half, full] = [0, 0.25, 0.5, 1].map((t) => sail(mod, t, 0, 60).speed);
    assert.equal(idle, 0, 'idle: stopped');
    assert.ok(Number(quarter) > 0 && Number(half) > Number(quarter) && Number(full) > Number(half), `${quarter} < ${half} < ${full}`);
    assert.ok(Number(full) <= 20, `top speed ${full}`);
  });

  test(`${id}: the turn rate grows with speed, and a stopped ship still turns`, () => {
    const stopped = turnRate(mod, 0);
    const half = turnRate(mod, 0.5);
    const full = turnRate(mod, 1);
    assert.ok(stopped > 0, 'the bow thruster turns a stopped ship');
    assert.ok(half > stopped && full > half, `${stopped} < ${half} < ${full}`);
    assert.ok(full < 10 * DEG, `at most 10°/s (${full / DEG}°/s)`);
  });
}
