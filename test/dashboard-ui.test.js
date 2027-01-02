// The cockpit panel's adapter (cockpit dashboard design, test section 2) on the fake page's
// elements, with the real i18n and both vehicles' real specs. The readings are literals, so the
// adapter is tested apart from the instruments core. The last tests run the real composition root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

import { createI18n } from '../js/i18n/i18n.js';
import { attachDashboard } from '../js/ui/dashboard.js';
import { AIRPLANE_DASHBOARD } from '../js/vehicles/airplane/dashboard.js';
import { SHIP_DASHBOARD } from '../js/vehicles/ship/dashboard.js';
import { shoreSampleCount } from '../js/world/terrain.js';
import { FakeElement, FakePage, runMain } from './support/fake-page.js';
import { importSpecifiers } from './support/scan.js';

register('./support/stub-scene-hook.js', import.meta.url);

/** @typedef {import('../types/contracts.js').DashboardReadings} DashboardReadings */
/** @typedef {import('../types/contracts.js').DialReading} DialReading */
/** @typedef {import('../types/contracts.js').RadarContact} RadarContact */

/** @type {DialReading} */
const ALTITUDE = { kind: 'altitude', unit: 'm', value: 300, max: 1500, angleDeg: -81, zone: 'green', bands: [{ from: 0, to: 1300, zone: 'green' }, { from: 1300, to: 1450, zone: 'yellow' }, { from: 1450, to: 1500, zone: 'red' }] };
/** @type {DialReading} */
const SPEED = { kind: 'speed', unit: 'km/h', value: 120, max: 350, angleDeg: -42, zone: 'yellow', bands: [{ from: 0, to: 350, zone: 'green' }] };
/** @type {RadarContact} */
const TARGET = { id: 'taipei101', kind: 'landmark', x: 0.5, y: 0.25, distanceM: 4600, bearingDeg: 50, pinned: false, highlighted: true };
/** @type {RadarContact} */
const HOME = { id: 'home', kind: 'runway', x: 0, y: -0.5, distanceM: 4000, bearingDeg: 180, pinned: false, highlighted: false, barDeg: -30, barLen: 0.25 };
/** @type {DashboardReadings} */
const PLANE = { headingDeg: 50, point: 'ne', contacts: [TARGET, HOME], coast: [], dials: [ALTITUDE, SPEED], keys: { radar: 'r', compass: 'c', altitude: 'a', speed: 's' } };
/** @type {DashboardReadings} */
const SHIP = { headingDeg: 0, point: 'n', contacts: [], coast: [0, 0, 0.5, 0.5, -1, 0.25, 0, 0], dials: [{ ...SPEED, max: 60, value: 30, angleDeg: 0 }], keys: { radar: 'r', compass: 'c', speed: 's' } };

/** Counts every attribute, text and child write on any fake element while `fn` runs. */
function writes(/** @type {() => void} */ fn) {
  let n = 0;
  const proto = /** @type {any} */ (FakeElement.prototype);
  const kept = { setAttribute: proto.setAttribute, append: proto.append, replaceChildren: proto.replaceChildren };
  for (const [name, real] of Object.entries(kept)) {
    proto[name] = function (/** @type {any[]} */ ...args) { n++; return real.apply(this, args); };
  }
  try { fn(); } finally { Object.assign(proto, kept); }
  return n;
}

/** @param {FakeElement} el @returns {FakeElement[]} `el` and every element under it */
const all = (el) => [el, ...el.children.flatMap(all)];

/** @param {FakeElement} root @param {string} cls */
const byClass = (root, cls) => all(root).filter((e) => `${e.className} ${e.attrs['class'] ?? ''}`.split(' ').includes(cls));

/** @param {FakeElement} root @param {string} cls */
function one(root, cls) {
  const [el, ...rest] = byClass(root, cls);
  assert.ok(el && rest.length === 0, `one .${cls}`);
  return el;
}

/** @param {import('../types/contracts.js').DashboardSpec} spec @param {'en' | 'zh-tw'} [lang] */
function panel(spec, lang = 'en') {
  const root = new FakePage('').el('dashboard');
  const dashboard = attachDashboard(/** @type {any} */ (root), spec, createI18n(lang));
  return { root, dashboard };
}

const kinds = (/** @type {FakeElement} */ root) => root.children.map((c) => c.attrs['data-instrument']);

test('builds one radar, one compass and the spec dials, in order', () => {
  assert.deepEqual(kinds(panel(AIRPLANE_DASHBOARD).root), ['radar', 'compass', 'altitude', 'speed']);
  assert.deepEqual(kinds(panel(SHIP_DASHBOARD).root), ['radar', 'compass', 'speed'], 'no altimeter on a ship');
});

test('redraw counting: the same readings twice redraw nothing; a compass-only change redraws only the compass', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  assert.deepEqual(dashboard.stats(), { radar: 0, compass: 0, altitude: 0, speed: 0 });
  dashboard.render(PLANE);
  assert.deepEqual(dashboard.stats(), { radar: 1, compass: 1, altitude: 1, speed: 1 });
  assert.equal(writes(() => dashboard.render({ ...PLANE, contacts: [...PLANE.contacts] })), 0, 'no DOM write at all');
  assert.deepEqual(dashboard.stats(), { radar: 1, compass: 1, altitude: 1, speed: 1 });
  dashboard.render({ ...PLANE, headingDeg: 51, keys: { ...PLANE.keys, compass: 'c2' } });
  assert.deepEqual(dashboard.stats(), { radar: 1, compass: 2, altitude: 1, speed: 1 });
  assert.equal(one(root, 'dash-card').attrs['transform'], 'rotate(-51)');
});

test('the static faces are built once per flight', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  dashboard.render(PLANE);
  const before = all(root);
  dashboard.render({
    headingDeg: 200, point: 's', coast: [], contacts: [{ ...TARGET, x: 0.1, highlighted: false }],
    dials: [{ ...ALTITUDE, value: 1460, zone: 'red' }, { ...SPEED, value: 200, bands: [{ from: 0, to: 100, zone: 'red' }, { from: 100, to: 350, zone: 'green' }] }],
    keys: { radar: 'r2', compass: 'c2', altitude: 'a2', speed: 's2' },
  });
  const after = all(root);
  assert.equal(after.length, before.length);
  assert.ok(after.every((e, i) => e === before[i]), 'the same elements, none rebuilt');
});

test('radar: marks at their place, the highlighted one marked, bars turned, absent ones hidden', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  dashboard.render(PLANE);
  const mark = (/** @type {string} */ id) => /** @type {FakeElement} */ (byClass(root, 'dash-mark').find((e) => e.attrs['data-mark'] === id));
  // The radar's rim is 46 units from the centre; y grows downwards on screen.
  assert.equal(mark('taipei101').attrs['transform'], 'translate(23 -11.5)');
  assert.equal(mark('taipei101').attrs['visibility'], 'visible');
  assert.equal(mark('taipei101').attrs['data-highlighted'], 'true');
  assert.equal(mark('home').attrs['transform'], 'translate(0 23) rotate(-30)');
  assert.equal(mark('home').attrs['data-highlighted'], 'false');
  assert.equal(mark('fuji').attrs['visibility'], 'hidden', 'out of range, not in the readings');
  assert.equal(one(root, 'dash-target').attrs['transform'], 'translate(23 -11.5)');
  dashboard.render({ ...PLANE, contacts: [HOME], keys: { ...PLANE.keys, radar: 'r2' } });
  assert.equal(mark('taipei101').attrs['visibility'], 'hidden');
  assert.equal(one(root, 'dash-target').attrs['visibility'], 'hidden', 'free fly: no target ring');
});

test('radar: the coast is one path, clipped to the circle', () => {
  const { root, dashboard } = panel(SHIP_DASHBOARD);
  dashboard.render(SHIP);
  assert.equal(one(root, 'dash-coast').attrs['d'], 'M0 0L23 -23M-46 -11.5L0 0');
  const clip = all(root).find((e) => e.tagName === 'CLIPPATH');
  assert.equal(one(root, 'dash-coast').attrs['clip-path'], `url(#${clip?.attrs['id']})`);
});

test('dials: the needle, the big number, the live zone and the zone arcs follow the reading', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  dashboard.render(PLANE);
  const dial = /** @type {FakeElement} */ (root.children[2]);
  assert.equal(one(dial, 'dash-needle').attrs['transform'], 'rotate(-81)');
  assert.equal(one(dial, 'dash-number').textContent, '300');
  assert.equal(one(dial, 'dash-face').attrs['data-zone'], 'green');
  assert.deepEqual(byClass(dial, 'dash-tick-label').map((e) => e.textContent), ['0', '500', '1000', '1500']);
  for (const zone of ['green', 'yellow', 'red']) assert.match(one(dial, `dash-arc-${zone}`).attrs['d'] ?? '', /^M\S+ \S+A42 42 0 [01] 1 \S+ \S+$/, zone);
  // Half of the dial, green: from the lower left over the left side to the top.
  dashboard.render({ ...PLANE, dials: [{ ...ALTITUDE, bands: [{ from: 0, to: 750, zone: 'green' }] }, SPEED], keys: { ...PLANE.keys, altitude: 'a2' } });
  assert.equal(one(dial, 'dash-arc-green').attrs['d'], 'M-29.7 29.7A42 42 0 0 1 0 -42');
  assert.equal(one(dial, 'dash-arc-red').attrs['d'], '');
});

test('labels go through i18n: zh-TW labels carry zhuyin ruby', () => {
  const zh = panel(AIRPLANE_DASHBOARD, 'zh-tw');
  zh.dashboard.render(PLANE);
  const names = byClass(zh.root, 'dash-name');
  assert.equal(names.length, 4);
  for (const el of [...names, one(zh.root, 'dash-point')]) {
    assert.equal(el.lang, 'zh-Hant-TW');
    assert.match(el.innerHTML, /class="zy"/);
  }
  assert.deepEqual(byClass(zh.root, 'dash-cardinal').map((e) => e.textContent), ['北', '東', '南', '西']);
  const en = panel(AIRPLANE_DASHBOARD);
  en.dashboard.render(PLANE);
  assert.deepEqual(byClass(en.root, 'dash-name').map((e) => e.textContent), ['Radar', 'Compass', 'Height', 'Speed']);
  assert.deepEqual(byClass(en.root, 'dash-unit').map((e) => e.textContent), ['m', 'km/h']);
  assert.equal(one(en.root, 'dash-point').textContent, 'NE');
});

test('accessible: a named group; every dial is a meter with its value; the radar and the compass are named images', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  dashboard.render(PLANE);
  assert.equal(root.attrs['role'], 'group');
  assert.equal(root.attrs['aria-label'], 'Instruments');
  const aria = byClass(root, 'dash-face').map((e) => Object.fromEntries(Object.entries(e.attrs).filter(([k]) => k === 'role' || k.startsWith('aria-'))));
  assert.deepEqual(aria, [
    { role: 'img', 'aria-label': 'Taipei 101, 5 km, ahead right' },
    { role: 'img', 'aria-label': 'Compass: NE, 45°' },
    { role: 'meter', 'aria-label': 'Height', 'aria-valuemin': '0', 'aria-valuemax': '1500', 'aria-valuenow': '300', 'aria-valuetext': '300 m, green' },
    { role: 'meter', 'aria-label': 'Speed', 'aria-valuemin': '0', 'aria-valuemax': '350', 'aria-valuenow': '120', 'aria-valuetext': '120 km/h, yellow' },
  ]);
  assert.ok(all(root).every((e) => e.attrs['aria-live'] === undefined), 'the co-pilot bubble stays the one live region');
});

test('accessible: the spoken radar follows the whole kilometre and the 8-way direction, not the redraw key', () => {
  const { root, dashboard } = panel(AIRPLANE_DASHBOARD);
  const radar = one(/** @type {FakeElement} */ (root.children[0]), 'dash-face');
  const say = (/** @type {Partial<RadarContact>} */ change) => {
    dashboard.render({ ...PLANE, contacts: [{ ...TARGET, pinned: true, ...change }] });
    return radar.attrs['aria-label'];
  };
  assert.equal(say({ distanceM: 20000, bearingDeg: 0 }), 'Taipei 101, 20 km, ahead');
  assert.equal(say({ distanceM: 15000, bearingDeg: 0 }), 'Taipei 101, 15 km, ahead', 'the pinned mark did not move, its distance did');
  assert.equal(dashboard.stats().radar, 1, 'nothing was redrawn for it');
  assert.equal(writes(() => say({ distanceM: 15200, bearingDeg: 10 })), 0, 'the same words are not written again');
  for (const [deg, words] of /** @type {const} */ ([[45, 'ahead right'], [90, 'right'], [135, 'behind right'], [180, 'behind'], [-180, 'behind'], [-135, 'behind left'], [-90, 'left'], [-45, 'ahead left'], [-10, 'ahead']])) {
    assert.equal(say({ distanceM: 3000, bearingDeg: deg }), `Taipei 101, 3 km, ${words}`, `${deg}°`);
  }
  dashboard.render({ ...PLANE, contacts: [HOME] });
  assert.equal(radar.attrs['aria-label'], 'Landmarks around you', 'free fly');
});

test('the adapter imports no three and no core file beyond types', () => {
  const src = readFileSync(new URL('../js/ui/dashboard.js', import.meta.url), 'utf8');
  const runtime = importSpecifiers(src).filter((s) => !s.startsWith('../../types/'));
  assert.deepEqual(runtime, ['../i18n/i18n.js']);
});

// ---- the shell: data-view and the readings in main.js, on the manual clock ----

/** @param {Awaited<ReturnType<typeof runMain>>} run */
const tapView = (run) => /** @type {FakeElement} */ (run.page.el('flight').find('view-button')).click();

/** The dashboard part of the snapshot; fails when there is none. @param {Awaited<ReturnType<typeof runMain>>} run */
function dash(run) {
  const d = run.hook.snapshot().dashboard;
  assert.ok(d, 'the vehicle has a panel');
  return d;
}

test('the real loop: the plane starts inside with the panel drawn; the other views leave it alone', async () => {
  const run = await runMain('?mode=mission&test=1');
  const flight = run.page.el('flight');
  assert.equal(flight.attrs['data-view'], 'cockpit');
  assert.deepEqual(kinds(run.page.el('dashboard')), ['radar', 'compass', 'altitude', 'speed']);
  assert.equal(dash(run).shown, true);
  assert.deepEqual(Object.keys(dash(run).redraws), ['radar', 'compass', 'altitude', 'speed']);
  assert.ok(Object.values(dash(run).redraws).every((n) => n === 1), 'the first frame drew each instrument once');
  assert.deepEqual(dash(run).readings?.dials.map((d) => d.kind), ['altitude', 'speed']);
  for (const view of ['chase', 'side', 'top-down']) {
    tapView(run);
    assert.equal(flight.attrs['data-view'], view, 'set by the tap itself, before any frame');
    const root = run.page.el('dashboard');
    assert.equal(writes(() => { assert.equal(dash(run).shown, false); }), 0);
    const drawn = JSON.stringify(all(root).map((e) => [e.attrs, e.textContent]));
    run.hook.advance(1);
    assert.equal(JSON.stringify(all(root).map((e) => [e.attrs, e.textContent])), drawn, `${view}: the hidden panel is not drawn`);
    assert.equal(dash(run).readings, null);
  }
});

test('the real loop: coming back inside draws the panel before it shows', async () => {
  const run = await runMain('?mode=free&test=1');
  for (let i = 0; i < 3; i++) tapView(run);
  const flight = run.page.el('flight');
  const real = flight.setAttribute.bind(flight);
  /** @type {boolean[]} */
  const fresh = [];
  // A sentinel in the drawn panel: the redraw has to replace it before data-view flips.
  const face = one(/** @type {FakeElement} */ (run.page.el('dashboard').children[0]), 'dash-face');
  const readings = () => run.hook.snapshot().dashboard?.readings;
  assert.equal(readings(), null);
  flight.setAttribute = (k, v) => {
    if (k === 'data-view') fresh.push(run.hook.snapshot().view === 'cockpit' && readings() !== null);
    real(k, v);
  };
  tapView(run);
  assert.deepEqual(fresh, [true], 'the readings were drawn when the attribute flipped');
  assert.ok(face.attrs['aria-label']);
});

test('the real loop: every ship model has the bridge panel, no altimeter, and the one coast sample', async () => {
  for (const model of ['ship', 'ferry', 'container', 'tug', 'tallship']) {
    const run = await runMain(`?mode=mission&vehicle=ship&model=${model}&test=1`);
    assert.equal(run.hook.snapshot().modelId, model);
    assert.equal(dash(run).shown, false, `${model}: the ship starts in chase`);
    for (let i = 0; i < 3; i++) tapView(run);
    assert.equal(dash(run).shown, true);
    assert.deepEqual(kinds(run.page.el('dashboard')), ['radar', 'compass', 'speed'], model);
  }
  assert.equal(shoreSampleCount(), 1);
});
