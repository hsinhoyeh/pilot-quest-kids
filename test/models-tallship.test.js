// Vehicle models P1: the tall sailing ship (#152; docs/architecture/vehicle-models.md, components 2,
// 6 and 7; owner decisions on #216). The M0 guard suites (models*.test.js, ship-fuzz,
// ship-reset-budget, view-harbor.test.js, camera-pose.test.js, trademarks.test.js) already loop
// over every ship model of the registry; this file checks what is particular to the tall ship:
// its registry entry and availability, its labels and its fictional operator in both languages,
// a hull shorter and narrower than the cruise ship's, that its sails are only drawn (no wind, no
// drift: it is steered like the other ships), that it feels slow and forgiving next to the cruise
// ship (each comparison measured against the cruise ship, so setting that one key back to the
// cruise ship's value fails it), and that its mesh reads as a tall ship with three masts and
// square sails, painted only in its livery and the shared neutrals, with no text and no texture.
// Expected strings, sizes, the helm eye, the neutrals and the feel numbers are literals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { REGISTRY, findModel, spawnVehicle } from '../js/vehicles/registry.js';
import { SHIP } from '../js/vehicles/ship/index.js';
import { waveAt } from '../js/vehicles/ship/dynamics.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

register('./support/three-hook.js', import.meta.url);
const THREE = await import('three');
const { vehicleModel } = await import('../js/view/vehicle-models.js');
const { buildStage } = await import('../js/view/stage.js');

/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */

const ID = 'tallship';
const DEG = Math.PI / 180;
const ships = REGISTRY.find((e) => e.id === 'ship')?.models ?? [];
const entry = ships.find((m) => m.spec.id === ID);
const cruise = /** @type {ShipModule} */ (SHIP);

/** The cruise ship's hull half sizes, top speed and full-speed turn rate, written out (js/vehicles/ship/dynamics.js TUNING on 9143a89). */
const CRUISE = Object.freeze({ halfLength: 40, halfBeam: 10, vMax: 16, maxTurnDeg: 6 });
/** The tall ship's top speed in m/s: a literal, the cruise ship's (a lower one starves the ship fuzz's floors, see #222). */
const TOP = 16;
/** The neutrals a ship mesh may use besides its livery (view-harbor.test.js's list): black, two greys. */
const NEUTRALS = [0x222222, 0x8d99ae, 0xbfc5cc];
/**
 * Real tall ships and sail-training or cruise-under-sail names the made-up operator must not use
 * (owner, #216), written out. Matched case-insensitively anywhere in a name.
 */
const REAL_TALL_SHIPS = ['Cutty Sark', 'Gorch Fock', 'Amerigo Vespucci', 'Mayflower', 'Bounty', 'Victory', 'Cisne Branco',
  'Statsraad Lehmkuhl', 'Sedov', 'Kruzenshtern', 'Krusenstern', 'Eagle', 'Danmark', 'Christian Radich', 'Sørlandet', 'Mircea',
  'Dar Młodzieży', 'Esmeralda', 'Juan Sebastián de Elcano', 'Elcano', 'Libertad', 'Simón Bolívar', 'Cuauhtémoc', 'Nippon Maru',
  'Kaiwo Maru', 'Star Flyer', 'Star Clippers', 'Royal Clipper', 'Sea Cloud', 'Windstar', 'Tall Ship Adventures', 'Black Pearl',
  '卡蒂薩克', '五月花', '邦蒂', '勝利號'];

/** @returns {ShipModule} */
const tallModule = () => {
  assert.ok(entry, 'the tall ship is listed among the ship models');
  return /** @type {ShipModule} */ (entry.module);
};

test('the tall ship is a ship model with its own module and card, and the same co-pilot', () => {
  assert.ok(entry, 'listed among the ship models');
  assert.equal(entry.spec.vehicle, 'ship');
  assert.equal(entry.spec.card, 'assets/models/tallship.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, SHIP, 'not the default module');
  assert.equal(entry.module.guidance, SHIP.guidance, 'the same co-pilot script');
});

test('the tall ship is available: found by its id, and it spawns as itself', () => {
  assert.ok(entry);
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'ship');
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN, REGISTRY, ID)?.module, entry.module);
});

test('its card label is "Tall ship 大帆船", and it sails for the fictional "Pancake Otter Sailing 鬆餅水獺帆船"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_tallship');
  assert.equal(EN.model_tallship, 'Tall ship');
  assert.equal(ZH_TW.model_tallship, '大帆船');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Pancake Otter Sailing');
  assert.equal(ZH_TW[nameKey], '鬆餅水獺帆船');
});

test('no real tall ship, sail-training or sail-cruise name in its label, its operator or its mesh names', () => {
  assert.ok(entry?.spec.livery);
  const nameKey = entry.spec.livery.nameKey;
  /** @type {string[]} */
  const names = [EN.model_tallship, ZH_TW.model_tallship, EN[nameKey], ZH_TW[nameKey]];
  vehicleModel(ID).build().traverse((o) => names.push(o.name));
  for (const n of names) {
    for (const real of REAL_TALL_SHIPS) assert.ok(!n.toLowerCase().includes(real.toLowerCase()), `"${n}" carries "${real}"`);
  }
  // The rule itself catches a real name, in any case.
  assert.ok(REAL_TALL_SHIPS.some((real) => 'the cutty sark sails'.includes(real.toLowerCase())));
});

test('its hull is 72 m × 16 m (half sizes 36 × 8): shorter and narrower than the cruise ship\'s 80 m × 20 m', () => {
  assert.ok(entry);
  assert.deepEqual({ ...entry.spec.hull }, { halfLength: 36, halfBeam: 8 });
  const hull = /** @type {import('../types/contracts.js').Hull} */ (entry.spec.hull);
  assert.ok(hull.halfLength < CRUISE.halfLength, `half length ${hull.halfLength} against the cruise ship's ${CRUISE.halfLength}`);
  assert.ok(hull.halfBeam < CRUISE.halfBeam, `half beam ${hull.halfBeam} against the cruise ship's ${CRUISE.halfBeam}`);
});

test('its camera bounds come from its hull (±8 m across, ±36 m along), reach its main mast top (31 m), and its helm eye is pinned by a literal', () => {
  assert.ok(entry);
  const o = entry.module.cameraOffsets;
  assert.ok(o);
  assert.deepEqual([o.bounds.min.x, o.bounds.max.x, o.bounds.min.z, o.bounds.max.z], [-8, 8, -36, 36]);
  assert.deepEqual([o.bounds.min.y, o.bounds.max.y], [-3, 31]);
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: -2.5, y: 9, z: 27 });
  assert.equal(vehicleModel(ID).eye, entry.spec.camera.cockpit, 'the view draws from the same eye');
});

test('its outside views are the cruise ship\'s, not scaled down to its shorter hull (its masts stand higher)', () => {
  assert.ok(entry);
  const o = entry.spec.camera;
  // The cruise ship's views (js/vehicles/ship/camera.js on 9143a89), written out.
  assert.deepEqual({ ...o.chase }, { distance: 110, azimuthDeg: 180, elevationDeg: 12, lookUp: 26 });
  assert.deepEqual({ ...o.side }, { distance: 120, azimuthDeg: -90, elevationDeg: 10, lookUp: 8 });
  assert.deepEqual({ ...o.topDown }, { distance: 260, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 });
  const c = /** @type {NonNullable<typeof SHIP.cameraOffsets>} */ (SHIP.cameraOffsets);
  assert.deepEqual([o.chase, o.side, o.topDown].map((v) => ({ ...v })), [c.chase, c.side, c.topDown].map((v) => ({ ...v })), 'the same as the cruise ship\'s');
  assert.ok(o.bounds.max.y > c.bounds.max.y, `its mast top ${o.bounds.max.y} m stands above the cruise ship's ${c.bounds.max.y} m`);
});

// ---- the feel: slow and forgiving next to the cruise ship; the sails are only drawn --------------

/** All sea, so no shore and no dock gets in the way of a measurement. */
const SEA = { ...WORLD, isWater: () => true };

/**
 * The ship after `seconds` at `throttle` and `rudder`, from a stop at the world centre heading north.
 * @param {ShipModule} mod @param {number} throttle @param {number} rudder @param {number} seconds
 * @param {ShipState} [from]
 */
function sail(mod, throttle, rudder, seconds, from) {
  let s = from ?? /** @type {ShipState} */ (mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false }));
  for (let i = 0; i < Math.round(seconds / DT); i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle, bank: rudder }, { world: SEA, dt: DT }).state;
  return s;
}

/**
 * Turn rate in °/s over one second of `rudder` (±1), after `settle` seconds at `throttle` with the rudder already there.
 * @param {ShipModule} mod @param {number} throttle @param {number} settle @param {number} [rudder]
 */
function turnRate(mod, throttle, settle, rudder = 1) {
  const s0 = { ...sail(mod, throttle, 0, settle), rudder };
  const s1 = sail(mod, throttle, rudder, 1, s0);
  return Math.atan2(Math.sin(s1.heading - s0.heading), Math.cos(s1.heading - s0.heading)) / DEG * Math.sign(rudder);
}

test('the sails are only drawn: no wind and no drift; with the rudder centred it holds its heading and its line, and it turns the same both ways', () => {
  const mod = tallModule();
  for (const heading of [0, Math.PI / 2, -Math.PI / 3]) {
    const s0 = /** @type {ShipState} */ (mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading, airborne: false }));
    const s = sail(mod, 1, 0, 120, s0);
    assert.equal(s.heading, heading, `heading ${heading.toFixed(2)}: no wind turns it`);
    // Off the line it was steered along: the cross-track distance (no drift sideways).
    const cross = s.pos.x * Math.cos(heading) - s.pos.z * Math.sin(heading);
    assert.ok(Math.abs(cross) < 1e-6, `heading ${heading.toFixed(2)}: ${cross} m off its line`);
  }
  for (const throttle of [0, 0.5, 1]) {
    const port = turnRate(mod, throttle, 120, -1);
    const starboard = turnRate(mod, throttle, 120, 1);
    assert.ok(Math.abs(port - starboard) < 1e-9, `throttle ${throttle}: ${port} °/s to port, ${starboard} °/s to starboard (no tacking side)`);
  }
});

test('its top speed is 16 m/s, the cruise ship\'s', () => {
  const top = sail(tallModule(), 1, 0, 300).speed;
  const cruiseTop = sail(cruise, 1, 0, 300).speed;
  assert.ok(Math.abs(top - TOP) < 0.01, `settles at ${top.toFixed(3)} m/s`);
  assert.ok(Math.abs(cruiseTop - CRUISE.vMax) < 0.01, `the cruise ship settles at ${cruiseTop.toFixed(3)} m/s`);
});

test('it steers like the cruise ship at full speed: 6 °/s at full rudder, the cruise ship\'s', () => {
  const mine = turnRate(tallModule(), 1, 180);
  const theirs = turnRate(cruise, 1, 180);
  assert.ok(Math.abs(mine - 6) < 0.01, `${mine.toFixed(3)} °/s`);
  assert.ok(Math.abs(theirs - CRUISE.maxTurnDeg) < 0.01, `the cruise ship: ${theirs.toFixed(3)} °/s`);
});

test('slow: from a stop it takes longer than the cruise ship to reach half its own top speed (it gathers way slowly)', () => {
  /** @param {ShipModule} mod @param {number} top */
  const half = (mod, top) => {
    let s = /** @type {ShipState} */ (mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false }));
    let i = 0;
    for (; s.speed < top / 2 && i < 120 / DT; i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: SEA, dt: DT }).state;
    return i * DT;
  };
  const mine = half(tallModule(), TOP);
  const theirs = half(cruise, CRUISE.vMax);
  // speedTau·ln 2: 10 s and 8 s time constants give 6.93 s and 5.55 s.
  assert.ok(Math.abs(mine - 10 * Math.LN2) < 0.05 && Math.abs(theirs - 8 * Math.LN2) < 0.05, `${mine.toFixed(3)} s and ${theirs.toFixed(3)} s`);
  assert.ok(mine > theirs + 0.5, `${mine.toFixed(2)} s against the cruise ship's ${theirs.toFixed(2)} s`);
});

test('slow: from full speed with the throttle closed it loses way more slowly than the cruise ship (a long glide in)', () => {
  /** @param {ShipModule} mod */
  const after = (mod) => sail(mod, 0, 0, 10, sail(mod, 1, 0, 300)).speed;
  const mine = after(tallModule());
  const theirs = after(cruise);
  assert.ok(mine > theirs + 0.5, `${mine.toFixed(2)} m/s left after 10 s against the cruise ship's ${theirs.toFixed(2)}`);
});

test('forgiving: its rudder moves more gently than the cruise ship\'s (centre to full in 0.83 s against 0.67 s)', () => {
  /** @param {ShipModule} mod */
  const after = (mod) => sail(mod, 0.5, 1, 0.5, sail(mod, 0.5, 0, 20)).rudder;
  const mine = after(tallModule());
  const theirs = after(cruise);
  // rudderRate × 0.5 s: 1.2 and 1.5 per second give 0.6 and 0.75.
  assert.ok(Math.abs(mine - 0.6) < 1e-9 && Math.abs(theirs - 0.75) < 1e-9, `0.6 against 0.75: ${mine} and ${theirs}`);
  assert.ok(mine < theirs - 0.1, `${mine.toFixed(3)} against ${theirs.toFixed(3)} after half a second`);
});

test('stopped, it turns faster than the cruise ship (1.8 against 1.5 °/s)', () => {
  const mine = turnRate(tallModule(), 0, 0);
  const theirs = turnRate(cruise, 0, 0);
  assert.ok(Math.abs(mine - 1.8) < 0.001 && Math.abs(theirs - 1.5) < 0.001, `1.8 against 1.5 °/s: ${mine.toFixed(4)} and ${theirs.toFixed(4)}`);
  assert.ok(mine > theirs + 0.1, `${mine.toFixed(3)} against ${theirs.toFixed(3)} °/s`);
});

test('at full speed and full rudder it leans into the turn more than the cruise ship (3° against 2°)', () => {
  /** @param {ShipModule} mod */
  const heel = (mod) => {
    const turned = sail(mod, 1, 1, 2, { ...sail(mod, 1, 0, 180), rudder: 1 });
    return Math.abs(turned.bank - waveAt(turned.tick * DT, turned.pos.x, turned.pos.z).roll) / DEG;
  };
  const mine = heel(tallModule());
  const theirs = heel(cruise);
  assert.ok(Math.abs(mine - 3) < 0.01 && Math.abs(theirs - 2) < 0.01, `3° against 2°: ${mine.toFixed(3)} and ${theirs.toFixed(3)}`);
  assert.ok(mine > theirs + 0.5, `${mine.toFixed(2)}° against the cruise ship's ${theirs.toFixed(2)}°`);
});

test('the world edge turns it back: from 3 km inside, full ahead straight out, it turns within 800 m of the edge and stays off the 100 m clamp', () => {
  const mod = tallModule();
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -3 * Math.PI / 4]) {
    let s = /** @type {ShipState} */ (mod.spawn({ pos: { x: 9000 * Math.sin(heading), y: WATER_LEVEL, z: 9000 * Math.cos(heading) }, heading, airborne: false }));
    let far = 0;
    for (let i = 0; i < 600 / DT; i++) {
      s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: SEA, dt: DT }).state;
      far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    }
    // WORLD.halfSize is 12,000 m: the clamp is 100 m inside it, the assist starts 800 m inside.
    assert.ok(far < 12000 - 100 - 1, `heading ${heading.toFixed(2)}: reached ${far.toFixed(1)} m`);
    assert.ok(far > 12000 - 800, `heading ${heading.toFixed(2)}: the assist waits until 800 m from the edge (${far.toFixed(1)} m)`);
  }
  assert.equal(WORLD.halfSize, 12000);
});

// ---- the mesh ------------------------------------------------------------------------------------

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "tallship", with the harbor and the ship pads', () => {
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.harbor, true);
  assert.equal(buildStage(WORLD, ID).vehicle.name, ID);
});

test('it reads as a tall ship: three masts taller than the hull is wide, square sails on yards across them, a bowsprit and a jib, the helm aft under the sails', () => {
  const mesh = vehicleModel(ID).build();
  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return /** @type {import('three').Object3D} */ (o);
  };
  const deck = box(part('hull')).max.y;
  /** @param {import('three').Object3D} group */
  const meshesOf = (group) => {
    /** @type {import('three').Mesh[]} */
    const out = [];
    group.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
    return out;
  };
  const masts = meshesOf(part('masts'));
  assert.equal(masts.length, 3, 'three masts: fore, main and mizzen');
  const tops = masts.map((m) => box(m).max.y).sort((a, b) => b - a);
  assert.ok(Math.abs(/** @type {number} */ (tops[0]) - 31) < 0.01, `the main mast top is at 31 m (${tops[0]?.toFixed(2)})`);
  assert.ok(/** @type {number} */ (tops[2]) - deck > 16, `even the shortest mast stands ${(/** @type {number} */ (tops[2]) - deck).toFixed(1)} m over the deck`);

  const sails = meshesOf(part('sails'));
  assert.ok(sails.length >= 9, `at least three square sails a mast, plus the jib: ${sails.length}`);
  for (const s of sails) assert.ok(box(s).min.y > deck + 1, `${s.name}: above the deck`);
  const yards = meshesOf(part('yards'));
  assert.ok(yards.length >= 9, `a yard over each square sail: ${yards.length}`);
  const yardLength = (/** @type {import('three').Mesh} */ y) => /** @type {import('three').BoxGeometry} */ (y.geometry).parameters.width;
  assert.ok(Math.max(...yards.map(yardLength)) >= 14, 'the longest yard is at least 14 m long');
  assert.ok(Math.max(...yards.map((y) => box(y).max.x - box(y).min.x)) >= 14, 'the widest yard, as drawn, spans at least 14 m across the ship');
  // Braced round, as in a picture of a tall ship: seen from the side, each square sail shows its face.
  for (const s of sails.filter((x) => x.name !== 'jib')) {
    const b = box(s);
    assert.ok(b.max.z - b.min.z > 2, `${s.name}: ${(b.max.z - b.min.z).toFixed(1)} m deep, so it shows from the side`);
  }

  // Seen from astern at mid-mast height, the sails fill the view: a ray along -z meets a sail first.
  const hit = new THREE.Raycaster(new THREE.Vector3(3, 18, 80), new THREE.Vector3(0, 0, -1)).intersectObject(mesh, true)[0];
  assert.ok(hit && sails.includes(/** @type {import('three').Mesh} */ (hit.object)), `astern at 18 m the ray meets ${hit?.object.name}`);

  const bowsprit = box(part('bowsprit'));
  assert.ok(bowsprit.min.z < -33 && bowsprit.max.y > deck + 2, 'the bowsprit reaches out over the bow and up');
  const jib = box(part('jib'));
  assert.ok(jib.min.z < -33 && jib.max.y > 20, 'the jib runs from the bowsprit up the foremast');

  const quarterdeck = box(part('quarterdeck'));
  assert.ok(quarterdeck.min.z > 15, `the quarterdeck is aft (from z = ${quarterdeck.min.z.toFixed(1)} m)`);
  const eye = /** @type {NonNullable<typeof entry>} */ (entry).spec.camera.cockpit;
  const lowestSail = Math.min(...sails.filter((s) => s.name !== 'jib').map((s) => box(s).min.y));
  assert.ok(eye.z >= quarterdeck.min.z && eye.z <= quarterdeck.max.z && eye.y > quarterdeck.max.y, 'the helm eye stands on the quarterdeck');
  assert.ok(Math.abs(eye.x) >= 2, 'beside the centreline, so the mizzen mast does not stand in the middle of the picture');
  assert.ok(eye.y < lowestSail, `and looks forward under the sails (eye ${eye.y} m, lowest sail ${lowestSail.toFixed(1)} m)`);
});

test('it is painted only in its livery and the neutrals: cream sails, every livery colour used, flat Lambert, no texture, no text', () => {
  assert.ok(entry?.spec.livery);
  const c = entry.spec.livery.colors;
  assert.deepEqual({ ...c }, { body: 0xfff4d6, trim: 0x8b5a2b, accent: 0xffc94d, window: 0x3d2b1f });
  const allowed = new Set([c.body, c.trim, c.accent, c.window, ...NEUTRALS]);
  /** @type {Set<number>} */
  const used = new Set();
  const mesh = vehicleModel(ID).build();
  mesh.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const mat = /** @type {import('three').MeshLambertMaterial} */ (m);
      assert.ok(mat instanceof THREE.MeshLambertMaterial, `${o.name}: a Lambert material`);
      assert.equal(mat.flatShading, true, `${o.name}: flat shaded`);
      assert.equal(mat.map, null, `${o.name}: no texture`);
      const hex = mat.color.getHex();
      assert.ok(allowed.has(hex), `${o.name}: colour #${hex.toString(16)} is outside the livery and the neutrals`);
      used.add(hex);
    }
  });
  for (const [k, v] of Object.entries(c)) assert.ok(used.has(v), `livery ${k} #${v.toString(16)} is used`);
  mesh.getObjectByName('sails')?.traverse((o) => {
    if (o instanceof THREE.Mesh) assert.equal(/** @type {import('three').MeshLambertMaterial} */ (o.material).color.getHex(), c.body, `${o.name}: a plain cream sail`);
  });
});
