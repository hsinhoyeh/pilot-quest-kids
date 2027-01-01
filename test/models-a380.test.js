// Vehicle models P1: the A380 (#148; docs/architecture/vehicle-models.md, components 2, 6 and 7;
// PRD "Later phases"). The M0 guard suites (models*.test.js, view-harbor.test.js,
// camera-pose.test.js, trademarks.test.js) already loop over every model of the registry; this
// file checks what is particular to the A380: its registry entry, its labels and its fictional
// airline in both languages, that it is bigger and slower to turn than the A350-1000, and that its
// mesh reads as a four-engine double-deck jumbo painted only in its livery. Expected strings,
// sizes, the cockpit eye and the neutral greys are literals here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { REGISTRY, findModel, spawnVehicle } from '../js/vehicles/registry.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

register('./support/three-hook.js', import.meta.url);
const THREE = await import('three');
const { vehicleModel } = await import('../js/view/vehicle-models.js');
const { buildStage } = await import('../js/view/stage.js');

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */

const ID = 'a380';
const DEG = Math.PI / 180;
const planes = REGISTRY.find((e) => e.id === 'airplane')?.models ?? [];
const entry = planes.find((m) => m.spec.id === ID);
const a350 = planes.find((m) => m.spec.id === 'a350-1000');

test('the A380 is an airplane model with its own module and card', () => {
  assert.ok(entry, 'listed among the airplane models');
  assert.equal(entry.spec.vehicle, 'airplane');
  assert.equal(entry.spec.card, 'assets/models/a380.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, AIRPLANE, 'not the default module');
  assert.equal(entry.module.guidance, AIRPLANE.guidance, 'the same co-pilot script');
});

test('the A380 is available: found by its id, and it spawns as itself', () => {
  assert.ok(entry);
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'airplane');
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, REGISTRY, ID)?.module, entry.module);
});

test('its card label is the plain model name, and it flies for the fictional "Moon Whale Air 月亮鯨航空"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_a380');
  assert.equal(EN.model_a380, 'A380');
  assert.equal(ZH_TW.model_a380, 'A380');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Moon Whale Air');
  assert.equal(ZH_TW[nameKey], '月亮鯨航空');
});

test('its cockpit eye is pinned by a literal, and the view draws from the same eye', () => {
  assert.ok(entry);
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: 0, y: 4.6, z: -8.2 });
  assert.equal(vehicleModel(ID).eye, entry.spec.camera.cockpit);
});

// ---- the feel: bigger and slower to turn than the A350-1000 -----------------------------------

/**
 * The plane after holding `input` for `seconds` from `start`.
 * @param {PlaneModule} module @param {PlaneState} start @param {number} seconds
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 */
function hold(module, start, seconds, input) {
  let s = start;
  for (let i = 0; i < Math.round(seconds / DT); i++) s = module.step(s, { ...NEUTRAL_INPUT, ...input }, { world: WORLD, dt: DT }).state;
  return s;
}

/** Level flight at 800 m and 60 m/s, heading north. @param {PlaneModule} module */
const cruising = (module) => /** @type {PlaneState} */ (module.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }));

test('it is slower to turn than the A350-1000: it rolls in more slowly and, at the same bank and speed, turns less', () => {
  assert.ok(entry && a350);
  const big = /** @type {PlaneModule} */ (entry.module);
  const twin = /** @type {PlaneModule} */ (a350.module);
  // Rolling in: 0.4 s of full bank input from level (neither reaches the 30° bank limit).
  const rollBig = hold(big, cruising(big), 0.4, { throttle: 0.6, bank: 1 }).bank;
  const rollTwin = hold(twin, cruising(twin), 0.4, { throttle: 0.6, bank: 1 }).bank;
  assert.ok(rollBig > 0 && rollBig < rollTwin, `bank after 0.4 s: ${(rollBig / DEG).toFixed(2)}° vs ${(rollTwin / DEG).toFixed(2)}°`);
  // Turning: one step held at the 30° bank limit (full bank input keeps both there) at 60 m/s,
  // with throttle 0.6 of a 100 m/s top speed (both models' vMax) holding the speed at 60, so only
  // the turn law differs.
  const banked = (/** @type {PlaneModule} */ m) => ({ ...cruising(m), bank: 30 * DEG });
  const input = { ...NEUTRAL_INPUT, throttle: 0.6, bank: 1 };
  const turnBig = /** @type {PlaneState} */ (big.step(banked(big), input, { world: WORLD, dt: DT }).state);
  const turnTwin = /** @type {PlaneState} */ (twin.step(banked(twin), input, { world: WORLD, dt: DT }).state);
  // Precondition: a changed top speed must fail here, not let the comparison stop pinning the turn law.
  assert.equal(turnBig.speed, 60, 'the A380 steps at 60 m/s');
  assert.equal(turnTwin.speed, 60, 'the A350-1000 steps at 60 m/s');
  assert.ok(turnBig.heading > 0 && turnBig.heading < turnTwin.heading, `heading after one step: ${turnBig.heading} vs ${turnTwin.heading} rad`);
});

test('it pitches more gently than the A350-1000: from level flight, full nose-up input raises its nose less far in 0.4 s', () => {
  assert.ok(entry && a350);
  const big = /** @type {PlaneModule} */ (entry.module);
  const twin = /** @type {PlaneModule} */ (a350.module);
  // 0.4 s of full nose-up input from level (neither reaches the 15° pitch limit).
  const pitchBig = hold(big, cruising(big), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  const pitchTwin = hold(twin, cruising(twin), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  assert.ok(pitchBig > 0 && pitchBig < pitchTwin, `pitch after 0.4 s: ${(pitchBig / DEG).toFixed(2)}° vs the A350-1000's ${(pitchTwin / DEG).toFixed(2)}°`);
});

test('it is heavier than the default and the A350-1000: on the runway at full throttle it gathers speed more slowly', () => {
  assert.ok(entry && a350);
  const runway = (/** @type {PlaneModule} */ m) => hold(m, /** @type {PlaneState} */ (m.spawn(HOME_RUNWAY_START)), 8, { throttle: 1 }).speed;
  const big = runway(/** @type {PlaneModule} */ (entry.module));
  const twin = runway(/** @type {PlaneModule} */ (a350.module));
  const little = runway(/** @type {PlaneModule} */ (AIRPLANE));
  assert.ok(big < little - 0.5, `after 8 s: ${big.toFixed(2)} vs the default's ${little.toFixed(2)} m/s`);
  assert.ok(big < twin, `after 8 s: ${big.toFixed(2)} vs the A350-1000's ${twin.toFixed(2)} m/s`);
});

// ---- the mesh ---------------------------------------------------------------------------------

/** Neutral greys a mesh may use besides its livery (engines' fan faces, wheels): literals. */
const NEUTRALS = [0x9aa3ad, 0x4a525c];

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "a380", with no harbor', () => {
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.harbor, false);
  const stage = buildStage(WORLD, ID);
  assert.equal(stage.vehicle.name, ID);
  const names = stage.objects.map((o) => o.name);
  assert.ok(!names.includes('harbor') && !names.includes('ship-pads'), names.join(', '));
});

test('it is bigger than the A350-1000: about 20 m long and 20 m across, wheels at y = 0', () => {
  const size = box(vehicleModel(ID).build()).getSize(new THREE.Vector3());
  const twin = box(vehicleModel('a350-1000').build()).getSize(new THREE.Vector3());
  assert.ok(size.z >= 18 && size.z <= 22, `length ${size.z.toFixed(1)} m`);
  assert.ok(size.x >= 18 && size.x <= 22, `span ${size.x.toFixed(1)} m`);
  assert.ok(size.z > twin.z && size.x > twin.x && size.y > twin.y, `${size.x.toFixed(1)} x ${size.y.toFixed(1)} x ${size.z.toFixed(1)} against the A350's ${twin.x.toFixed(1)} x ${twin.y.toFixed(1)} x ${twin.z.toFixed(1)}`);
  const min = box(vehicleModel(ID).build()).min.y;
  assert.ok(min > -0.01 && min < 0.01, `wheels at y = 0 (${min.toFixed(3)})`);
});

test('it reads as a double-deck jumbo: a fuselage taller than wide, two rows of windows one above the other, four engines, a tall tail', () => {
  const mesh = vehicleModel(ID).build();
  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return box(o);
  };
  const fuselage = part('fuselage');
  const width = fuselage.max.x - fuselage.min.x;
  const height = fuselage.max.y - fuselage.min.y;
  assert.ok(height >= 1.25 * width, `double-deck: ${height.toFixed(2)} m tall against ${width.toFixed(2)} m wide`);

  const upper = part('windows-upper');
  const lower = part('windows-lower');
  assert.ok(upper.min.y > lower.max.y, `the upper deck's windows (from ${upper.min.y.toFixed(2)} m) sit above the lower deck's (to ${lower.max.y.toFixed(2)} m)`);
  for (const [name, row] of /** @type {const} */ ([['upper', upper], ['lower', lower]])) {
    assert.ok(row.min.y > fuselage.min.y && row.max.y < fuselage.max.y, `${name} row within the fuselage's height`);
    assert.ok(row.min.x < 0 && row.max.x > 0, `${name} row on both sides`);
    assert.ok(row.max.z - row.min.z >= 8, `${name} row runs ${(row.max.z - row.min.z).toFixed(1)} m along the cabin`);
  }

  let engines = 0;
  mesh.traverse((o) => { if (o.name.startsWith('engine')) engines++; });
  assert.equal(engines, 4, 'exactly four engines');
  const boxes = ['engine-left-outer', 'engine-left-inner', 'engine-right-inner', 'engine-right-outer'].map(part);
  const centres = boxes.map((b) => (b.min.x + b.max.x) / 2);
  assert.ok(centres.every((x, i) => i === 0 || x > /** @type {number} */ (centres[i - 1])), `left to right: ${centres.map((x) => x.toFixed(1)).join(', ')}`);
  assert.ok(/** @type {number} */ (centres[1]) < 0 && /** @type {number} */ (centres[2]) > 0, 'two engines each side');

  const fin = part('fin');
  assert.ok(fin.max.y - fuselage.max.y >= 2, `tall tail: the fin rises ${(fin.max.y - fuselage.max.y).toFixed(2)} m above the fuselage`);
  assert.ok(fin.min.z > 0, 'the fin is at the back');
});

test('the livery paints the mesh: only its body, trim, accent and window colours plus two neutral greys, each livery colour used', () => {
  assert.ok(entry?.spec.livery);
  const c = entry.spec.livery.colors;
  const allowed = new Set([c.body, c.trim, c.accent, c.window, ...NEUTRALS]);
  const used = new Set();
  vehicleModel(ID).build().traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const mat = /** @type {import('three').MeshLambertMaterial} */ (m);
      assert.ok(mat instanceof THREE.MeshLambertMaterial, `${o.name}: a Lambert material`);
      assert.equal(mat.flatShading, true, `${o.name}: flat shaded`);
      assert.equal(mat.map, null, `${o.name}: no texture`);
      const hex = mat.color.getHex();
      assert.ok(allowed.has(hex), `${o.name}: colour #${hex.toString(16)} is outside the livery`);
      used.add(hex);
    }
  });
  for (const [k, v] of Object.entries(c)) assert.ok(used.has(v), `livery ${k} #${v.toString(16)} is used`);
});
