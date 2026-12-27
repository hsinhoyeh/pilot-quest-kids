// Ship dynamics (#68, ship slice 2): a pure fixed-step model. Throttle sets a target speed the
// ship approaches slowly, the rudder turns it slowly (faster with way on, a bow thruster's
// worth when stopped), a gentle wave bob that is a pure function of time and position, no
// failure, and touching the shore or a pier is a gentle bump with a reset keyed by the
// co-pilot's checkpoint (#34). The registry entry stays unavailable until #72.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY, spawnVehicle } from '../js/vehicles/registry.js';
import { SHIP } from '../js/vehicles/ship/index.js';
import { TUNING, waveAt } from '../js/vehicles/ship/dynamics.js';
import { HARBOR, HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { rng } from './support/rng.js';
import { HULL, hullAfloat, hullOnLand, hullPointAt } from './support/ship-hull.js';

/** @typedef {import('../types/contracts.js').Checkpoint} Checkpoint */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */

const DEG = Math.PI / 180;
const ship = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (SHIP);

/**
 * @param {number} throttle
 * @param {number} rudder
 * @returns {ControlInput}
 */
const helm = (throttle, rudder) => ({ ...NEUTRAL_INPUT, throttle, bank: rudder });

/**
 * A ship at a pose, cruising at `speed` with the throttle matching it.
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @param {number} [speed]
 * @returns {ShipState}
 */
function shipAt(x, z, heading, speed = 0) {
  return {
    ...ship.spawn({ pos: { x, y: WATER_LEVEL, z }, heading, airborne: false, speed }),
    throttle: speed / TUNING.vMax,
  };
}

/**
 * Runs `n` steps. On a bump, resets the way the app does (js/app/flight.js), at `checkpoint`.
 * @param {ShipState} s
 * @param {number} n
 * @param {(i: number, s: ShipState) => ControlInput} input
 * @param {{ world?: WorldQuery; checkpoint?: Checkpoint; each?: (s: ShipState, events: readonly SimEvent[]) => void; stopOnBump?: boolean }} [opt]
 * @returns {{ state: ShipState; events: SimEvent[]; bumps: number; beforeBump: ShipState | null }}
 */
function run(s, n, input, opt = {}) {
  const world = opt.world ?? WORLD;
  /** @type {SimEvent[]} */
  const events = [];
  let bumps = 0;
  /** @type {ShipState | null} */
  let beforeBump = null;
  for (let i = 0; i < n; i++) {
    const prev = s;
    const out = ship.step(s, input(i, s), { world, dt: DT });
    events.push(...out.events);
    s = out.state;
    opt.each?.(s, out.events);
    if (out.events.some((e) => e.type === 'bump')) {
      bumps++;
      beforeBump ??= prev;
      if (opt.stopOnBump) break;
      s = ship.resetAfterBump(s, opt.checkpoint ?? 'none', world);
    }
  }
  return { state: s, events, bumps, beforeBump };
}

/**
 * Every point of the 80 × 20 m hull on water. The hull is written out in the test
 * (test/support/ship-hull.js), not taken from dynamics.js, so a smaller hull in the code fails.
 * @param {WorldQuery} world
 * @param {ShipState} s
 * @returns {boolean}
 */
const afloat = hullAfloat;

/**
 * Open water: the centre and a ring of `r` metres around it are all sea.
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @param {number} r
 * @returns {boolean}
 */
function openWater(world, x, z, r) {
  if (!world.isWater(x, z)) return false;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    if (!world.isWater(x + r * Math.sin(a), z + r * Math.cos(a))) return false;
  }
  return true;
}

/**
 * @param {number} a radians
 * @returns {number} in (-π, π]
 */
function wrap(a) {
  let w = a % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  if (w <= -Math.PI) w += 2 * Math.PI;
  return w;
}

/** The quay's straight coast runs north-south at x = HARBOR.quay.x for z in [-6500, -4000]. */
const QX = HARBOR.quay.x;
const QZ = HARBOR.quay.z;
/** A test pier: 120 m long, 16 m wide, out from the quay 300 m north of the harbor spawn. */
const PIER = { x0: QX - 120, x1: QX, z: QZ + 300, half: 8 };

/** The real world plus a pier: land only where `isWater` says so (distanceToShore does not know it). */
/** @type {WorldQuery} */
const PIER_WORLD = {
  ...WORLD,
  isWater: (x, z) => WORLD.isWater(x, z) && !(x >= PIER.x0 && x <= PIER.x1 && Math.abs(z - PIER.z) <= PIER.half),
};

/** All sea everywhere, the harbor spawn included. */
/** @type {WorldQuery} */
const ALL_WATER = { ...WORLD, isWater: () => true, distanceToShore: () => 5000 };

// ---- registry, spawn, controls ------------------------------------------------

test('registry: ship carries its module and stays unavailable until #72', () => {
  const entry = REGISTRY.find((e) => e.id === 'ship');
  assert.equal(entry?.available, false);
  assert.equal(entry?.module, SHIP);
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN), null, 'still cannot spawn from the start screen');
});

test('ship: id, model and controls are throttle and rudder only', () => {
  assert.equal(SHIP.id, 'ship');
  assert.equal(SHIP.modelId, 'ship');
  assert.deepEqual([...SHIP.controls].sort(), ['rudder', 'throttle']);
});

test('ship: spawns at the harbor, afloat, stopped, throttle idle, rudder centred', () => {
  const s = ship.spawn(HARBOR_SPAWN);
  assert.deepEqual(s.pos, HARBOR_SPAWN.pos);
  assert.equal(s.heading, HARBOR_SPAWN.heading);
  assert.equal(s.speed, 0);
  assert.equal(s.throttle, 0);
  assert.equal(s.rudder, 0);
  assert.equal(s.onGround, true, 'on the water, not airborne');
  assert.equal(s.tick, 0);
  assert.ok(afloat(WORLD, s), 'every hull point is on water at the harbor spawn');
});

test('step does not mutate its arguments and counts ticks', () => {
  const s = Object.freeze(shipAt(HARBOR_SPAWN.pos.x, HARBOR_SPAWN.pos.z, HARBOR.heading, 8));
  const input = Object.freeze(helm(1, 1));
  const before = JSON.stringify({ s, input });
  const out = ship.step(s, input, { world: WORLD, dt: DT });
  assert.notEqual(out.state, s);
  assert.equal(out.state.tick, s.tick + 1);
  assert.equal(JSON.stringify({ s, input }), before);
});

// ---- speed response -----------------------------------------------------------

/** From a speed, hold a throttle for some seconds; the speed lands in [lo, hi] × vMax. */
const SPEED_CASES = [
  { name: 'full throttle from a stop, 1 s: barely moving', from: 0, throttle: 1, s: 1, lo: 0.01, hi: 0.2 },
  { name: 'full throttle from a stop, 5 s: still building', from: 0, throttle: 1, s: 5, lo: 0.3, hi: 0.65 },
  { name: 'full throttle from a stop, 60 s: at full speed', from: 0, throttle: 1, s: 60, lo: 0.99, hi: 1 },
  { name: 'half throttle from a stop, 60 s: half speed', from: 0, throttle: 0.5, s: 60, lo: 0.49, hi: 0.51 },
  { name: 'throttle cut at full speed, 1 s: still carrying way', from: 1, throttle: 0, s: 1, lo: 0.8, hi: 1 },
  { name: 'throttle cut at full speed, 60 s: stopped', from: 1, throttle: 0, s: 60, lo: 0, hi: 0.01 },
  { name: 'throttle above 1 is clamped', from: 0, throttle: 7, s: 60, lo: 0.99, hi: 1 },
  { name: 'negative throttle is clamped to idle (no reverse)', from: 0.5, throttle: -3, s: 60, lo: 0, hi: 0.01 },
];
for (const c of SPEED_CASES) {
  test(`speed response: ${c.name}`, () => {
    // Out in the open sea north of the harbor, heading north along the coast.
    const s0 = shipAt(HARBOR_SPAWN.pos.x - 400, HARBOR_SPAWN.pos.z, 0, c.from * TUNING.vMax);
    const { state, bumps } = run(s0, Math.round(c.s / DT), () => helm(c.throttle, 0), { world: ALL_WATER });
    assert.equal(bumps, 0);
    const f = state.speed / TUNING.vMax;
    assert.ok(f >= c.lo && f <= c.hi, `speed ${f.toFixed(3)} × vMax not in [${c.lo}, ${c.hi}]`);
    assert.ok(state.speed >= 0, 'never goes backwards');
  });
}

// The design doc's numbers, in absolute units (the tables above are relative to TUNING).
test('top speed: 16 m/s after 60 s at full throttle', () => {
  const { state } = run(shipAt(0, 0, 0, 0), Math.round(60 / DT), () => helm(1, 0), { world: ALL_WATER });
  assert.ok(state.speed > 15.9 && state.speed <= 16, `${state.speed.toFixed(3)} m/s`);
});

test('speed lag: 8 s, so 63 % of the 16 m/s target after 8 s at full throttle from a stop', () => {
  const { state } = run(shipAt(0, 0, 0, 0), Math.round(8 / DT), () => helm(1, 0), { world: ALL_WATER });
  const expected = 16 * (1 - Math.exp(-1)); // 10.11 m/s
  assert.ok(Math.abs(state.speed - expected) < 0.05, `${state.speed.toFixed(3)} m/s, expected ${expected.toFixed(3)}`);
});

test('turn rate: 6°/s at full rudder and full speed', () => {
  // Full rudder for 2 s first, so the rudder has reached full; then measure one second.
  const settled = run(shipAt(0, 0, 0, 16), Math.round(2 / DT), () => helm(1, 1), { world: ALL_WATER }).state;
  const after = run(settled, Math.round(1 / DT), () => helm(1, 1), { world: ALL_WATER }).state;
  const rate = wrap(after.heading - settled.heading) / DEG;
  assert.ok(Math.abs(rate - 6) < 0.01, `${rate.toFixed(3)}°/s`);
});

test('speed rises and falls monotonically toward the throttle target (no overshoot)', () => {
  let s = shipAt(0, 0, 0, 0);
  let last = 0;
  for (let i = 0; i < 40 / DT; i++) {
    s = ship.step(s, helm(0.8, 0), { world: ALL_WATER, dt: DT }).state;
    assert.ok(s.speed >= last && s.speed <= 0.8 * TUNING.vMax + 1e-9, `step ${i}: ${s.speed}`);
    last = s.speed;
  }
});

// ---- turning ------------------------------------------------------------------

/** Heading change after holding the rudder for `s` seconds, in multiples of maxTurnDeg × s. */
const TURN_CASES = [
  { name: 'full right at full speed', speed: 1, rudder: 1, s: 10, lo: 0.85, hi: 1 },
  { name: 'full left at full speed', speed: 1, rudder: -1, s: 10, lo: -1, hi: -0.85 },
  { name: 'half right at full speed', speed: 1, rudder: 0.5, s: 10, lo: 0.42, hi: 0.5 },
  { name: 'rudder centred at full speed: straight', speed: 1, rudder: 0, s: 10, lo: -1e-9, hi: 1e-9 },
  { name: 'full right at half speed: slower', speed: 0.5, rudder: 1, s: 10, lo: 0.5, hi: 0.66 },
  { name: 'full right while stopped: bow thruster only', speed: 0, rudder: 1, s: 10, lo: 0.85 * TUNING.steerFloor, hi: TUNING.steerFloor },
  { name: 'rudder beyond full is clamped', speed: 1, rudder: 9, s: 10, lo: 0.85, hi: 1 },
];
for (const c of TURN_CASES) {
  test(`turning: ${c.name}`, () => {
    const s0 = shipAt(0, 0, 0, c.speed * TUNING.vMax);
    const { state } = run(s0, Math.round(c.s / DT), () => helm(c.speed, c.rudder), { world: ALL_WATER });
    const turned = wrap(state.heading - s0.heading) / (TUNING.maxTurnDeg * DEG * c.s);
    assert.ok(turned >= c.lo && turned <= c.hi, `turned ${turned.toFixed(3)} × max not in [${c.lo}, ${c.hi}]`);
  });
}

test('turning is slow: one second of full rudder at full speed turns less than maxTurnDeg', () => {
  const s0 = shipAt(0, 0, 0, TUNING.vMax);
  const { state } = run(s0, Math.round(1 / DT), () => helm(1, 1), { world: ALL_WATER });
  const d = wrap(state.heading - s0.heading) / DEG;
  assert.ok(d > 0 && d < TUNING.maxTurnDeg, `${d.toFixed(2)}°`);
  assert.ok(TUNING.maxTurnDeg <= 8, 'a slow turn rate');
});

test('the rudder moves at a slow rate and centres itself when released', () => {
  let s = shipAt(0, 0, 0, TUNING.vMax);
  s = ship.step(s, helm(1, 1), { world: ALL_WATER, dt: DT }).state;
  assert.ok(s.rudder > 0 && s.rudder < 0.1, `after one step ${s.rudder}`);
  s = run(s, Math.round(2 / DT), () => helm(1, 1), { world: ALL_WATER }).state;
  assert.equal(s.rudder, 1);
  s = run(s, Math.round(2 / DT), () => helm(1, 0), { world: ALL_WATER }).state;
  assert.equal(s.rudder, 0);
});

test('heading stays in (-π, π] through a full circle', () => {
  const s0 = shipAt(0, 0, 3, TUNING.vMax);
  run(s0, Math.round(120 / DT), () => helm(1, 1), {
    world: ALL_WATER,
    each: (s) => assert.ok(s.heading > -Math.PI && s.heading <= Math.PI, `${s.heading}`),
  });
});

test('the ship sails where its bow points: heading 0 is +z (north), π/2 is +x (east)', () => {
  for (const [h, dx, dz] of /** @type {const} */ ([[0, 0, 1], [Math.PI / 2, 1, 0], [-Math.PI / 2, -1, 0], [Math.PI, 0, -1]])) {
    const s = run(shipAt(0, 0, h, TUNING.vMax), 60, () => helm(1, 0), { world: ALL_WATER }).state;
    const len = Math.hypot(s.pos.x, s.pos.z);
    assert.ok(len > 10, `moved at heading ${h}`);
    assert.ok(Math.abs(s.pos.x / len - dx) < 1e-6 && Math.abs(s.pos.z / len - dz) < 1e-6, `direction at heading ${h}`);
  }
});

// ---- waves ----------------------------------------------------------------------

test('wave bob: a pure function of time and position, gentle and bounded', () => {
  for (const [t, x, z] of [[0, 0, 0], [3.3, -10200, -5500], [123.4, 11000, -800], [9999, 5, 5]]) {
    const w = /** @type {ReturnType<typeof waveAt>} */ (waveAt(/** @type {number} */ (t), /** @type {number} */ (x), /** @type {number} */ (z)));
    assert.deepEqual(waveAt(/** @type {number} */ (t), /** @type {number} */ (x), /** @type {number} */ (z)), w, 'deterministic');
    assert.ok(Math.abs(w.dy) <= TUNING.bobAmp + 1e-12, `dy ${w.dy}`);
    assert.ok(Math.abs(w.pitch) <= TUNING.pitchAmpDeg * DEG + 1e-12, `pitch ${w.pitch}`);
    assert.ok(Math.abs(w.roll) <= TUNING.rollAmpDeg * DEG + 1e-12, `roll ${w.roll}`);
  }
  assert.ok(TUNING.bobAmp <= 0.5 && TUNING.pitchAmpDeg <= 2 && TUNING.rollAmpDeg <= 3, 'gentle');
});

test('wave bob: a stopped ship rises and falls on the spot, and the bob does not depend on history', () => {
  const s0 = ship.spawn(HARBOR_SPAWN);
  const ys = new Set();
  const { state } = run(s0, Math.round(20 / DT), () => NEUTRAL_INPUT, {
    each: (s) => {
      ys.add(s.pos.y);
      assert.equal(s.pos.x, s0.pos.x);
      assert.equal(s.pos.z, s0.pos.z);
      assert.ok(Math.abs(s.pos.y - WATER_LEVEL) <= TUNING.bobAmp + 1e-12, `y ${s.pos.y}`);
    },
  });
  assert.ok(ys.size > 100, 'the ship bobs');
  const w = waveAt(state.tick * DT, state.pos.x, state.pos.z);
  assert.equal(state.pos.y, WATER_LEVEL + w.dy, 'y is the wave at this time and place');
  assert.equal(state.pitch, w.pitch);
});

// ---- determinism ------------------------------------------------------------------

/**
 * A seeded helm: a new throttle and rudder every 1 to 5 seconds.
 * @param {number} seed
 * @returns {(i: number) => ControlInput}
 */
function seededHelm(seed) {
  const rand = rng(seed);
  let next = 0;
  let current = NEUTRAL_INPUT;
  return (i) => {
    if (i >= next) {
      current = helm(rand(), 2 * rand() - 1);
      next = i + 60 + Math.floor(rand() * 240);
    }
    return current;
  };
}

test('deterministic: the same seeded helm gives identical state after 36,000 steps', () => {
  /** @param {number} seed */
  const go = (seed) => {
    let far = 0;
    const out = run(ship.spawn(HARBOR_SPAWN), 36000, seededHelm(seed), {
      each: (s) => { far = Math.max(far, Math.hypot(s.pos.x - HARBOR_SPAWN.pos.x, s.pos.z - HARBOR_SPAWN.pos.z)); },
    });
    return { ...out, far };
  };
  const a = go(7);
  const b = go(7);
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.events, a.events);
  assert.equal(a.state.tick, 36000);
  assert.ok(a.far > 500, `the stream actually sails (${a.far.toFixed(0)} m)`);
  for (const [k, v] of Object.entries(a.state.pos)) assert.ok(Number.isFinite(v), `pos.${k} is finite`);
  const c = go(8);
  assert.notDeepEqual(c.state, a.state, 'a different seed gives a different voyage');
});

// ---- shore and pier bump --------------------------------------------------------

/**
 * Each bumping row names the hull points that meet land (`contact`): the hull points of the
 * pose the bumping step would have reached, worked out by the test from its own hull. Side and
 * quarter rows keep the bow and the stern on water, so a hull cut down to fewer points or a
 * narrower beam lets the side onto land and the `hull never on land` check fails.
 * @type {ReadonlyArray<{ name: string; world: WorldQuery; at: readonly [number, number, number, number]; helm: readonly [number, number]; within: number; bump: boolean; contact?: readonly string[] }>}
 */
const BUMP_CASES = [
  { name: 'quay head-on at full throttle', world: WORLD, at: [QX - 400, QZ, Math.PI / 2, 0], helm: [1, 0], within: 60, bump: true, contact: ['bow'] },
  { name: 'quay head-on, creeping', world: WORLD, at: [QX - 120, QZ, Math.PI / 2, 0], helm: [0.08, 0], within: 120, bump: true, contact: ['bow'] },
  { name: 'turning into the coast while sailing along it', world: WORLD, at: [QX - 150, QZ - 600, 0, 0.8 * TUNING.vMax], helm: [0.8, 1], within: 60, bump: true, contact: ['bow'] },
  { name: 'swinging the bow into the quay with the bow thruster', world: WORLD, at: [QX - 30, QZ, 0, 0], helm: [0, 1], within: 60, bump: true, contact: ['bow'] },
  // The ship's side against the quay or the pier: only a quarter reaches land.
  { name: 'sailing along the quay 5 m off and steering in a little: the bow quarter touches', world: WORLD, at: [QX - 15, QZ - 600, 0, 2], helm: [0.125, 0.3], within: 60, bump: true, contact: ['starboard bow quarter'] },
  { name: 'swinging the stern quarter into the quay with the bow thruster', world: WORLD, at: [QX - 15, QZ - 600, 0, 0], helm: [0, -1], within: 30, bump: true, contact: ['starboard stern quarter'] },
  { name: 'pier side: lying 5 m off the pier, the bow swings in and the bow quarter touches', world: PIER_WORLD, at: [QX - 88, PIER.z - PIER.half - 15, -Math.PI / 2, 0], helm: [0, 1], within: 30, bump: true, contact: ['starboard bow quarter'] },
  { name: 'bow into the side of the pier', world: PIER_WORLD, at: [QX - 60, PIER.z - 400, 0, 0], helm: [1, 0], within: 60, bump: true, contact: ['bow'] },
  { name: 'pier head-on', world: PIER_WORLD, at: [QX - 500, PIER.z, Math.PI / 2, 0], helm: [1, 0], within: 60, bump: true, contact: ['bow'] },
  { name: 'passing clear of the pier head', world: PIER_WORLD, at: [QX - 160, PIER.z - 600, 0, 0], helm: [1, 0], within: 60, bump: false },
  { name: 'open sea, out of the harbor', world: WORLD, at: [HARBOR_SPAWN.pos.x, QZ, HARBOR.heading, 0], helm: [1, 0], within: 45, bump: false },
];
for (const c of BUMP_CASES) {
  test(`shore and pier bump: ${c.name} → ${c.bump ? 'gentle bump' : 'no bump'}`, () => {
    const [x, z, h, v] = c.at;
    const s0 = shipAt(x, z, h, v);
    assert.ok(afloat(c.world, s0), 'starts afloat');
    const input = helm(c.helm[0], c.helm[1]);
    const { state, events, bumps, beforeBump } = run(s0, Math.round(c.within / DT), () => input, {
      world: c.world,
      stopOnBump: true,
      each: (s) => assert.ok(afloat(c.world, s), `hull never on land (${s.pos.x.toFixed(1)}, ${s.pos.z.toFixed(1)}): ${hullOnLand(c.world, s.pos.x, s.pos.z, s.heading).join(', ')}`),
    });
    assert.equal(bumps, c.bump ? 1 : 0);
    if (!c.bump) return;
    assert.deepEqual(events.filter((e) => e.type === 'bump'), [{ type: 'bump', reason: 'shore' }]);
    assert.equal(state.speed, 0, 'stopped at the bump');
    assert.ok(beforeBump, 'the state before the bump');
    // Where it touched: the pose the bumping step would have reached, if it were all sea.
    const next = ship.step(beforeBump, input, { world: ALL_WATER, dt: DT }).state;
    assert.deepEqual(hullOnLand(c.world, next.pos.x, next.pos.z, next.heading), c.contact, 'the hull points that meet land');
    assert.deepEqual(state.pos.x, beforeBump.pos.x, 'held where the hull was still afloat');
    assert.deepEqual(state.pos.z, beforeBump.pos.z);
    assert.ok(afloat(c.world, state), 'the bump state is afloat');
  });
}

test('contact uses the exact water test at the hull, not distanceToShore', () => {
  // distanceToShore lies "on the shore" everywhere, but it is all water: no bump.
  /** @type {WorldQuery} */
  const liar = { ...ALL_WATER, distanceToShore: () => 0 };
  assert.equal(run(shipAt(0, 0, 0, TUNING.vMax), 600, () => helm(1, 0), { world: liar }).bumps, 0);
  // distanceToShore says "far from shore", but a wall of land 300 m ahead: bump.
  /** @type {WorldQuery} */
  const wall = { ...ALL_WATER, isWater: (_x, z) => z < 300, distanceToShore: () => 5000 };
  const out = run(shipAt(0, 0, 0, TUNING.vMax), 60 / DT, () => helm(1, 0), { world: wall, stopOnBump: true });
  assert.equal(out.bumps, 1);
  const bow = hullPointAt(out.state.pos.x, out.state.pos.z, out.state.heading, HULL.bow)[1];
  assert.ok(bow < 300 && bow > 300 - TUNING.vMax * DT - 1e-9, `stopped with the bow at the wall (${bow.toFixed(2)})`);
});

// ---- reset after a bump -----------------------------------------------------------

/**
 * At least `metres` of clear sea straight ahead, checked by the test itself: from the ship's
 * centre along its heading, the centre line and both sides of the 20 m beam, every 5 m.
 * @param {WorldQuery} world
 * @param {ShipState} s
 * @param {number} metres
 * @returns {boolean}
 */
function clearAhead(world, s, metres) {
  for (let d = 0; d <= metres; d += 5) {
    for (const across of [0, HULL['starboard beam'][1], HULL['port beam'][1]]) {
      if (!world.isWater(...hullPointAt(s.pos.x, s.pos.z, s.heading, [d, across]))) return false;
    }
  }
  return true;
}

test('reset at a home checkpoint returns the ship to the harbor spawn, calm', () => {
  const moving = { ...shipAt(QX - 300, QZ + 900, 1, 12), throttle: 0.7, rudder: -0.4, tick: 500 };
  for (const cp of /** @type {const} */ (['runway-start', 'approach-start'])) {
    const s = ship.resetAfterBump(moving, cp, WORLD);
    assert.deepEqual(s.pos, HARBOR_SPAWN.pos, cp);
    assert.equal(s.heading, HARBOR_SPAWN.heading, cp);
    assert.equal(s.speed, 0, cp);
    assert.equal(s.throttle, 0, cp);
    assert.equal(s.rudder, 0, cp);
    assert.equal(s.tick, moving.tick, `${cp}: the tick carries on`);
  }
  /** @type {WorldQuery} */
  const other = { ...ALL_WATER, harborSpawn: { pos: { x: 10, y: WATER_LEVEL, z: 20 }, heading: 2, airborne: false } };
  const s = ship.resetAfterBump(moving, 'runway-start', other);
  assert.deepEqual([s.pos.x, s.pos.z, s.heading], [10, 20, 2], "the world's harbor spawn, not a constant");
});

for (const c of BUMP_CASES.filter((b) => b.bump)) {
  test(`reset in place (checkpoint none) after "${c.name}": open water nearby, stopped, a clear run ahead`, () => {
    const [x, z, h, v] = c.at;
    const bumped = run(shipAt(x, z, h, v), Math.round(c.within / DT), () => helm(c.helm[0], c.helm[1]), { world: c.world, stopOnBump: true }).state;
    const s = ship.resetAfterBump({ ...bumped, throttle: 0.9, rudder: 0.5 }, 'none', c.world);
    const moved = Math.hypot(s.pos.x - bumped.pos.x, s.pos.z - bumped.pos.z);
    assert.ok(moved <= 400, `stays near where it bumped (${moved.toFixed(0)} m)`);
    assert.ok(openWater(c.world, s.pos.x, s.pos.z, TUNING.halfLength + TUNING.openMargin), 'in open water, clear of the shore by the margin');
    assert.ok(TUNING.openMargin >= 40, 'the margin is at least SHORE_TOLERANCE');
    assert.deepEqual([s.speed, s.throttle, s.rudder], [0, 0, 0]);
    assert.equal(s.tick, bumped.tick);
    assert.ok(clearAhead(c.world, s, 200), 'turned toward at least 200 m of clear sea');
    // Full ahead from the reset does not bump straight away.
    const after = run(s, Math.round(10 / DT), () => helm(1, 0), { world: c.world, stopOnBump: true });
    assert.equal(after.bumps, 0, 'full ahead for 10 s after the reset is clear');
  });
}

test('reset in place turns toward at least 200 m of clear sea, even when the nearest open water is a small pool', () => {
  // A round pool 130 m across the middle (open water for the hull and its margin, but no 200 m
  // run in any direction), a narrow creek north out of it, and the open sea from z = 400.
  /** @type {WorldQuery} */
  const pool = { ...WORLD, isWater: (x, z) => Math.hypot(x, z) <= 130 || (Math.abs(x) <= 15 && z > 0) || z >= 400, distanceToShore: () => 5000 };
  const bumped = { ...shipAt(0, 0, 0), tick: 9 };
  assert.ok(afloat(pool, bumped), 'the hull fits in the pool');
  const s = ship.resetAfterBump(bumped, 'none', pool);
  assert.ok(afloat(pool, s), 'afloat after the reset');
  assert.ok(clearAhead(pool, s, 200), `turned toward at least 200 m of clear sea (at ${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)}, heading ${(s.heading / DEG).toFixed(0)}°)`);
  assert.ok(s.pos.z < 1000, 'and not sent far: the nearest spot with the run');
});

// ---- gauges and script --------------------------------------------------------------

test('gauges: speed reads the ship speed against vMax; altitude is zero; both green', () => {
  const s = shipAt(0, 0, 0, 6);
  const g = ship.gauges(s, 'cruise');
  assert.deepEqual(g.map((r) => [r.kind, r.value, r.max, r.zone]), [['speed', 6, TUNING.vMax, 'green'], ['altitude', 0, 1, 'green']]);
});

test('ship: at the harbor spawn with no mission and the throttle idle, no step of the script is done (#70)', () => {
  const s = ship.spawn(HARBOR_SPAWN);
  assert.ok(SHIP.guidance.mission.length > 0);
  for (const step of SHIP.guidance.mission) assert.equal(step.done(s, null), false, step.id);
});
