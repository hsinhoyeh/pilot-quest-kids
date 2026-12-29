// Vehicle models, the contract slice (docs/architecture/vehicle-models.md, Test strategy §1, M0):
// every registry entry lists its models, the default model's module is today's module (the same
// object), resolveModel and findModel fall back as the table says, and a model may change how a
// vehicle feels but never a threshold, the guidance or the hull's upper size (Q3, "feel only").
// The allowlists, ranges and sizes below are literals written here, never read from the specs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { REGISTRY, findModel, resolveModel, spawnVehicle } from '../js/vehicles/registry.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { SHIP } from '../js/vehicles/ship/index.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { EN, ZH_TW } from '../js/i18n/strings.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

/** @typedef {import('../types/contracts.js').ModelEntry} ModelEntry */
/** @typedef {import('../types/contracts.js').ModelId} ModelId */

/**
 * A model id the registry does not ship yet (M2 adds 'ferry' to ModelId), for the fixtures.
 * @param {string} id
 * @returns {ModelId}
 */
const futureId = (id) => /** @type {ModelId} */ (/** @type {unknown} */ (id));
/** @typedef {import('../types/contracts.js').RegistryEntry} RegistryEntry */

/** @param {import('../types/contracts.js').VehicleId} id */
const entryOf = (id) => {
  const e = REGISTRY.find((r) => r.id === id);
  assert.ok(e, `${id} is in the registry`);
  return e;
};

/** Every model of every entry, available or not. */
const ALL = REGISTRY.flatMap((e) => (e.models ?? []).map((m) => ({ vehicle: e.id, ...m })));

test('the default model\'s module is today\'s module: resolveModel(airplane, "airplane").module === AIRPLANE, the same for the ship', () => {
  assert.equal(resolveModel(entryOf('airplane'), 'airplane')?.module, AIRPLANE);
  assert.equal(resolveModel(entryOf('ship'), 'ship')?.module, SHIP);
  assert.equal(resolveModel(entryOf('airplane'))?.module, AIRPLANE, 'no model asked: the default');
  for (const e of REGISTRY.filter((r) => r.models)) {
    assert.ok(e.models && e.models.length > 0, `${e.id}: lists at least one model`);
    assert.equal(e.module, e.models[0]?.module, `${e.id}: entry.module is models[0].module`);
  }
  assert.equal(entryOf('rocket').models, undefined, 'the rocket lists no models');
});

test('every available vehicle lists its models; the models shipped today are the two defaults, the A350-1000 and the ferry', () => {
  assert.deepEqual(REGISTRY.filter((e) => e.available).map((e) => e.id), ['airplane', 'ship']);
  for (const e of REGISTRY.filter((r) => r.available)) assert.ok(e.models, `${e.id}: lists models`);
  assert.deepEqual(ALL.map((m) => m.spec.id), ['airplane', 'a350-1000', 'ship', 'ferry']);
});

// ---- the ferry (M2, Story 4): the design's spec, checked against literals written here ------

test('the ferry: an available ship model with its own module, card, label, 30 × 8 hull and the Bubble Ferry livery', () => {
  const found = findModel(REGISTRY, 'ferry');
  assert.equal(found?.vehicle, 'ship');
  const m = /** @type {ModelEntry} */ (found?.model);
  assert.equal(m.spec.available, true);
  assert.equal(m.spec.labelKey, 'model_ferry');
  assert.equal(m.spec.card, 'assets/models/ferry.svg');
  assert.deepEqual({ ...m.spec.hull }, { halfLength: 30, halfBeam: 8 }, 'the design\'s half sizes: a 60 m × 16 m hull');
  assert.notEqual(m.module, SHIP, 'its own module, not the cruise ship\'s');
  assert.equal(m.module.modelId, 'ferry');
  assert.equal(EN[/** @type {import('../types/contracts.js').StringKey} */ (m.spec.labelKey)], 'Ferry');
  assert.equal(ZH_TW[/** @type {import('../types/contracts.js').StringKey} */ (m.spec.labelKey)], '渡輪');
  assert.ok(m.spec.livery, 'a fictional operator');
  assert.equal(EN[m.spec.livery.nameKey], 'Bubble Ferry');
  assert.equal(ZH_TW[m.spec.livery.nameKey], '泡泡渡輪');
  for (const [k, c] of Object.entries(m.spec.livery.colors)) assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xffffff, `${k}: a colour`);
});

test('the ferry\'s camera bounds come from its hull: ±8 m across, ±30 m along', () => {
  const o = findModel(REGISTRY, 'ferry')?.model.module.cameraOffsets;
  assert.ok(o);
  assert.deepEqual([o.bounds.min.x, o.bounds.max.x, o.bounds.min.z, o.bounds.max.z], [-8, 8, -30, 30]);
});

test('the ferry feels small and quick: at full throttle it speeds up quicker, goes faster and turns further than the cruise ship', () => {
  const ferry = /** @type {import('../types/contracts.js').VehicleModule<import('../types/contracts.js').ShipState>} */ (findModel(REGISTRY, 'ferry')?.model.module);
  const ship = /** @type {import('../types/contracts.js').VehicleModule<import('../types/contracts.js').ShipState>} */ (SHIP);
  const sea = { ...WORLD, isWater: () => true };
  /** @param {typeof ship} mod @param {number} rudder @param {number} seconds */
  const run = (mod, rudder, seconds) => {
    let s = mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false });
    for (let i = 0; i < seconds / DT; i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1, bank: rudder }, { world: sea, dt: DT }).state;
    return s;
  };
  assert.ok(run(ferry, 0, 10).speed > run(ship, 0, 10).speed, 'quicker to speed up');
  assert.ok(run(ferry, 0, 120).speed > run(ship, 0, 120).speed, 'a higher top speed');
  assert.ok(Math.abs(run(ferry, 1, 15).heading) > Math.abs(run(ship, 1, 15).heading), 'turns further in 15 s of full rudder (less than half a turn: no wrap)');
});

test('model ids are unique across vehicles, and every default model\'s id is its vehicle\'s id', () => {
  const ids = ALL.map((m) => m.spec.id);
  assert.equal(new Set(ids).size, ids.length, `unique: ${ids.join(', ')}`);
  for (const e of REGISTRY.filter((r) => r.models)) {
    assert.equal(e.models?.[0]?.spec.id, e.id, `${e.id}: the default model is named after its vehicle`);
  }
  for (const m of ALL) {
    assert.equal(m.spec.vehicle, m.vehicle, `${m.spec.id}: spec.vehicle names the entry it is listed in`);
    assert.equal(m.module.id, m.vehicle, `${m.spec.id}: its module is a ${m.vehicle}`);
    assert.equal(m.module.modelId, m.spec.id, `${m.spec.id}: its module's modelId is the model id`);
    assert.equal(m.module.cameraOffsets, m.spec.camera, `${m.spec.id}: its module's camera is the spec's`);
  }
});

test('every model has a card picture under assets/models/', () => {
  for (const m of ALL) {
    assert.match(m.spec.card, /^assets\/models\/[a-z0-9-]+\.svg$/, `${m.spec.id}: ${m.spec.card}`);
    assert.ok(existsSync(new URL(`../${m.spec.card}`, import.meta.url)), `${m.spec.id}: ${m.spec.card} exists`);
  }
});

// ---- resolveModel and findModel, on a fixture registry with a second, unavailable model ------

const PLANE_DEFAULT = /** @type {ModelEntry} */ (entryOf('airplane').models?.[0]);
const SHIP_DEFAULT = /** @type {ModelEntry} */ (entryOf('ship').models?.[0]);
/** @type {ModelEntry} */
const A350_ON = { spec: { ...PLANE_DEFAULT.spec, id: 'a350-1000' }, module: AIRPLANE };
/** @type {ModelEntry} */
const A350_OFF = { spec: { ...PLANE_DEFAULT.spec, id: 'a350-1000', available: false }, module: AIRPLANE };
/** @type {ModelEntry} */
const FERRY_ON = { spec: { ...SHIP_DEFAULT.spec, id: futureId('ferry') }, module: SHIP };
/** @type {RegistryEntry} */
const PLANES = { id: 'airplane', available: true, module: AIRPLANE, models: [PLANE_DEFAULT, A350_ON] };
/** @type {RegistryEntry} */
const PLANES_OFF = { id: 'airplane', available: true, module: AIRPLANE, models: [PLANE_DEFAULT, A350_OFF] };
/** @type {RegistryEntry} */
const SHIPS = { id: 'ship', available: true, module: SHIP, models: [SHIP_DEFAULT, FERRY_ON] };

/** @type {ReadonlyArray<{ name: string; entry: RegistryEntry; id: string | undefined; want: ModelEntry }>} */
const RESOLVE = [
  { name: 'a known available id', entry: PLANES, id: 'a350-1000', want: A350_ON },
  { name: 'the default id', entry: PLANES, id: 'airplane', want: PLANE_DEFAULT },
  { name: 'a known unavailable id', entry: PLANES_OFF, id: 'a350-1000', want: PLANE_DEFAULT },
  { name: 'an unknown id', entry: PLANES, id: 'concorde', want: PLANE_DEFAULT },
  { name: 'no id', entry: PLANES, id: undefined, want: PLANE_DEFAULT },
  { name: '"__proto__"', entry: PLANES, id: '__proto__', want: PLANE_DEFAULT },
  { name: 'the empty string', entry: PLANES, id: '', want: PLANE_DEFAULT },
  { name: 'a ship id asked of the airplane', entry: PLANES, id: 'ferry', want: PLANE_DEFAULT },
  { name: 'an airplane id asked of the ship', entry: SHIPS, id: 'a350-1000', want: SHIP_DEFAULT },
  { name: 'a ship model of the ship', entry: SHIPS, id: 'ferry', want: FERRY_ON },
];
for (const c of RESOLVE) {
  test(`resolveModel table: ${c.name} → ${c.want.spec.id}`, () => {
    assert.equal(resolveModel(c.entry, c.id), c.want);
  });
}

test('resolveModel: an entry with no models resolves to nothing', () => {
  assert.equal(resolveModel(entryOf('rocket'), 'airplane'), null);
});

/** @type {RegistryEntry} */
const ROCKET = { id: 'rocket', available: false };
const FIXTURE = [PLANES_OFF, SHIPS, ROCKET];
/** @type {ReadonlyArray<{ id: string; want: { vehicle: string; model: ModelEntry } | null }>} */
const FIND = [
  { id: 'airplane', want: { vehicle: 'airplane', model: PLANE_DEFAULT } },
  { id: 'ship', want: { vehicle: 'ship', model: SHIP_DEFAULT } },
  { id: 'ferry', want: { vehicle: 'ship', model: FERRY_ON } },
  { id: 'a350-1000', want: null },
  { id: 'rocket', want: null },
  { id: 'bogus', want: null },
  { id: '__proto__', want: null },
  { id: '', want: null },
];
for (const c of FIND) {
  test(`findModel table: "${c.id}" → ${c.want ? `${c.want.vehicle} / ${c.want.model.spec.id}` : 'null'}`, () => {
    const got = findModel(FIXTURE, c.id);
    if (c.want === null) assert.equal(got, null);
    else {
      assert.equal(got?.vehicle, c.want.vehicle);
      assert.equal(got?.model, c.want.model);
    }
  });
}

test('findModel: an available model of a vehicle that is not available is not found', () => {
  assert.equal(findModel([{ ...SHIPS, available: false }], 'ferry'), null);
});

test('findModel on the real registry: each default id names its own vehicle', () => {
  assert.equal(findModel(REGISTRY, 'airplane')?.model.module, AIRPLANE);
  assert.equal(findModel(REGISTRY, 'ship')?.model.module, SHIP);
});

test('spawnVehicle: with no model the default, with a model that model, with an unknown model the default', () => {
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START)?.module, AIRPLANE);
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, REGISTRY, 'airplane')?.module, AIRPLANE);
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN, REGISTRY, 'ship')?.module, SHIP);
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN, REGISTRY, 'a350-1000')?.module, SHIP, 'another vehicle\'s model: the default');
  /** @type {import('../types/contracts.js').VehicleModule} */
  const other = { ...AIRPLANE, modelId: 'a350-1000' };
  const reg = [{ ...PLANES, models: [PLANE_DEFAULT, { spec: A350_ON.spec, module: other }] }];
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, reg, 'a350-1000')?.module, other);
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, reg)?.module, AIRPLANE);
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, [{ id: 'airplane', available: true, module: AIRPLANE }], 'a350-1000')?.module,
    AIRPLANE, 'an entry with no models list still spawns its module');
  assert.equal(spawnVehicle('rocket', HOME_RUNWAY_START, REGISTRY, 'airplane'), null, 'a model id never makes a vehicle available');
});

// ---- feel only (Q3): the runtime guard (@satisfies rejects only a bare-literal feel or hull) ----

/** The keys a model may override, per vehicle: literals, the design's PlaneFeel and ShipFeel. */
const FEEL_KEYS = /** @type {const} */ ({
  airplane: ['vMax', 'speedTau', 'pitchRateDeg', 'bankRateDeg', 'kTurn'],
  ship: ['vMax', 'speedTau', 'maxTurnDeg', 'steerFloor', 'rudderRate', 'heelMaxDeg'],
});
/** Allowed ranges per key: aircraft vMax 70..110 keeps rotate speed (40 m/s) reachable; ships 10..20. */
const FEEL_RANGE = /** @type {const} */ ({
  airplane: { vMax: [70, 110], speedTau: [10, 30], pitchRateDeg: [5, 15], bankRateDeg: [25, 60], kTurn: [2, 4] },
  ship: { vMax: [10, 20], speedTau: [4, 12], maxTurnDeg: [3, 10], steerFloor: [0.15, 0.5], rudderRate: [1, 3], heelMaxDeg: [0, 5] },
});

/** The keys a hull may carry: literals, the design's Hull. */
const HULL_KEYS = ['halfLength', 'halfBeam'];

test('feel only: every model overrides only feel keys, each finite and inside its range; ships never grow past 40 × 10', () => {
  for (const m of ALL) {
    const v = /** @type {'airplane' | 'ship'} */ (m.vehicle);
    const allowed = /** @type {readonly string[]} */ (FEEL_KEYS[v]);
    for (const [k, n] of Object.entries(m.spec.feel)) {
      assert.ok(allowed.includes(k), `${m.spec.id}: "${k}" is not a feel key`);
      const [lo, hi] = /** @type {Record<string, readonly [number, number]>} */ (FEEL_RANGE[v])[k] ?? [NaN, NaN];
      assert.ok(Number.isFinite(n) && n >= lo && n <= hi, `${m.spec.id}: ${k} = ${n} outside ${lo}..${hi}`);
    }
    if (m.spec.hull) {
      assert.equal(v, 'ship', `${m.spec.id}: only ships have a hull`);
      for (const k of Object.keys(m.spec.hull)) assert.ok(HULL_KEYS.includes(k), `${m.spec.id}: "${k}" is not a hull key`);
      assert.ok(m.spec.hull.halfLength > 0 && m.spec.hull.halfLength <= 40, `${m.spec.id}: half length ${m.spec.hull.halfLength}`);
      assert.ok(m.spec.hull.halfBeam > 0 && m.spec.hull.halfBeam <= 10, `${m.spec.id}: half beam ${m.spec.hull.halfBeam}`);
    }
  }
});

test('feel only: a default model changes nothing (no feel overrides, no hull, no livery)', () => {
  for (const e of REGISTRY.filter((r) => r.models)) {
    const d = e.models?.[0]?.spec;
    assert.ok(d);
    assert.deepEqual(d.feel, {}, `${e.id}: no feel overrides`);
    assert.equal(d.hull, undefined, `${e.id}: the default hull`);
    assert.equal(d.livery, null, `${e.id}: no operator`);
    assert.equal(d.available, true, `${e.id}: the default is available`);
  }
});

test('one co-pilot per vehicle: every model of a vehicle shares its guidance script (same object) and its controls', () => {
  for (const e of REGISTRY.filter((r) => r.models)) {
    for (const m of e.models ?? []) {
      assert.equal(m.module.guidance, e.module?.guidance, `${e.id}/${m.spec.id}: the vehicle's guidance`);
      assert.deepEqual(m.module.controls, e.module?.controls, `${e.id}/${m.spec.id}: the vehicle's controls`);
    }
  }
});
