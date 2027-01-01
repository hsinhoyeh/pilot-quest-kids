// Vehicle models M1: the A350-1000 (docs/architecture/vehicle-models.md, components 2, 6 and 7;
// PRD Story 3). The M0 guard suites (models*.test.js, view-harbor.test.js, camera-pose.test.js)
// already loop over every model of the registry; this file checks what is particular to the
// A350-1000: it is offered and spawns, its labels and its fictional airline in both languages,
// that it feels different from the default, and that its mesh reads as a twin-engine long-haul jet
// painted only in its livery. Expected strings, sizes and the neutral greys are literals here.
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

const DEG = Math.PI / 180;
const ID = 'a350-1000';
const entry = REGISTRY.find((e) => e.id === 'airplane')?.models?.find((m) => m.spec.id === ID);

test('the A350-1000 is an available airplane model, found by its id, and spawns as itself', () => {
  assert.ok(entry, 'listed among the airplane models');
  assert.equal(entry.spec.available, true);
  assert.equal(entry.spec.vehicle, 'airplane');
  assert.equal(entry.spec.card, 'assets/models/a350-1000.svg');
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'airplane');
  const spawned = spawnVehicle('airplane', HOME_RUNWAY_START, REGISTRY, ID);
  assert.equal(spawned?.module.modelId, ID);
  assert.notEqual(spawned?.module, AIRPLANE, 'not the default module');
  assert.equal(spawned?.module.guidance, AIRPLANE.guidance, 'the same co-pilot script');
});

test('its card label is the plain model name, and it flies for the fictional "Cloud Bunny Air 雲朵兔航空"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_a350');
  assert.equal(EN.model_a350, 'A350-1000');
  assert.equal(ZH_TW.model_a350, 'A350-1000');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Cloud Bunny Air');
  assert.equal(ZH_TW[nameKey], '雲朵兔航空');
});

/**
 * The plane after holding `input` for `seconds` from the runway start.
 * @param {import('../types/contracts.js').VehicleModule} module
 * @param {number} seconds
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 */
function hold(module, seconds, input) {
  let s = /** @type {PlaneState} */ (module.spawn(HOME_RUNWAY_START));
  for (let i = 0; i < seconds / DT; i++) s = /** @type {PlaneState} */ (module.step(s, { ...NEUTRAL_INPUT, ...input }, { world: WORLD, dt: DT }).state);
  return s;
}

test('it gathers speed more slowly than the default: after 8 s of full throttle from rest it is still the slower one', () => {
  assert.ok(entry);
  // 8 s is early enough that the A350-1000's higher top speed (100 against 90 m/s) has not yet made
  // up for its slower build-up: with the default's speedTau it would be ahead here.
  const a350 = hold(entry.module, 8, { throttle: 1 });
  const little = hold(AIRPLANE, 8, { throttle: 1 });
  assert.ok(a350.speed > 0 && a350.speed < little.speed, `after 8 s: ${a350.speed.toFixed(2)} vs the default's ${little.speed.toFixed(2)} m/s`);
});

/**
 * Level flight at 800 m and 60 m/s, heading north.
 * @param {import('../types/contracts.js').VehicleModule} module
 */
const cruising = (module) => /** @type {PlaneState} */ (module.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }));

/**
 * The plane after holding `input` for `seconds` from `start`.
 * @param {import('../types/contracts.js').VehicleModule} module @param {PlaneState} start @param {number} seconds
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 */
function holdFrom(module, start, seconds, input) {
  let s = start;
  for (let i = 0; i < Math.round(seconds / DT); i++) s = /** @type {PlaneState} */ (module.step(s, { ...NEUTRAL_INPUT, ...input }, { world: WORLD, dt: DT }).state);
  return s;
}

test('it slows down more slowly than the default: 5 s after closing the throttle in level flight it is still the faster one', () => {
  assert.ok(entry);
  // Both start at 60 m/s; with the throttle closed the top speed drops out, so only speedTau differs.
  // 5 s leaves both well above the no-stall floor (32 m/s).
  const a350 = holdFrom(entry.module, cruising(entry.module), 5, { throttle: 0 }).speed;
  const little = holdFrom(AIRPLANE, cruising(AIRPLANE), 5, { throttle: 0 }).speed;
  assert.ok(a350 < 60 && little > 32 && a350 > little, `after 5 s: ${a350.toFixed(2)} vs the default's ${little.toFixed(2)} m/s`);
});

test('it pitches more gently than the default: from level flight, full nose-up input raises its nose less far in 0.4 s', () => {
  assert.ok(entry);
  // 0.4 s from level at 60 m/s (neither reaches the 15° pitch limit).
  const a350 = holdFrom(entry.module, cruising(entry.module), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  const little = holdFrom(AIRPLANE, cruising(AIRPLANE), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  assert.ok(a350 > 0 && a350 < little, `pitch after 0.4 s: ${(a350 / DEG).toFixed(2)}° vs the default's ${(little / DEG).toFixed(2)}°`);
});

test('it rolls in more gently than the default: from wings level, full bank input banks it less far in 0.4 s', () => {
  assert.ok(entry);
  const a350 = holdFrom(entry.module, cruising(entry.module), 0.4, { throttle: 0.6, bank: 1 }).bank;
  const little = holdFrom(AIRPLANE, cruising(AIRPLANE), 0.4, { throttle: 0.6, bank: 1 }).bank;
  assert.ok(a350 > 0 && a350 < little, `bank after 0.4 s: ${(a350 / DEG).toFixed(2)}° vs the default's ${(little / DEG).toFixed(2)}°`);
});

test('it turns in wider circles than the default: at the same 30° bank and 60 m/s, one step turns it less', () => {
  assert.ok(entry);
  // The throttle holds each plane at 60 m/s: 0.6 of the A350-1000's 100 m/s top speed, 2/3 of the
  // default's 90 m/s, so only the turn law differs.
  const turn = (/** @type {import('../types/contracts.js').VehicleModule} */ m, /** @type {number} */ throttle) =>
    /** @type {PlaneState} */ (m.step({ ...cruising(m), bank: 30 * DEG }, { ...NEUTRAL_INPUT, throttle, bank: 1 }, { world: WORLD, dt: DT }).state);
  const a350 = turn(entry.module, 0.6);
  const little = turn(AIRPLANE, 2 / 3);
  // Precondition: a changed top speed must fail here, not let the comparison stop pinning the turn law.
  assert.equal(a350.speed, 60, 'the A350-1000 steps at 60 m/s');
  assert.equal(little.speed, 60, 'the default steps at 60 m/s');
  assert.ok(a350.heading > 0 && a350.heading < little.heading, `heading after one step: ${a350.heading} vs the default's ${little.heading} rad`);
});

// ---- the mesh ---------------------------------------------------------------------------------

/** Neutral greys a mesh may use besides its livery (engines' cores, wheels): literals. */
const NEUTRALS = [0x9aa3ad, 0x4a525c];

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "a350-1000", with its spec\'s cockpit eye, and no harbor', () => {
  assert.ok(entry);
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.eye, entry.spec.camera.cockpit);
  assert.equal(model.harbor, false);
  const stage = buildStage(WORLD, ID);
  assert.equal(stage.vehicle.name, ID);
  const names = stage.objects.map((o) => o.name);
  assert.ok(!names.includes('harbor') && !names.includes('ship-pads'), names.join(', '));
});

test('it reads as a twin-engine long-haul jet: about 16 m long and wide, two engines under swept wings, a tall tail', () => {
  const mesh = vehicleModel(ID).build();
  const size = box(mesh).getSize(new THREE.Vector3());
  assert.ok(size.z >= 14 && size.z <= 18, `length ${size.z.toFixed(1)} m`);
  assert.ok(size.x >= 14 && size.x <= 18, `span ${size.x.toFixed(1)} m`);
  assert.ok(box(mesh).min.y > -0.01 && box(mesh).min.y < 0.01, `wheels at y = 0 (${box(mesh).min.y.toFixed(3)})`);

  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return box(o);
  };
  const engines = ['engine-left', 'engine-right'].map(part);
  const [left, right] = /** @type {[import('three').Box3, import('three').Box3]} */ (engines);
  assert.ok(left.max.x < 0 && right.min.x > 0, 'one engine each side');
  const fuselage = part('fuselage');
  const fuselageWidth = fuselage.max.x - fuselage.min.x;
  for (const e of engines) {
    const d = e.max.y - e.min.y;
    assert.ok(d >= 0.5 * fuselageWidth, `big engines: ${d.toFixed(2)} m across against a ${fuselageWidth.toFixed(2)} m fuselage`);
  }
  let count = 0;
  mesh.traverse((o) => { if (o.name.startsWith('engine')) count++; });
  assert.equal(count, 2, 'exactly two engines');

  // Swept: the wing's tip sits behind its root (the nose is along -z, so behind is +z).
  for (const side of ['wing-left', 'wing-right']) {
    const w = mesh.getObjectByName(side);
    assert.ok(w, side);
    const pts = /** @type {import('three').Vector3[]} */ ([]);
    w.updateWorldMatrix(true, true);
    w.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const pos = o.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    });
    const outer = Math.max(...pts.map((p) => Math.abs(p.x)));
    const tip = pts.filter((p) => Math.abs(p.x) > outer - 0.5);
    const root = pts.filter((p) => Math.abs(p.x) < 1.5);
    const meanZ = (/** @type {import('three').Vector3[]} */ a) => a.reduce((n, p) => n + p.z, 0) / a.length;
    assert.ok(tip.length > 0 && root.length > 0, `${side}: tip and root vertices`);
    assert.ok(meanZ(tip) - meanZ(root) >= 2, `${side}: tip ${meanZ(tip).toFixed(2)} behind root ${meanZ(root).toFixed(2)}`);
  }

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
