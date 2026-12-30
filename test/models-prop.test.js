// Vehicle models, later phase: the small propeller plane (#150; docs/architecture/vehicle-models.md,
// components 2, 6 and 7; PRD "Later phases", D1). The M0 guard suites (models*.test.js,
// view-harbor.test.js, camera-pose.test.js, trademarks.test.js) already loop over every model of
// the registry; this file checks what is particular to the propeller plane: its
// labels and its made-up airline in both languages, that it feels slow and forgiving (owner, Q3 on
// #202: gentle speeds, wide turns, a short, easy takeoff and landing; measured here as a lower top
// speed, a slower turn at full bank, a gentler roll and pitch, a shorter takeoff roll and a shorter
// roll-out than the default plane), and that its mesh reads as a small high-wing plane with one propeller, painted only in its livery. Expected strings, sizes,
// times and the neutral greys are literals here; the feel is measured against the default plane's
// module, which the pinned fingerprint holds to its 9143a89 behaviour.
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

const ID = 'prop';
const entry = REGISTRY.find((e) => e.id === 'airplane')?.models?.find((m) => m.spec.id === ID);
const DEG = Math.PI / 180;
const V_ROTATE = 40; // m/s, the module-wide liftoff threshold (a literal: a model may not move it)

test('the propeller plane is an available airplane model, found by its id, and spawns as itself', () => {
  assert.ok(entry, 'listed among the airplane models');
  assert.equal(entry.spec.vehicle, 'airplane');
  assert.equal(entry.spec.card, 'assets/models/prop.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, AIRPLANE, 'not the default module');
  assert.equal(entry.module.guidance, AIRPLANE.guidance, 'the same co-pilot script');
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'airplane');
  assert.equal(spawnVehicle('airplane', HOME_RUNWAY_START, REGISTRY, ID)?.module, entry.module, 'asking for it spawns it');
});

test('its card label is "Propeller plane 螺旋槳飛機", and it flies for the made-up "Dandelion Air 蒲公英航空"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_prop');
  assert.equal(EN.model_prop, 'Propeller plane');
  assert.equal(ZH_TW.model_prop, '螺旋槳飛機');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Dandelion Air');
  assert.equal(ZH_TW[nameKey], '蒲公英航空');
});

// ---- the feel: slow and forgiving -------------------------------------------------------------

/**
 * The state after holding `input` for `seconds` from `start`.
 * @param {PlaneModule} module
 * @param {PlaneState} start
 * @param {number} seconds
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 */
function hold(module, start, seconds, input) {
  let s = start;
  for (let i = 0; i < Math.round(seconds / DT); i++) s = module.step(s, { ...NEUTRAL_INPUT, ...input }, { world: WORLD, dt: DT }).state;
  return s;
}

/** @param {PlaneModule} m */
const onRunway = (m) => m.spawn(HOME_RUNWAY_START);
/** A plane in the air, level, mid-world. @param {PlaneModule} m @param {number} speed */
const flying = (m, speed) => m.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed });

/**
 * Seconds and metres of runway at full throttle until the plane reaches rotate speed.
 * @param {PlaneModule} m
 */
function rollToRotate(m) {
  let s = onRunway(m);
  const z0 = s.pos.z;
  let i = 0;
  for (; s.speed < V_ROTATE && i < 60 / DT; i++) s = m.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: WORLD, dt: DT }).state;
  return { seconds: i * DT, metres: Math.abs(s.pos.z - z0) };
}

const PROP = () => /** @type {PlaneModule} */ (entry?.module);
const LITTLE = /** @type {PlaneModule} */ (AIRPLANE);

test('a short takeoff: at full throttle it reaches rotate speed within 10 s, sooner and on less runway than the default plane', () => {
  const prop = rollToRotate(PROP());
  const little = rollToRotate(LITTLE);
  assert.ok(prop.seconds <= 10, `${prop.seconds.toFixed(2)} s to ${V_ROTATE} m/s`);
  assert.ok(prop.seconds < little.seconds, `${prop.seconds.toFixed(2)} s against ${little.seconds.toFixed(2)} s`);
  assert.ok(prop.metres < little.metres, `${prop.metres.toFixed(0)} m against ${little.metres.toFixed(0)} m`);
});

test('gentle speeds: its top speed is lower than the default plane\'s, and still far above rotate speed', () => {
  const prop = hold(PROP(), flying(PROP(), 60), 60, { throttle: 1 }).speed;
  const little = hold(LITTLE, flying(LITTLE, 60), 60, { throttle: 1 }).speed;
  assert.ok(prop < little - 5, `${prop.toFixed(1)} m/s against ${little.toFixed(1)} m/s`);
  assert.ok(prop >= V_ROTATE + 20, `${prop.toFixed(1)} m/s`);
});

test('wide turns: already at full bank (30°) and 50 m/s, it turns more slowly than the default plane, at most 16°/s', () => {
  // Starting at full bank, the roll rate plays no part: only the turn rate at that bank is measured.
  // Over 1 s at throttle 0.6 the propeller plane slows a little and the default plane speeds up a
  // little, which can only make the propeller plane turn faster: the inequality holds against that.
  const rate = (/** @type {PlaneModule} */ m) => {
    const start = /** @type {PlaneState} */ ({ ...flying(m, 50), bank: 30 * DEG });
    return Math.abs(hold(m, start, 1, { throttle: 0.6, bank: 1 }).heading) / DEG;
  };
  assert.ok(rate(PROP()) < rate(LITTLE), `${rate(PROP()).toFixed(2)}°/s against ${rate(LITTLE).toFixed(2)}°/s`);
  assert.ok(rate(PROP()) <= 16, `${rate(PROP()).toFixed(2)}°/s`);
});

test('a gentle roll: from wings level, full bank input rolls it less far in 0.4 s than the default plane', () => {
  const rolled = (/** @type {PlaneModule} */ m) => Math.abs(hold(m, flying(m, 50), 0.4, { throttle: 0.6, bank: 1 }).bank);
  assert.ok(rolled(PROP()) < rolled(LITTLE), `${(rolled(PROP()) / DEG).toFixed(1)}° against ${(rolled(LITTLE) / DEG).toFixed(1)}° of bank after 0.4 s`);
});

test('a gentle pitch: from level flight, full nose-up input raises its nose less far in 0.4 s than the default plane', () => {
  const pitched = (/** @type {PlaneModule} */ m) => hold(m, flying(m, 50), 0.4, { throttle: 0.6, pitch: 1 }).pitch;
  assert.ok(pitched(PROP()) > 0, 'the nose rises');
  assert.ok(pitched(PROP()) < pitched(LITTLE), `${(pitched(PROP()) / DEG).toFixed(2)}° against ${(pitched(LITTLE) / DEG).toFixed(2)}° after 0.4 s`);
});

test('a short roll-out: rolling at 40 m/s on the runway with the throttle closed, it slows to 5 m/s sooner than the default plane', () => {
  const stop = (/** @type {PlaneModule} */ m) => {
    let s = /** @type {PlaneState} */ ({ ...onRunway(m), speed: V_ROTATE });
    let i = 0;
    for (; s.speed > 5 && i < 120 / DT; i++) s = m.step(s, NEUTRAL_INPUT, { world: WORLD, dt: DT }).state;
    return i * DT;
  };
  assert.ok(stop(PROP()) < stop(LITTLE), `${stop(PROP()).toFixed(1)} s against ${stop(LITTLE).toFixed(1)} s`);
});

// ---- the mesh ---------------------------------------------------------------------------------

/** Neutral greys a mesh may use besides its livery (propeller blades, gear): literals. */
const NEUTRALS = [0x9aa3ad, 0x4a525c];

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "prop", from its cockpit eye just above the nose, with no harbor', () => {
  assert.ok(entry);
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.eye, entry.spec.camera.cockpit);
  // A literal, not read back from the spec: moving the eye (say into the tail) turns this red.
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: 0, y: 2.2, z: -2.2 });
  assert.equal(model.harbor, false);
  const stage = buildStage(WORLD, ID);
  assert.equal(stage.vehicle.name, ID);
  const names = stage.objects.map((o) => o.name);
  assert.ok(!names.includes('harbor') && !names.includes('ship-pads'), names.join(', '));
});

test('it reads as a small high-wing propeller plane: about 9 m long and 11 m across, one propeller at the nose, the wing on top, no jet engines', () => {
  const mesh = vehicleModel(ID).build();
  const size = box(mesh).getSize(new THREE.Vector3());
  assert.ok(size.z >= 7.5 && size.z <= 10, `length ${size.z.toFixed(1)} m`);
  assert.ok(size.x >= 10 && size.x <= 12, `span ${size.x.toFixed(1)} m`);
  assert.ok(size.y <= 3.5, `height ${size.y.toFixed(1)} m: smaller than the A350-1000's 7 m`);
  assert.ok(box(mesh).min.y > -0.01 && box(mesh).min.y < 0.01, `wheels at y = 0 (${box(mesh).min.y.toFixed(3)})`);

  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return box(o);
  };
  const fuselage = part('fuselage');
  const prop = part('propeller');
  assert.ok(prop.max.z <= fuselage.min.z + 0.5, 'the propeller is at the very front');
  assert.ok(prop.max.y - prop.min.y >= 1.5, `a propeller you can see: ${(prop.max.y - prop.min.y).toFixed(2)} m tip to tip`);
  assert.ok(prop.min.y > 0, 'the propeller clears the ground');
  let engines = 0;
  let propellers = 0;
  mesh.traverse((o) => {
    if (o.name.startsWith('engine')) engines++;
    if (o.name === 'propeller') propellers++;
  });
  assert.equal(engines, 0, 'no jet engines');
  assert.equal(propellers, 1, 'one propeller');

  const midline = (fuselage.min.y + fuselage.max.y) / 2;
  for (const side of ['wing-left', 'wing-right']) {
    const w = part(side);
    assert.ok(w.min.y >= midline, `${side}: a high wing, its underside ${w.min.y.toFixed(2)} m above the fuselage's middle (${midline.toFixed(2)} m)`);
  }
  assert.ok(part('wing-left').max.x < 0 && part('wing-right').min.x > 0, 'one wing each side');
  const fin = part('fin');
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
