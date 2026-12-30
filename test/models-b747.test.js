// Vehicle models P1: the 747 (#149; docs/architecture/vehicle-models.md, components 2, 6 and 7;
// PRD "Later phases"). The M0 guard suites (models*.test.js, view-harbor.test.js,
// camera-pose.test.js, trademarks.test.js) already loop over every model of the registry; this
// file checks what is particular to the 747: its registry entry and availability, its labels and its fictional
// airline in both languages, that it is livelier than the A380 and still heavier than the default,
// that its size sits between the A350-1000 and the A380, and that its mesh reads as a four-engine
// jumbo with a hump over the front of a round fuselage, painted only in its livery. Expected
// strings, sizes, the cockpit eye and the neutral greys are literals here.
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

const ID = 'b747';
const DEG = Math.PI / 180;
const planes = REGISTRY.find((e) => e.id === 'airplane')?.models ?? [];
const entry = planes.find((m) => m.spec.id === ID);
const a380 = planes.find((m) => m.spec.id === 'a380');

test('the 747 is an airplane model with its own module and card', () => {
  assert.ok(entry, 'listed among the airplane models');
  assert.equal(entry.spec.vehicle, 'airplane');
  assert.equal(entry.spec.card, 'assets/models/b747.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, AIRPLANE, 'not the default module');
  assert.equal(entry.module.guidance, AIRPLANE.guidance, 'the same co-pilot script');
});

test('the 747 is available: found by its id, and it spawns as itself', () => {
  assert.ok(entry);
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'airplane');
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, REGISTRY, ID)?.module, entry.module);
});

test('its card label is the plain model name, and it flies for the fictional "Pudding Hippo Air 布丁河馬航空"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_b747');
  assert.equal(EN.model_b747, '747');
  assert.equal(ZH_TW.model_b747, '747');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Pudding Hippo Air');
  assert.equal(ZH_TW[nameKey], '布丁河馬航空');
});

test('its cockpit eye is pinned by a literal, up on the hump, and the view draws from the same eye', () => {
  assert.ok(entry);
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: 0, y: 4.3, z: -7.4 });
  assert.equal(vehicleModel(ID).eye, entry.spec.camera.cockpit);
});

// ---- the feel: livelier than the A380, heavier than the default --------------------------------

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

test('it rolls in faster than the A380 and, at the same bank and speed, turns more', () => {
  assert.ok(entry && a380);
  const jumbo = /** @type {PlaneModule} */ (entry.module);
  const big = /** @type {PlaneModule} */ (a380.module);
  // Rolling in: 0.4 s of full bank input from level (neither reaches the 30° bank limit).
  const rollJumbo = hold(jumbo, cruising(jumbo), 0.4, { throttle: 0.6, bank: 1 }).bank;
  const rollBig = hold(big, cruising(big), 0.4, { throttle: 0.6, bank: 1 }).bank;
  assert.ok(rollJumbo > rollBig, `bank after 0.4 s: ${(rollJumbo / DEG).toFixed(2)}° vs the A380's ${(rollBig / DEG).toFixed(2)}°`);
  // Turning: one step held at the 30° bank limit (full bank input keeps both there) at 60 m/s,
  // with throttle 0.6 of a 100 m/s top speed (both models' vMax) holding the speed at 60, so only
  // the turn law differs.
  const banked = (/** @type {PlaneModule} */ m) => ({ ...cruising(m), bank: 30 * DEG });
  const input = { ...NEUTRAL_INPUT, throttle: 0.6, bank: 1 };
  const turnJumbo = jumbo.step(banked(jumbo), input, { world: WORLD, dt: DT }).state.heading;
  const turnBig = big.step(banked(big), input, { world: WORLD, dt: DT }).state.heading;
  assert.ok(turnJumbo > turnBig, `heading after one step: ${turnJumbo} vs the A380's ${turnBig} rad`);
});

test('it pitches faster than the A380', () => {
  assert.ok(entry && a380);
  const jumbo = /** @type {PlaneModule} */ (entry.module);
  const big = /** @type {PlaneModule} */ (a380.module);
  // 0.4 s of full nose-up input from level (neither reaches the 15° pitch limit).
  const pitchJumbo = hold(jumbo, cruising(jumbo), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  const pitchBig = hold(big, cruising(big), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  assert.ok(pitchJumbo > pitchBig, `pitch after 0.4 s: ${(pitchJumbo / DEG).toFixed(2)}° vs the A380's ${(pitchBig / DEG).toFixed(2)}°`);
});

test('it has the same top speed as the A380: 100 m/s', () => {
  assert.ok(entry && a380);
  assert.equal(/** @type {import('../types/contracts.js').PlaneFeel} */ (entry.spec.feel).vMax, 100);
  assert.equal(/** @type {import('../types/contracts.js').PlaneFeel} */ (a380.spec.feel).vMax, 100);
});

test('on the runway at full throttle it gathers speed faster than the A380 and more slowly than the default', () => {
  assert.ok(entry && a380);
  const runway = (/** @type {PlaneModule} */ m) => hold(m, /** @type {PlaneState} */ (m.spawn(HOME_RUNWAY_START)), 8, { throttle: 1 }).speed;
  const jumbo = runway(/** @type {PlaneModule} */ (entry.module));
  const big = runway(/** @type {PlaneModule} */ (a380.module));
  const little = runway(/** @type {PlaneModule} */ (AIRPLANE));
  assert.ok(jumbo > big, `after 8 s: ${jumbo.toFixed(2)} vs the A380's ${big.toFixed(2)} m/s`);
  assert.ok(jumbo < little - 0.5, `after 8 s: ${jumbo.toFixed(2)} vs the default's ${little.toFixed(2)} m/s`);
});

// ---- the mesh ---------------------------------------------------------------------------------

/** Neutral greys a mesh may use besides its livery (engines' fan faces, wheels): literals. */
const NEUTRALS = [0x9aa3ad, 0x4a525c];

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "b747", with no harbor', () => {
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.harbor, false);
  const stage = buildStage(WORLD, ID);
  assert.equal(stage.vehicle.name, ID);
  const names = stage.objects.map((o) => o.name);
  assert.ok(!names.includes('harbor') && !names.includes('ship-pads'), names.join(', '));
});

test('its size sits between the A350-1000 and the A380: about 18 m long and 18 m across, wheels at y = 0', () => {
  const size = box(vehicleModel(ID).build()).getSize(new THREE.Vector3());
  const twin = box(vehicleModel('a350-1000').build()).getSize(new THREE.Vector3());
  const big = box(vehicleModel('a380').build()).getSize(new THREE.Vector3());
  assert.ok(size.z >= 17 && size.z <= 19, `length ${size.z.toFixed(1)} m`);
  assert.ok(size.x >= 17 && size.x <= 19, `span ${size.x.toFixed(1)} m`);
  const fmt = (/** @type {import('three').Vector3} */ v) => `${v.x.toFixed(1)} x ${v.y.toFixed(1)} x ${v.z.toFixed(1)}`;
  assert.ok(size.z > twin.z && size.x > twin.x, `${fmt(size)} against the A350's ${fmt(twin)}`);
  assert.ok(size.z < big.z && size.x < big.x, `${fmt(size)} against the A380's ${fmt(big)}`);
  const min = box(vehicleModel(ID).build()).min.y;
  assert.ok(min > -0.01 && min < 0.01, `wheels at y = 0 (${min.toFixed(3)})`);
});

test('it reads as a hump-nose jumbo: a round fuselage, a hump over its front with its own windows, four engines, a tall tail', () => {
  const mesh = vehicleModel(ID).build();
  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return box(o);
  };
  const fuselage = part('fuselage');
  const width = fuselage.max.x - fuselage.min.x;
  const height = fuselage.max.y - fuselage.min.y;
  assert.ok(height <= 1.05 * width, `a round main fuselage, not a double-deck one: ${height.toFixed(2)} m tall against ${width.toFixed(2)} m wide`);

  const hump = part('hump');
  const length = fuselage.max.z - fuselage.min.z;
  const rise = hump.max.y - fuselage.max.y;
  assert.ok(Math.abs(rise - 0.7) < 0.01, `the hump rises 0.7 m over the fuselage (${rise.toFixed(3)} m)`);
  assert.ok(hump.max.z <= fuselage.min.z + 0.55 * length, `the hump ends ${(hump.max.z - fuselage.min.z).toFixed(1)} m behind the nose, in the front half of ${length.toFixed(1)} m`);
  assert.ok(hump.max.z - hump.min.z >= 0.3 * length, `the hump runs ${(hump.max.z - hump.min.z).toFixed(1)} m`);
  assert.ok(hump.max.x - hump.min.x < width, 'the hump is narrower than the fuselage');

  const upper = part('windows-upper');
  const lower = part('windows-lower');
  assert.ok(upper.min.y > lower.max.y, `the hump's windows (from ${upper.min.y.toFixed(2)} m) sit above the main deck's (to ${lower.max.y.toFixed(2)} m)`);
  assert.ok(upper.min.z >= hump.min.z && upper.max.z <= hump.max.z, 'the upper windows are on the hump');
  assert.ok(upper.max.z - upper.min.z < 0.6 * (lower.max.z - lower.min.z), 'the upper row is much shorter than the main row');
  for (const [name, row] of /** @type {const} */ ([['upper', upper], ['lower', lower]])) {
    assert.ok(row.min.x < 0 && row.max.x > 0, `${name} row on both sides`);
  }
  assert.ok(lower.max.z - lower.min.z >= 8, `the main row runs ${(lower.max.z - lower.min.z).toFixed(1)} m along the cabin`);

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
