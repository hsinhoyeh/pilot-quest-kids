// Contract tests (design doc, Test strategy §1). They run over the registry and the
// source tree, so a future vehicle or core file is covered without editing this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { REGISTRY, spawnVehicle } from '../js/vehicles/registry.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createMission } from '../js/core/mission.js';
import { VIEWS, cameraPose } from '../js/core/camera.js';
import { PANEL_BAND_FRACTION, createInstruments } from '../js/core/instruments.js';
import { EN, ZH_TW } from '../js/i18n/strings.js';
import { AIRPLANE_DASHBOARD } from '../js/vehicles/airplane/dashboard.js';
import { SHIP_DASHBOARD } from '../js/vehicles/ship/dashboard.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import {
  coreFiles, dtsAny, escapeHatches, importSpecifiers, listDts, listJs, purityViolations, read,
} from './support/scan.js';

/**
 * Every number reachable in a plain object, with its path.
 * @param {unknown} v
 * @param {string} path
 * @returns {Array<[string, number]>}
 */
function numbers(v, path = 'state') {
  if (typeof v === 'number') return [[path, v]];
  if (v !== null && typeof v === 'object') {
    return Object.entries(v).flatMap(([k, x]) => numbers(x, `${path}.${k}`));
  }
  return [];
}

test('registry: airplane and ship are available; rocket is listed and not spawnable', () => {
  const byId = new Map(REGISTRY.map((e) => [e.id, e]));
  assert.deepEqual([...byId.keys()].sort(), ['airplane', 'rocket', 'ship']);
  assert.equal(byId.get('airplane')?.available, true);
  assert.ok(byId.get('airplane')?.module, 'airplane has a module');
  assert.ok(spawnVehicle('airplane', HOME_RUNWAY_START), 'airplane spawns');
  // #72: the ship flow works end to end, so the ship is offered in normal play.
  assert.equal(byId.get('ship')?.available, true, 'ship is available');
  assert.ok(byId.get('ship')?.module, 'ship carries its module');
  assert.equal(spawnVehicle('ship', WORLD.harborSpawn)?.module.id, 'ship', 'ship spawns at the harbor');
  assert.equal(byId.get('rocket')?.available, false, 'rocket is not available');
  assert.equal(spawnVehicle('rocket', HOME_RUNWAY_START), null, 'rocket cannot spawn');
  assert.equal(spawnVehicle('rocket', WORLD.harborSpawn), null, 'rocket cannot spawn at the harbor either');
  // #106: the rocket has no module, so no camera offsets either; nothing can ask it for a pose.
  // A module that leaves cameraOffsets out gets DEFAULT_CAMERA_OFFSETS (test/camera-pose.test.js).
  assert.equal(byId.get('rocket')?.module, undefined, 'rocket has no module (and no camera offsets)');
});

/** Where each vehicle starts in the conformance run: its own home in the world. */
const HOME = /** @type {const} */ ({ airplane: HOME_RUNWAY_START, ship: WORLD.harborSpawn, rocket: HOME_RUNWAY_START });

test('every registry vehicle with a module satisfies the VehicleModule contract', () => {
  for (const entry of REGISTRY.filter((e) => e.available)) {
    assert.ok(entry.module, `${entry.id}: available entry carries a module`);
  }
  const covered = REGISTRY.filter((e) => e.module);
  assert.ok(covered.some((e) => e.available), 'at least one vehicle is available');
  assert.ok(covered.some((e) => e.id === 'ship'), 'the ship stub is covered (#67)');
  // Vehicle models (M0): every ModelEntry of every entry, available or not; an entry with no
  // models list is covered through its module.
  const modules = covered.flatMap((e) => (e.models ?? [{ module: e.module }]).map((m) => ({ entry: e, mod: m.module })));
  assert.ok(modules.length >= covered.length, `${modules.length} modules`);
  for (const { entry, mod } of modules) {
    assert.ok(mod, `${entry.id}: entry carries a module`);
    assert.equal(mod.id, entry.id, `${entry.id}: module id matches its registry id`);
    assert.ok(mod.controls.length > 0, `${entry.id}: declares its controls`);
    assert.ok(mod.modelId.length > 0, `${entry.id}: names a model for the view`);

    // Camera offsets next to modelId (#106): declared, finite, the outside views farther out
    // than the mesh bounds, and a pose for every view at the vehicle's home.
    const cam = mod.cameraOffsets;
    assert.ok(cam, `${entry.id}: declares cameraOffsets next to its modelId`);
    for (const [path, n] of numbers(cam, 'cameraOffsets')) assert.ok(Number.isFinite(n), `${entry.id}: ${path} is finite`);
    for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
      assert.ok(cam.bounds.min[axis] < cam.bounds.max[axis], `${entry.id}: bounds.${axis} is not empty`);
    }
    // The farthest corner of the bounds from the origin, worked out here, not with the camera's own helper.
    let farthestCorner = 0;
    for (const x of [cam.bounds.min.x, cam.bounds.max.x]) for (const y of [cam.bounds.min.y, cam.bounds.max.y]) {
      for (const z of [cam.bounds.min.z, cam.bounds.max.z]) farthestCorner = Math.max(farthestCorner, Math.hypot(x, y, z));
    }
    for (const orbit of [cam.chase, cam.side, cam.topDown]) {
      assert.ok(orbit.distance > farthestCorner, `${entry.id}: an outside view starts outside the mesh bounds`);
    }
    const home = mod.spawn(HOME[entry.id]);
    for (const view of VIEWS) {
      for (const [path, n] of numbers(cameraPose(view, home, mod, WORLD), view)) {
        assert.ok(Number.isFinite(n), `${entry.id}: ${path} is finite`);
      }
    }

    let s = mod.spawn(HOME[entry.id]);
    for (let i = 0; i < 600; i++) {
      const out = mod.step(s, NEUTRAL_INPUT, { world: WORLD, dt: DT });
      assert.ok(Array.isArray(out.events), `${entry.id}: step returns an events array`);
      s = out.state;
    }
    for (const [path, n] of numbers(s)) assert.ok(Number.isFinite(n), `${entry.id}: ${path} is finite (${n})`);

    for (const checkpoint of /** @type {const} */ (['runway-start', 'approach-start', 'dock-approach', 'none'])) {
      // The mission is optional (#70): without one, in free fly, and on a mission.
      for (const [label, reset] of /** @type {const} */ ([
        ['no mission', mod.resetAfterBump(s, checkpoint, WORLD)],
        ['free fly', mod.resetAfterBump(s, checkpoint, WORLD, null)],
        ['a mission', mod.resetAfterBump(s, checkpoint, WORLD, createMission('sydney'))],
      ])) {
        for (const [path, n] of numbers(reset)) assert.ok(Number.isFinite(n), `${entry.id}: reset at ${checkpoint} (${label}) ${path} is finite`);
      }
      if (entry.id === 'airplane') {
        assert.deepEqual(mod.resetAfterBump(s, checkpoint, WORLD, createMission('sydney')), mod.resetAfterBump(s, checkpoint, WORLD),
          `airplane: the reset at ${checkpoint} ignores the mission`);
      }
    }

    const kinds = mod.gauges(s, 'takeoff').map((g) => g.kind);
    assert.ok(kinds.includes('speed'), `${entry.id}: has a speed gauge`);
    assert.ok(kinds.includes('altitude'), `${entry.id}: has an altitude gauge`);

    assert.ok(mod.guidance.mission.length > 0, `${entry.id}: mission script is not empty`);
    for (const step of [...mod.guidance.mission, ...mod.guidance.free]) {
      for (const key of [step.promptKey, step.hintKey]) {
        assert.ok(Object.hasOwn(EN, key), `${entry.id}/${step.id}: '${key}' exists in EN`);
        assert.ok(Object.hasOwn(ZH_TW, key), `${entry.id}/${step.id}: '${key}' exists in ZH_TW`);
      }
    }
  }
});

// ---- cockpit dashboard (docs/architecture/cockpit-dashboard.md, Contracts) ----

/** Every model of every registry vehicle that has a module, with its vehicle's home. */
const MODELS = REGISTRY.flatMap((e) => (e.models ?? []).map((m) => ({ id: e.id, modelId: m.spec.id, mod: m.module })));

/** Every mission a flight can be on: each landmark, on the way out and on the way home. */
const MISSIONS = LANDMARKS.flatMap((l) => {
  const out = createMission(l.id);
  return [out, { ...out, flownBy: true, heading: /** @type {const} */ ('home') }];
});

test("dashboard: every airplane and ship model carries its vehicle's one spec", () => {
  assert.ok(MODELS.some((m) => m.id === 'airplane') && MODELS.some((m) => m.id === 'ship'));
  for (const { id, modelId, mod } of MODELS) {
    assert.equal(mod.dashboard, id === 'ship' ? SHIP_DASHBOARD : AIRPLANE_DASHBOARD, modelId);
  }
});

test('dashboard: every spec is consistent: mark ids, highlights, ranges, names and dials', () => {
  for (const { id, modelId, mod } of MODELS) {
    const spec = mod.dashboard;
    assert.ok(spec, modelId);
    const ids = spec.marks.map((m) => m.id);
    assert.equal(new Set(ids).size, ids.length, `${modelId}: mark ids are unique`);
    for (const a of spec.always) assert.ok(ids.includes(a), `${modelId}: always '${a}' is a mark`);
    assert.equal(spec.highlight(null), null, `${modelId}: free fly highlights nothing`);
    for (const mission of MISSIONS) {
      const h = spec.highlight(mission);
      assert.ok(h === null || ids.includes(h), `${modelId}: highlight '${h}' is a mark`);
    }
    assert.ok(spec.rangeM > spec.ringM && spec.ringM > 0, `${modelId}: rangeM > ringM > 0`);
    for (const [path, n] of numbers(spec, 'dashboard')) assert.ok(Number.isFinite(n), `${modelId}: ${path} is finite`);
    for (const m of spec.marks) {
      assert.ok(Object.hasOwn(EN, m.nameKey) && Object.hasOwn(ZH_TW, m.nameKey), `${modelId}: '${m.nameKey}' has strings`);
      if (m.kind === 'runway' || m.kind === 'dock') {
        assert.ok(m.headingRad !== undefined && (m.lengthM ?? 0) > 0, `${modelId}: ${m.id} is a bar`);
      }
    }
    const gauges = mod.gauges(mod.spawn(HOME[id]), 'takeoff').map((g) => g.kind);
    for (const d of spec.dials) {
      assert.ok(gauges.includes(d.kind), `${modelId}: the module has a ${d.kind} gauge`);
      assert.ok(d.numberStep > 0 && d.tickStep > 0, `${modelId}: ${d.kind} steps`);
    }
  }
});

test('dashboard: the plane has an altimeter and a speed dial, the ship a speed dial and the coast', () => {
  assert.deepEqual(AIRPLANE_DASHBOARD.dials, [
    { kind: 'altitude', unit: 'm', numberStep: 10, tickStep: 500 },
    { kind: 'speed', unit: 'km/h', numberStep: 5, tickStep: 50 },
  ]);
  assert.deepEqual(SHIP_DASHBOARD.dials, [{ kind: 'speed', unit: 'km/h', numberStep: 1, tickStep: 10 }]);
  assert.deepEqual([AIRPLANE_DASHBOARD.rangeM, AIRPLANE_DASHBOARD.ringM, AIRPLANE_DASHBOARD.coast], [8000, 4000, false]);
  assert.deepEqual([SHIP_DASHBOARD.rangeM, SHIP_DASHBOARD.ringM, SHIP_DASHBOARD.coast], [1500, 750, true]);
});

test('dashboard: the plane marks the 8 landmarks and the home runway, the ship its 4 docks and the harbor', () => {
  assert.deepEqual(AIRPLANE_DASHBOARD.marks.map((m) => [m.id, m.kind, m.pos.x, m.pos.z]), [
    ['taipei101', 'landmark', 3000, 4000], ['eiffel', 'landmark', -4500, 3500],
    ['pyramids', 'landmark', 6500, -2500], ['liberty', 'landmark', -6000, -3000],
    ['fuji', 'landmark', 1500, -7000], ['greatwall', 'landmark', -2000, 8000],
    ['sydney', 'landmark', 8000, 5500], ['bigben', 'landmark', -8500, 1500],
    ['home', 'runway', 0, 0],
  ]);
  const home = AIRPLANE_DASHBOARD.marks.at(-1);
  assert.deepEqual([home?.headingRad, home?.lengthM], [0, 1200]);
  assert.deepEqual(AIRPLANE_DASHBOARD.always, ['home']);
  assert.deepEqual(SHIP_DASHBOARD.marks.map((m) => [m.id, m.kind, m.pos.x, m.pos.z]), [
    ['dock:sydney', 'dock', -10073.5, -6300], ['dock:liberty', 'dock', -10073.5, -5900],
    ['dock:bigben', 'dock', -10073.5, -5100], ['dock:taipei101', 'dock', -10073.5, -4750],
    ['harbor', 'harbor', -10048.5, -5500],
  ]);
  assert.deepEqual(SHIP_DASHBOARD.always, ['harbor']);
  assert.deepEqual(SHIP_DASHBOARD.marks.map((m) => m.nameKey),
    ['lm_sydney_name', 'lm_liberty_name', 'lm_bigben_name', 'lm_taipei101_name', 'dash_harbor'], 'a dock is spoken by its landmark');
});

test('dashboard: the plane highlights the landmark, then home; the ship its dock, or nothing inland', () => {
  const coastal = ['taipei101', 'liberty', 'sydney', 'bigben'];
  for (const mission of MISSIONS) {
    assert.equal(AIRPLANE_DASHBOARD.highlight(mission), mission.heading === 'home' ? 'home' : mission.target);
    assert.equal(SHIP_DASHBOARD.highlight(mission), coastal.includes(mission.target) ? `dock:${mission.target}` : null);
  }
});

test("dashboard: every model's readings have the spec's dials, in order, and a key per instrument it has", () => {
  for (const { id, modelId, mod } of MODELS) {
    const spec = mod.dashboard;
    assert.ok(spec, modelId);
    const readings = createInstruments(spec, mod.gauges).read(mod.spawn(HOME[id]), 'takeoff', null, null);
    assert.deepEqual(readings.dials.map((d) => [d.kind, d.unit]), spec.dials.map((d) => [d.kind, d.unit]), modelId);
    assert.deepEqual(Object.keys(readings.keys).sort(), ['compass', 'radar', ...spec.dials.map((d) => d.kind)].sort(), modelId);
    for (const [path, n] of numbers(readings, 'readings')) assert.ok(Number.isFinite(n), `${modelId}: ${path} is finite`);
  }
});

/** The dial maxima the design fixes, in shown units: 90 m/s is 324 km/h, 100 is 360, 16 is 57.6, 18 is 64.8. */
const DIAL_MAX = /** @type {const} */ ([
  ['airplane', 'speed', 90, 350], ['airplane', 'speed', 100, 400], ['airplane', 'altitude', 1500, 1500],
  ['ship', 'speed', 16, 60], ['ship', 'speed', 18, 70],
]);
for (const [id, kind, gaugeMax, max] of DIAL_MAX) {
  test(`dashboard: a ${id} ${kind} gauge up to ${gaugeMax} is a dial up to ${max}`, () => {
    const spec = id === 'ship' ? SHIP_DASHBOARD : AIRPLANE_DASHBOARD;
    const gauges = () => spec.dials.map((d) => ({ kind: d.kind, value: 0, max: d.kind === kind ? gaugeMax : 1, zone: /** @type {const} */ ('green') }));
    const mod = REGISTRY.find((e) => e.id === id)?.module;
    assert.ok(mod);
    const readings = createInstruments(spec, gauges).read(mod.spawn(HOME[id]), 'takeoff', null, null);
    assert.equal(readings.dials.find((d) => d.kind === kind)?.max, max);
  });
}

test('dashboard: the panel band is a quarter of the screen height', () => {
  assert.equal(PANEL_BAND_FRACTION, 0.25);
});

test('dashboard: no file under js/view imports the instruments or a dashboard, so the 3D scene pays nothing', () => {
  const files = listJs('js/view');
  assert.ok(files.length > 0, 'found the view files');
  const bad = files.flatMap((f) => importSpecifiers(read(f)).filter((s) => /\/(instruments|dashboard)\.js$/.test(s)).map((s) => `${f}: ${s}`));
  assert.deepEqual(bad, []);
});

test('core purity: no file under js/core, js/vehicles, js/world, nor the pure painters in js/view, imports three, DOM or a path outside the core', () => {
  const files = coreFiles();
  assert.ok(files.length >= 10, `found the core files (${files.length})`);
  const violations = files.flatMap((f) => purityViolations(f, read(f), files));
  assert.deepEqual(violations, []);
});

test('no type escape hatches: no @ts-nocheck, @ts-ignore or exported any in js/', () => {
  const js = listJs('js');
  assert.ok(js.length > 0, 'found js files');
  const dts = listDts('types');
  assert.ok(dts.includes('types/contracts.d.ts'), 'found the contracts');
  const violations = [
    ...js.flatMap((f) => escapeHatches(f, read(f))),
    ...dts.flatMap((f) => dtsAny(f, read(f))),
  ];
  assert.deepEqual(violations, []);
});

// The scanners must catch what they claim to catch, or the two tests above pass vacuously.
const PURITY_CASES = [
  { name: 'three import', src: "import * as THREE from 'three';", bad: true },
  { name: 'relative import inside the core', src: "import { DT } from '../core/clock.js';", bad: false },
  { name: 'import escaping the core', src: "import { x } from '../view/scene.js';", bad: true },
  { name: 'dynamic import of three', src: "const t = await import('three');", bad: true },
  { name: 're-export from outside', src: "export { y } from '../ui/hud.js';", bad: true },
  { name: 'document use', src: 'export const a = document.title;', bad: true },
  { name: 'window use', src: 'window.x = 1;', bad: true },
  { name: 'localStorage use', src: "localStorage.getItem('k');", bad: true },
  { name: 'global mentioned in a comment only', src: '// never touch document here\nexport const a = 1;', bad: false },
  { name: 'global mentioned in a string only', src: "export const a = 'window';", bad: false },
  { name: 'property named like a global', src: 'export const a = (o) => o.window;', bad: false },
];
for (const c of PURITY_CASES) {
  test(`purity scanner: ${c.name} → ${c.bad ? 'flagged' : 'clean'}`, () => {
    const allowed = ['js/core/clock.js', 'js/vehicles/x.js'];
    const got = purityViolations('js/vehicles/x.js', c.src, allowed);
    assert.equal(got.length > 0, c.bad, got.join('; '));
  });
}

const HATCH_CASES = [
  { name: '@ts-nocheck', src: '// @ts-nocheck\nexport const a = 1;', bad: true },
  { name: '@ts-ignore', src: '// @ts-ignore\nconst a = b;', bad: true },
  { name: '@ts-expect-error without reason', src: '// @ts-expect-error\nconst a = b;', bad: true },
  { name: '@ts-expect-error with reason', src: '// @ts-expect-error -- three types lag the vendored build\nconst a = b;', bad: false },
  { name: 'exported @type {any}', src: '/** @type {any} */\nexport const a = 1;', bad: true },
  { name: 'exported @returns {any}', src: '/** @returns {any} */\nexport function f() {}', bad: true },
  { name: 'exported any[] param', src: '/** @param {any[]} x */\nexport function f(x) {}', bad: true },
  { name: 'non-exported local any', src: '/** @type {any} */\nconst a = 1;', bad: false },
  { name: 'exported typed declaration', src: '/** @type {number} */\nexport const a = 1;', bad: false },
  { name: 'word "any" in prose', src: '/** Returns any landmark id. @returns {string} */\nexport function f() {}', bad: false },
  // #184: only a doc comment's own text counts, never the values and strings after it.
  { name: 'English "any" after an inline @type {const}', src: "export const EN = /** @type {const} */ ({\n  a: 'Fly any plane',\n});\n/** @type {number} */\nexport const b = 1;", bad: false },
  { name: 'inline any cast in a value, before a later doc comment', src: 'const a = /** @type {any} */ (b);\n/** @type {number} */\nexport const c = 1;', bad: false },
  { name: 'doc comment quoted inside a string', src: "const a = '/** @type {any} */ export';", bad: false },
  { name: 'exported any after an inline @type {const}', src: "const a = /** @type {const} */ ({ b: 'c' });\n/** @type {any} */\nexport const d = 1;", bad: true },
  { name: 'exported any after a string that opens a comment', src: "const a = 'image/*';\n/** @type {any} */\nexport const b = 1;", bad: true },
  { name: 'exported any with a line comment before export', src: '/** @type {any} */\n// note\nexport const a = 1;', bad: true },
  { name: 'exported any with a block comment before export', src: '/** @type {any} */\n/* note */\nexport const a = 1;', bad: true },
  { name: 'comment opener inside a line comment does not reach a later export', src: '/** @type {any} */\n// see /*\nconst a = 1; /* end */\nexport const b = 2;', bad: false },
  // A typedef or callback is exported wherever its comment sits.
  { name: '@typedef with any', src: '/** @typedef {{ a: any }} Foo */\nconst b = 1;', bad: true },
  { name: '@callback with an any param', src: '/**\n * @callback Cb\n * @param {any} x\n */\nconst b = 1;', bad: true },
  { name: 'typed @typedef', src: '/** @typedef {{ a: number }} Foo */\nconst b = 1;', bad: false },
  // #19: the other spellings of `any`, and the types that say nothing about a value.
  ...['*', '?', 'any', 'Object', 'Function', 'Array', '...*', '*=', '*[]', 'number|*', 'Array<*>', 'Array<?>',
    'Promise<Object>', 'Array[]', '{ a: { b: number }; c: * }', "import('./t.js').Box<*>",
  ].map((type) => ({ name: `exported @param {${type}}`, src: `/** @param {${type}} x */\nexport function f(x) {}`, bad: true })),
  ...['?string', 'string?', '?Array<number>', 'number[]', 'Array<number>', 'Array.<number>', 'Object<string, number>',
    'object', '{ a?: number; b?: Object<string, string> }', 'ArrayBuffer', 'THREE.Object3D', '() => void', "'*' | '?'",
  ].map((type) => ({ name: `exported @param {${type}}`, src: `/** @param {${type}} x */\nexport function f(x) {}`, bad: false })),
  { name: 'exported @returns {*}', src: '/** @returns {*} */\nexport function f() {}', bad: true },
  { name: '@typedef {any}', src: '/** @typedef {any} Foo */', bad: true },
  { name: '@typedef {*} away from any export', src: '/** @typedef {*} Foo */\nconst a = 1;', bad: true },
  { name: '@property {Function} in a @typedef', src: '/**\n * @typedef {object} Foo\n * @property {Function} run\n */', bad: true },
  { name: 'multi-line type: the line gutter is not a {*}', src: '/**\n * @typedef {{\n *   a: number;\n *   b: string;\n * }} Foo\n */', bad: false },
  { name: 'multi-line type holding a *', src: '/**\n * @typedef {{\n *   a: *;\n * }} Foo\n */', bad: true },
  { name: 'braces in prose and {@link}', src: '/** Draws {*} like {@link Object}. @returns {string} */\nexport function f() {}', bad: false },
  { name: 'non-exported @param {*}', src: '/** @param {*} x */\nfunction f(x) {}', bad: false },
  { name: 'inline param @type {any}', src: 'export function f(/** @type {any} */ x) {}', bad: true },
  { name: 'inline second param {*}', src: 'export async function f(a, /** @type {*} */ x) {}', bad: true },
  { name: 'inline param of an exported arrow', src: 'export const f = (/** @type {Object} */ x) => x;', bad: true },
  { name: 'inline param of an exported function expression', src: 'export const f = function (/** @type {any} */ x) {};', bad: true },
  { name: 'inline param of a default export', src: 'export default function (/** @type {any} */ x) {}', bad: true },
  { name: 'inline param after a default with parens', src: 'export function f(a = g(1, 2), /** @type {any} */ x) {}', bad: true },
  { name: 'typed inline param', src: 'export function f(/** @type {number} */ x) {}', bad: false },
  { name: 'inline param of a local function', src: 'function f(/** @type {any} */ x) {}\nexport const a = 1;', bad: false },
  { name: 'cast in the body of an exported function', src: 'export function f(x) { return g(/** @type {any} */ (x)); }', bad: false },
  { name: 'cast inside a default value', src: 'export function f(a = g(1, /** @type {any} */ (b))) {}', bad: false },
  { name: 'cast in a parenthesised exported value', src: 'export const a = (/** @type {any} */ (b)).c;', bad: false },
  { name: 'exported function quoted in a line comment', src: '// export function f(\nfunction g(/** @type {any} */ x) {}', bad: false },
];
for (const c of HATCH_CASES) {
  test(`escape-hatch scanner: ${c.name} → ${c.bad ? 'flagged' : 'clean'}`, () => {
    assert.equal(escapeHatches('js/x.js', c.src).length > 0, c.bad);
  });
}

test('escape-hatch scanner: the word "any" in a real EN string is not a type (#184)', () => {
  const src = read('js/i18n/strings.js');
  const withAny = src.replace("'Pilot Quest Kids'", "'Fly any plane'");
  assert.notEqual(withAny, src, 'the fixture string was found');
  assert.deepEqual(escapeHatches('js/i18n/strings.js', withAny), []);
});

test('escape-hatch scanner: any in a .d.ts is flagged, in a comment it is not', () => {
  assert.equal(dtsAny('t.d.ts', 'export type X = any;').length, 1);
  assert.equal(dtsAny('t.d.ts', '// any key\nexport type X = string;').length, 0);
});

test('import scanner: static, side-effect, dynamic and re-export forms', () => {
  const src = [
    "import a from './a.js';",
    "import { b, c } from './b.js';",
    "import './side.js';",
    "export * from './d.js';",
    "const e = import('./e.js');",
    "// import x from './commented.js';",
  ].join('\n');
  assert.deepEqual(importSpecifiers(src), ['./a.js', './b.js', './side.js', './d.js', './e.js']);
});
