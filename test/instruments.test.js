// The instruments core (cockpit dashboard design, decision 2; test strategy section 1). Every
// expected position, heading and zone here is a literal worked out by hand or taken from the fixed
// zone tables, never computed by the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  coastInRange, compassReading, createInstruments, dialReading, radarContacts, zoneBands,
} from '../js/core/instruments.js';
import { arrow } from '../js/core/mission.js';
import { AIRPLANE, AIRPLANE_MODELS } from '../js/vehicles/airplane/index.js';
import { AIRPLANE_DASHBOARD } from '../js/vehicles/airplane/dashboard.js';
import { SHIP, SHIP_MODELS } from '../js/vehicles/ship/index.js';
import { SHIP_DASHBOARD } from '../js/vehicles/ship/dashboard.js';
import { shoreSegments } from '../js/world/terrain.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').DashboardSpec} DashboardSpec */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').Phase} Phase */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').RadarMark} RadarMark */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */

const DEG = Math.PI / 180;
const QUANTUM = 1 / 128;

/** @param {number} actual @param {number} expected @param {number} tolerance @param {string} [what] */
const near = (actual, expected, tolerance, what = '') =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} is not within ${tolerance} of ${expected}`);

/**
 * An airplane state with the fields the panel reads set by the test.
 * @param {{ x?: number, y?: number, z?: number, headingDeg?: number, speed?: number }} [at]
 * @returns {PlaneState}
 */
function plane({ x = 0, y = 0, z = 0, headingDeg = 0, speed = 0 } = {}) {
  return {
    ...AIRPLANE.spawn({ pos: { x: 0, y: 0, z: 0 }, heading: 0, airborne: false }),
    pos: { x, y, z }, heading: headingDeg * DEG, speed,
  };
}

/** @param {{ x?: number, z?: number, headingDeg?: number, speed?: number }} [at] @returns {ShipState} */
function ship({ x = 0, z = 0, headingDeg = 0, speed = 0 } = {}) {
  return { ...SHIP.spawn({ pos: { x: 0, y: 0, z: 0 }, heading: 0, airborne: false }), pos: { x, y: 0, z }, heading: headingDeg * DEG, speed };
}

/**
 * A radar of 8 km with the given marks.
 * @param {RadarMark[]} marks
 * @param {string[]} [always]
 * @returns {DashboardSpec}
 */
function radarSpec(marks, always = []) {
  return { rangeM: 8000, ringM: 4000, marks, always, coast: false, dials: [], highlight: () => null };
}

/** @param {string} id @param {number} x @param {number} z @returns {RadarMark} */
const mark = (id, x, z) => ({ id, kind: 'landmark', pos: { x, y: 0, z }, nameKey: 'dash_home' });

/** @param {Partial<MissionState>} [over] @returns {MissionState} */
const mission = (over = {}) => ({ target: 'taipei101', flownBy: false, heading: 'landmark', awarded: null, ...over });

/** @param {DashboardSpec} spec @param {import('../types/contracts.js').BaseVehicleState} state @param {string | null} id */
const highlighted = (spec, state, id) => radarContacts(spec, state, id).filter((c) => c.highlighted).map((c) => c.id);

// ---- radar -----------------------------------------------------------------------------------

for (const [headingDeg, mx, mz, x, y] of /** @type {const} */ ([
  [0, 0, 4000, 0, 0.5],
  [0, 4000, 0, 0.5, 0],
  [90, 4000, 0, 0, 0.5], // dead ahead
  [180, 0, 4000, 0, -0.5], // behind
  [45, 2828.4, 2828.4, 0, 0.5],
])) {
  test(`radar: a landmark at a known spot is drawn where it should be: heading ${headingDeg}, mark (${mx}, ${mz})`, () => {
    const [c] = radarContacts(radarSpec([mark('a', mx, mz)]), plane({ headingDeg }), null);
    assert.ok(c);
    near(c.x, x, QUANTUM, 'x');
    near(c.y, y, QUANTUM, 'y');
    near(c.distanceM, 4000, 0.1, 'distance');
    assert.equal(c.pinned, false);
    assert.equal(c.x * 128, Math.round(c.x * 128), 'quantised to 1/128');
    assert.equal(c.y * 128, Math.round(c.y * 128), 'quantised to 1/128');
  });
}

test('radar: from Taipei 101, home is 5 km away at its true bearing', () => {
  const [c] = radarContacts(radarSpec([mark('home', 0, 0)]), plane({ x: 3000, z: 4000 }), null);
  assert.ok(c);
  near(c.distanceM, 5000, 1e-6, 'distance');
  near(c.bearingDeg, -143.130102, 1e-5, 'bearing');
  near(c.x, -0.375, QUANTUM, 'x');
  near(c.y, -0.5, QUANTUM, 'y');
});

for (const bearing of [0, 90, -135]) {
  test(`radar: a target out of range is pinned to the rim in its true direction: ${bearing}°`, () => {
    const at = mark('far', 20000 * Math.sin(bearing * DEG), 20000 * Math.cos(bearing * DEG));
    const [c] = radarContacts(radarSpec([at]), plane(), 'far');
    assert.ok(c);
    assert.equal(c.pinned, true);
    assert.equal(c.highlighted, true);
    near(Math.hypot(c.x, c.y), 0.92, QUANTUM, 'radius');
    near(Math.atan2(c.x, c.y), bearing * DEG, QUANTUM, 'direction');
    near(c.distanceM, 20000, 1e-6, 'distance stays the true one');
  });
}

test('radar: out of range, a plain mark is absent and an always mark is pinned', () => {
  const spec = radarSpec([mark('plain', 0, 20000), mark('home', 0, -20000), mark('edge', 0, 8000)], ['home']);
  const contacts = radarContacts(spec, plane(), null);
  assert.deepEqual(contacts.map((c) => [c.id, c.pinned, c.y]), [
    ['home', true, -118 / 128], // 0.92 × 128 = 117.8
    ['edge', false, 1], // on the rim exactly is still to scale
  ]);
});

test("radar agrees with the target card's arrow", () => {
  const random = rng(244);
  const landmarks = AIRPLANE_DASHBOARD.marks.filter((m) => m.kind === 'landmark');
  for (let i = 0; i < 300; i++) {
    const state = plane({ x: (random() - 0.5) * 20000, z: (random() - 0.5) * 20000, headingDeg: (random() - 0.5) * 720 });
    const target = landmarks[Math.floor(random() * landmarks.length)];
    assert.ok(target);
    const c = radarContacts(AIRPLANE_DASHBOARD, state, target.id).find((m) => m.highlighted);
    assert.ok(c, 'the highlighted mark is on the radar in range or not');
    const off = ((c.bearingDeg - arrow(state, target.pos) + 540) % 360) - 180;
    near(off, 0, 0.5, `pose ${i}`);
  }
});

test('radar: free fly highlights nothing', () => {
  assert.equal(AIRPLANE_DASHBOARD.highlight(null), null);
  assert.deepEqual(highlighted(AIRPLANE_DASHBOARD, plane(), null), []);
  assert.deepEqual(highlighted(SHIP_DASHBOARD, ship({ x: -10200, z: -5500 }), SHIP_DASHBOARD.highlight(null)), []);
});

test('radar: the plane highlights the landmark, then home', () => {
  const read = createInstruments(AIRPLANE_DASHBOARD, AIRPLANE.gauges);
  const on = (/** @type {MissionState} */ m) =>
    read.read(plane({ z: 100 }), 'cruise', m, null).contacts.filter((c) => c.highlighted).map((c) => c.id);
  assert.deepEqual(on(mission()), ['taipei101']);
  assert.deepEqual(on(mission({ heading: 'home', flownBy: true })), ['home']);
});

test("radar: the ship highlights the target's dock; an inland target highlights nothing", () => {
  const dock = SHIP_DASHBOARD.marks.find((m) => m.kind === 'dock');
  assert.ok(dock);
  const target = /** @type {import('../types/contracts.js').LandmarkId} */ (dock.id.slice('dock:'.length));
  const state = ship({ x: -10200, z: -5500 });
  const inland = AIRPLANE_DASHBOARD.marks.map((m) => /** @type {import('../types/contracts.js').LandmarkId} */ (m.id))
    .find((id) => id !== /** @type {string} */ ('home') && !SHIP_DASHBOARD.marks.some((m) => m.id === `dock:${id}`));
  assert.ok(inland, 'there is a landmark with no dock');
  assert.deepEqual(highlighted(SHIP_DASHBOARD, state, SHIP_DASHBOARD.highlight(mission({ target }))), [dock.id]);
  assert.deepEqual(highlighted(SHIP_DASHBOARD, state, SHIP_DASHBOARD.highlight(mission({ target: inland }))), []);
});

test('radar: an unknown highlight id highlights nothing', () => {
  assert.deepEqual(highlighted(AIRPLANE_DASHBOARD, plane(), 'nowhere'), []);
});

for (const [headingDeg, barDeg] of /** @type {const} */ ([[0, 0], [90, -90], [180, -180], [270, 90]])) {
  test(`radar: bars turn with the heading: heading ${headingDeg}`, () => {
    const home = radarContacts(AIRPLANE_DASHBOARD, plane({ headingDeg }), null).find((c) => c.id === 'home');
    assert.ok(home);
    assert.equal(home.barDeg, barDeg);
    assert.equal(home.barLen, 0.15); // 1,200 m of 8 km
  });
}

test('radar: a landmark has no bar', () => {
  const [c] = radarContacts(radarSpec([mark('a', 0, 4000)]), plane(), null);
  assert.ok(c);
  assert.equal('barDeg' in c, false);
  assert.equal('barLen' in c, false);
});

// ---- coast -----------------------------------------------------------------------------------

test('coast: a straight shore 500 m to the west is a vertical line on the left', () => {
  const shore = Float64Array.of(-500, -400, -500, 400);
  const out = coastInRange(shore, ship(), 1500);
  assert.equal(out.length, 4);
  const [ax, ay, bx, by] = /** @type {[number, number, number, number]} */ ([...out]);
  near(ax, -1 / 3, QUANTUM, 'ax');
  near(bx, -1 / 3, QUANTUM, 'bx');
  near(ay, -400 / 1500, QUANTUM, 'ay');
  near(by, 400 / 1500, QUANTUM, 'by');
  assert.ok(out.every((v) => v * 128 === Math.round(v * 128)), 'quantised to 1/128');
  assert.deepEqual([...shore], [-500, -400, -500, 400], 'never written to');
});

test('coast: heading east, a shore to the north is on the left', () => {
  const out = coastInRange(Float64Array.of(-300, 750, 300, 750), ship({ headingDeg: 90 }), 1500);
  assert.equal(out[0], -0.5);
  assert.equal(out[2], -0.5);
});

test('coast: segments beyond the radar square are dropped; one that crosses it is kept', () => {
  const shore = Float64Array.of(
    1600, 0, 1600, 100, // east of the square
    0, -1700, 100, -1600, // south of it
    -2000, 0, 2000, 0, // both ends outside, crossing it
  );
  assert.deepEqual(coastInRange(shore, ship(), 1500), [-171 / 128, 0, 171 / 128, 0]);
});

test('coast: the plane asks for none, and with the shared sample the ship sees the harbor coast', () => {
  const state = ship({ x: -10200, z: -5500 });
  const readings = createInstruments(SHIP_DASHBOARD, SHIP.gauges).read(state, 'takeoff', null, shoreSegments());
  assert.ok(readings.coast.length > 0 && readings.coast.length % 4 === 0);
  assert.ok(readings.coast.length < shoreSegments().length, 'only what is in range');
  const plain = createInstruments(AIRPLANE_DASHBOARD, AIRPLANE.gauges).read(plane(), 'takeoff', null, null);
  assert.deepEqual(plain.coast, []);
});

// ---- compass ---------------------------------------------------------------------------------

for (const [headingDeg, shown, point] of /** @type {const} */ ([
  [0, 0, 'n'], [44.6, 45, 'ne'], [90, 90, 'e'], [135, 135, 'se'], [181, 181, 's'], [225, 225, 'sw'],
  [315, 315, 'nw'], [359.6, 0, 'n'], [-90, 270, 'w'], [810, 90, 'e'],
])) {
  test(`compass at known headings: ${headingDeg}° is ${shown} ${point}`, () => {
    assert.deepEqual(compassReading(plane({ headingDeg })), { headingDeg: shown, point });
  });
}

// ---- dials -----------------------------------------------------------------------------------

/**
 * @param {string} name
 * @param {'airplane' | 'ship'} vehicle
 * @param {'speed' | 'altitude'} kind
 * @param {Phase} phase
 * @param {[number, string, number][]} rows the raw value (m/s or m), its zone, the shown number
 */
function dialTable(name, vehicle, kind, phase, rows) {
  test(`dial values and zones at known readings: ${name}`, () => {
    for (const [raw, zone, shown] of rows) {
      const state = kind === 'speed' ? { speed: raw } : { y: raw };
      const mod = vehicle === 'ship' ? SHIP : AIRPLANE;
      const spec = vehicle === 'ship' ? SHIP_DASHBOARD : AIRPLANE_DASHBOARD;
      const s = vehicle === 'ship' ? ship(state) : plane(state);
      const read = createInstruments(spec, /** @type {typeof AIRPLANE.gauges} */ (mod.gauges));
      const dial = read.read(/** @type {PlaneState} */ (s), phase, null, null).dials.find((d) => d.kind === kind);
      assert.ok(dial);
      assert.equal(dial.value, shown, `${raw}: shown`);
      assert.equal(dial.zone, zone, `${raw}: zone`);
      const gauge = /** @type {typeof AIRPLANE.gauges} */ (mod.gauges)(/** @type {PlaneState} */ (s), phase)
        .find((g) => g.kind === kind);
      assert.equal(dial.zone, gauge?.zone, `${raw}: the gauge's own zone`);
    }
  });
}

dialTable('plane speed on takeoff', 'airplane', 'speed', 'takeoff',
  [[0, 'red', 0], [19.9, 'red', 70], [20, 'yellow', 70], [39.9, 'yellow', 145], [40, 'green', 145]]);
dialTable('plane speed on landing', 'airplane', 'speed', 'landing', [[50, 'green', 180], [55.1, 'red', 200]]);
dialTable('plane altitude', 'airplane', 'altitude', 'cruise',
  [[1299, 'green', 1300], [1300, 'yellow', 1300], [1450, 'red', 1450]]);
dialTable('ship leaving the harbor', 'ship', 'speed', 'takeoff', [[8, 'green', 29], [12.1, 'red', 44]]);
dialTable('ship docking', 'ship', 'speed', 'landing', [[3, 'green', 11], [5.1, 'red', 18]]);

for (const [value, angle] of /** @type {const} */ ([[0, -135], [50, 0], [100, 135], [140, 135], [-10, -135], [33.4, -45]])) {
  test(`dial needle: ${value} of 100 is at ${angle}°`, () => {
    const dial = dialReading(
      { kind: 'altitude', unit: 'm', numberStep: 10, tickStep: 100 },
      { kind: 'altitude', value, max: 100, zone: 'yellow' }, []);
    assert.equal(dial.angleDeg, angle);
    assert.equal(dial.max, 100);
    assert.equal(dial.zone, 'yellow');
  });
}

test('zone bands: the takeoff speed arc is red, yellow, green at the rule\'s thresholds', () => {
  // 20 and 40 m/s are 72 and 144 km/h; the dial goes to 350.
  const bands = zoneBands(AIRPLANE.gauges, plane(), 'takeoff', 'speed', 350);
  assert.deepEqual(bands.map((b) => b.zone), ['red', 'yellow', 'green']);
  assert.equal(bands[0]?.from, 0);
  near(bands[0]?.to ?? NaN, 72, 1.75, 'red to yellow');
  near(bands[1]?.to ?? NaN, 144, 1.75, 'yellow to green');
  assert.equal(bands[2]?.to, 350);
  assert.equal(bands[1]?.from, bands[0]?.to);
  assert.equal(bands[2]?.from, bands[1]?.to);
});

test('zone bands come from the gauge function given, not from a copied threshold', () => {
  /** A made-up rule: red above 30 m/s (108 km/h). */
  const gauges = (/** @type {PlaneState} */ s) => [
    { kind: /** @type {const} */ ('speed'), value: s.speed, max: 100, zone: s.speed > 30 ? /** @type {const} */ ('red') : /** @type {const} */ ('green') },
  ];
  const bands = zoneBands(gauges, plane(), 'takeoff', 'speed', 400);
  assert.deepEqual(bands.map((b) => b.zone), ['green', 'red']);
  near(bands[0]?.to ?? NaN, 108, 2, 'the boundary');
});

test('zone bands agree with the zone rules for every model and phase', () => {
  const random = rng(1244);
  for (const { spec: model, module } of [...AIRPLANE_MODELS, ...SHIP_MODELS]) {
    const dashboard = module.dashboard;
    assert.ok(dashboard);
    const gauges = /** @type {typeof AIRPLANE.gauges} */ (module.gauges);
    const read = createInstruments(dashboard, gauges);
    for (const phase of /** @type {const} */ (['takeoff', 'cruise', 'landing', 'done'])) {
      const state = /** @type {PlaneState} */ (model.vehicle === 'ship' ? ship() : plane());
      for (const dial of read.read(state, phase, null, null).dials) {
        const k = dial.unit === 'km/h' ? 3.6 : 1;
        for (let i = 0; i < 500; i++) {
          const shown = random() * dial.max;
          const probe = dial.kind === 'speed'
            ? { ...state, speed: shown / k }
            : { ...state, pos: { ...state.pos, y: shown / k } };
          const zone = gauges(probe, phase).find((g) => g.kind === dial.kind)?.zone;
          const band = dial.bands.find((b) => shown >= b.from && shown <= b.to);
          assert.ok(band, `${model.id} ${phase} ${dial.kind} ${shown}: in a band`);
          const edge = [band.from, band.to].some((e) => e > 0 && e < dial.max && Math.abs(shown - e) <= 0.005 * dial.max);
          if (!edge) assert.equal(band.zone, zone, `${model.id} ${phase} ${dial.kind} ${shown}`);
        }
      }
    }
  }
});

test('zone bands follow the phase from one read to the next', () => {
  const read = createInstruments(AIRPLANE_DASHBOARD, AIRPLANE.gauges);
  const zones = (/** @type {Phase} */ phase) =>
    read.read(plane(), phase, null, null).dials.find((d) => d.kind === 'speed')?.bands.map((b) => b.zone);
  assert.deepEqual(zones('takeoff'), ['red', 'yellow', 'green']);
  assert.deepEqual(zones('landing'), ['green', 'yellow', 'red']);
  assert.deepEqual(zones('cruise'), ['green']);
  assert.deepEqual(zones('takeoff'), ['red', 'yellow', 'green']);
});

// ---- keys and purity -------------------------------------------------------------------------

/** The keys of a plane in cruise over (0, 300, 1000), heading north at 50 m/s, and of one change to it. */
function keysAfter(/** @type {Parameters<typeof plane>[0]} */ change) {
  const read = createInstruments(AIRPLANE_DASHBOARD, AIRPLANE.gauges);
  const base = { x: 0, y: 300, z: 1000, headingDeg: 0, speed: 50 };
  const keys = (/** @type {PlaneState} */ s) => read.read(s, 'cruise', mission(), null).keys;
  const before = keys(plane(base));
  const after = keys(plane({ ...base, ...change }));
  return /** @type {const} */ (['radar', 'compass', 'altitude', 'speed']).filter((k) => {
    assert.equal(typeof before[k], 'string', k);
    return before[k] !== after[k];
  });
}

test('keys: an unchanged state gives identical keys; so does a change below the quantum', () => {
  assert.deepEqual(keysAfter({}), []);
  assert.deepEqual(keysAfter({ headingDeg: 0.01, x: 0.5, y: 300.4, speed: 50.01 }), []);
});

test('keys: a change of one quantum changes exactly that instrument\'s key', () => {
  assert.deepEqual(keysAfter({ y: 310 }), ['altitude'], 'one 10 m step of the altimeter');
  assert.deepEqual(keysAfter({ speed: 51.5 }), ['speed'], '180 to 185 km/h');
  assert.deepEqual(keysAfter({ x: 62.5 }), ['radar'], '8 km / 128');
  assert.deepEqual(keysAfter({ headingDeg: 1 }), ['radar', 'compass'], 'the radar is heading-up');
});

test('keys: the radar key follows the highlight and the coast', () => {
  const read = createInstruments(SHIP_DASHBOARD, SHIP.gauges);
  const state = ship({ x: -10200, z: -5500 });
  const dock = SHIP_DASHBOARD.marks.find((m) => m.kind === 'dock');
  assert.ok(dock);
  const target = /** @type {import('../types/contracts.js').LandmarkId} */ (dock.id.slice('dock:'.length));
  const bare = read.read(state, 'takeoff', null, null).keys.radar;
  assert.notEqual(read.read(state, 'takeoff', mission({ target }), null).keys.radar, bare);
  assert.notEqual(read.read(state, 'takeoff', null, shoreSegments()).keys.radar, bare);
  const a = read.read(state, 'takeoff', null, Float64Array.of(-10500, -5500, -10500, -5400)).keys.radar;
  const b = read.read(state, 'takeoff', null, Float64Array.of(-10600, -5500, -10600, -5400)).keys.radar;
  assert.notEqual(a, b, 'the same number of segments somewhere else');
});

test('read is pure: frozen inputs, the same output twice', () => {
  const read = createInstruments(SHIP_DASHBOARD, SHIP.gauges);
  const state = ship({ x: -10200, z: -5500, headingDeg: 30, speed: 7 });
  Object.freeze(state.pos);
  Object.freeze(state);
  const m = Object.freeze(mission());
  const shore = Float64Array.from(shoreSegments());
  const copy = Float64Array.from(shore);
  const first = read.read(state, 'takeoff', m, shore);
  assert.deepEqual(read.read(state, 'takeoff', m, shore), first);
  assert.deepEqual(createInstruments(SHIP_DASHBOARD, SHIP.gauges).read(state, 'takeoff', m, shore), first);
  assert.deepEqual(shore, copy);
});
