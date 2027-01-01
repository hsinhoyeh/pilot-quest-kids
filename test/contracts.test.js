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
import { EN, ZH_TW } from '../js/i18n/strings.js';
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
];
for (const c of HATCH_CASES) {
  test(`escape-hatch scanner: ${c.name} → ${c.bad ? 'flagged' : 'clean'}`, () => {
    assert.equal(escapeHatches('js/x.js', c.src).length > 0, c.bad);
  });
}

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
