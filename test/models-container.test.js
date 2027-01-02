// Vehicle models P1: the container ship (#151; docs/architecture/vehicle-models.md, components 2,
// 6 and 7; owner decisions on #216). The M0 guard suites (models*.test.js, ship-fuzz,
// ship-reset-budget, view-harbor.test.js, camera-pose.test.js, trademarks.test.js) already loop
// over every ship model of the registry; this file checks what is particular to the container
// ship: its registry entry and availability, its labels and its fictional operator in both
// languages, a hull shorter and narrower than the cruise ship's, that it feels slow and steady
// next to the cruise ship (each comparison measured against the cruise ship, so setting
// that one key back to the cruise ship's value fails it), and that its mesh reads as a container
// ship with stacked colourful boxes, painted only in its livery and a fixed container palette.
// Expected strings, sizes, the bridge eye, the neutrals and the container colours are literals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { REGISTRY, findModel, spawnVehicle } from '../js/vehicles/registry.js';
import { SHIP, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { waveAt } from '../js/vehicles/ship/dynamics.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { createCopilot } from '../js/core/copilot.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createMission, missionArrow } from '../js/core/mission.js';
import { scriptedChild } from './support/ship-child.js';

register('./support/three-hook.js', import.meta.url);
const THREE = await import('three');
const { vehicleModel } = await import('../js/view/vehicle-models.js');
const { buildStage } = await import('../js/view/stage.js');

/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */

const ID = 'container';
const DEG = Math.PI / 180;
const ships = REGISTRY.find((e) => e.id === 'ship')?.models ?? [];
const entry = ships.find((m) => m.spec.id === ID);
const cruise = /** @type {ShipModule} */ (SHIP);

/** The cruise ship's hull half sizes and top speed, written out (js/vehicles/ship/dynamics.js TUNING on 9143a89). */
const CRUISE = Object.freeze({ halfLength: 40, halfBeam: 10, vMax: 16 });
/** The container ship's top speed in m/s: a literal, the cruise ship's (see the spec's note on the fuzz floors). */
const TOP = 16;
/** The neutrals a ship mesh may use besides its livery (view-harbor.test.js's list): black, two greys. */
const NEUTRALS = [0x222222, 0x8d99ae, 0xbfc5cc];
/** The container boxes' palette (js/view/models/container-mesh.js), written out: plain crayon colours, no operator's. */
const BOX_COLORS = [0xe63946, 0xf8961e, 0x52b788, 0x4895ef, 0xff8fab];

/** @returns {ShipModule} */
const containerModule = () => {
  assert.ok(entry, 'the container ship is listed among the ship models');
  return /** @type {ShipModule} */ (entry.module);
};

test('the container ship is a ship model with its own module and card, and the same co-pilot', () => {
  assert.ok(entry, 'listed among the ship models');
  assert.equal(entry.spec.vehicle, 'ship');
  assert.equal(entry.spec.card, 'assets/models/container.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, SHIP, 'not the default module');
  assert.equal(entry.module.guidance, SHIP.guidance, 'the same co-pilot script');
});

test('the container ship is available: found by its id, and it spawns as itself', () => {
  assert.ok(entry);
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'ship');
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN, REGISTRY, ID)?.module, entry.module);
});

test('its card label is "Container ship 貨櫃船", and it sails for the fictional "Crayon Turtle Cargo 蠟筆龜貨運"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_container');
  assert.equal(EN.model_container, 'Container ship');
  assert.equal(ZH_TW.model_container, '貨櫃船');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Crayon Turtle Cargo');
  assert.equal(ZH_TW[nameKey], '蠟筆龜貨運');
});

test('its hull is 76 m × 18 m (half sizes 38 × 9): shorter and narrower than the cruise ship\'s 80 m × 20 m', () => {
  assert.ok(entry);
  assert.deepEqual({ ...entry.spec.hull }, { halfLength: 38, halfBeam: 9 });
  const hull = /** @type {import('../types/contracts.js').Hull} */ (entry.spec.hull);
  assert.ok(hull.halfLength < CRUISE.halfLength, `half length ${hull.halfLength} against the cruise ship's ${CRUISE.halfLength}`);
  assert.ok(hull.halfBeam < CRUISE.halfBeam, `half beam ${hull.halfBeam} against the cruise ship's ${CRUISE.halfBeam}`);
});

test('its camera bounds come from its hull (±9 m across, ±38 m along) and its bridge eye is pinned by a literal', () => {
  assert.ok(entry);
  const o = entry.module.cameraOffsets;
  assert.ok(o);
  assert.deepEqual([o.bounds.min.x, o.bounds.max.x, o.bounds.min.z, o.bounds.max.z], [-9, 9, -38, 38]);
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: 0, y: 19.5, z: 22 });
  assert.equal(vehicleModel(ID).eye, entry.spec.camera.cockpit, 'the view draws from the same eye');
});

// ---- the feel: slow and steady next to the cruise ship -----------------------------------------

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
 * Turn rate in °/s over one second of full rudder, after `settle` seconds at `throttle` with the rudder already full.
 * @param {ShipModule} mod @param {number} throttle @param {number} settle
 */
function turnRate(mod, throttle, settle) {
  const s0 = { ...sail(mod, throttle, 0, settle), rudder: 1 };
  const s1 = sail(mod, throttle, 1, 1, s0);
  return Math.abs(Math.atan2(Math.sin(s1.heading - s0.heading), Math.cos(s1.heading - s0.heading))) / DEG;
}

test('its top speed is 16 m/s, the cruise ship\'s', () => {
  const top = sail(containerModule(), 1, 0, 300).speed;
  const cruiseTop = sail(cruise, 1, 0, 300).speed;
  assert.ok(Math.abs(top - TOP) < 0.01, `settles at ${top.toFixed(3)} m/s`);
  assert.ok(Math.abs(cruiseTop - CRUISE.vMax) < 0.01, `the cruise ship settles at ${cruiseTop.toFixed(3)} m/s`);
});

test('slow: from a stop it takes longer than the cruise ship to reach half its own top speed (it gathers way slowly)', () => {
  /** @param {ShipModule} mod @param {number} top */
  const half = (mod, top) => {
    let s = /** @type {ShipState} */ (mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false }));
    let i = 0;
    for (; s.speed < top / 2 && i < 120 / DT; i++) s = mod.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: SEA, dt: DT }).state;
    return i * DT;
  };
  const mine = half(containerModule(), TOP);
  const theirs = half(cruise, CRUISE.vMax);
  // speedTau·ln 2: 10 s and 8 s time constants give 6.93 s and 5.55 s.
  assert.ok(Math.abs(mine - 10 * Math.LN2) < 0.05 && Math.abs(theirs - 8 * Math.LN2) < 0.05, `${mine.toFixed(3)} s and ${theirs.toFixed(3)} s`);
  assert.ok(mine > theirs + 0.5, `${mine.toFixed(2)} s against the cruise ship's ${theirs.toFixed(2)} s`);
});

test('slow: from full speed with the throttle closed it loses way more slowly than the cruise ship (a long glide in)', () => {
  /** @param {ShipModule} mod */
  const after = (mod) => sail(mod, 0, 0, 10, sail(mod, 1, 0, 300)).speed;
  const mine = after(containerModule());
  const theirs = after(cruise);
  assert.ok(mine > theirs + 0.5, `${mine.toFixed(2)} m/s left after 10 s against the cruise ship's ${theirs.toFixed(2)}`);
});

test('steady: at full speed and full rudder it turns more slowly than the cruise ship (wider circles)', () => {
  const mine = turnRate(containerModule(), 1, 180);
  const theirs = turnRate(cruise, 1, 180);
  assert.ok(Math.abs(mine - 5.6) < 0.01 && Math.abs(theirs - 6) < 0.01, `5.6 against 6 °/s: ${mine.toFixed(3)} and ${theirs.toFixed(3)}`);
  assert.ok(mine < theirs - 0.3, `${mine.toFixed(2)} against ${theirs.toFixed(2)} °/s`);
});

test('steady: at full speed and full rudder it heels less than the cruise ship', () => {
  /** @param {ShipModule} mod */
  const heel = (mod) => {
    const turned = sail(mod, 1, 1, 2, { ...sail(mod, 1, 0, 180), rudder: 1 });
    return Math.abs(turned.bank - waveAt(turned.tick * DT, turned.pos.x, turned.pos.z).roll) / DEG;
  };
  const mine = heel(containerModule());
  const theirs = heel(cruise);
  assert.ok(Math.abs(mine - 1) < 0.01 && Math.abs(theirs - 2) < 0.01, `1° against 2°: ${mine.toFixed(3)} and ${theirs.toFixed(3)}`);
  assert.ok(mine < theirs - 0.5, `${mine.toFixed(2)}° against the cruise ship's ${theirs.toFixed(2)}°`);
});

test('stopped, its bow thruster turns it a little faster than the cruise ship\'s (1.62 against 1.5 °/s)', () => {
  const mine = turnRate(containerModule(), 0, 0);
  const theirs = turnRate(cruise, 0, 0);
  assert.ok(Math.abs(mine - 1.624) < 0.001 && Math.abs(theirs - 1.5) < 0.001, `1.624 against 1.5 °/s: ${mine.toFixed(4)} and ${theirs.toFixed(4)}`);
  assert.ok(mine > theirs + 0.05, `${mine.toFixed(3)} against ${theirs.toFixed(3)} °/s`);
});

test('the world edge turns it back: from 3 km inside, full ahead straight out, it turns within 800 m of the edge and stays off the 100 m clamp', () => {
  const mod = containerModule();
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

// ---- never harder to dock: more seeds than the shared guard ----------------------------------

// Seeds 1 to 40 at every dock, as the cruise ship manages (#227). At 5 °/s the turn back to the
// quay at liberty and bigben was too wide for the sea there: 17 of the 40 seeds met the shore.

/**
 * A mission to SHIP_PADS[k] with the scripted child, in the composition root's order; the same
 * loop as test/models-golden.test.js.
 * @param {number} k
 * @param {number} seed
 */
function dockingMission(k, seed) {
  const mod = containerModule();
  const child = scriptedChild(seed);
  const pad = /** @type {(typeof SHIP_PADS)[number]} */ (SHIP_PADS[k]);
  const ctx = { world: WORLD, dt: DT };
  let s = /** @type {import('../types/contracts.js').BaseVehicleState} */ (mod.spawn(HARBOR_SPAWN));
  /** @type {import('../types/contracts.js').MissionState | null} */
  let mission = createMission(pad.landmarkId);
  let copilot = createCopilot('mission', s.tick);
  /** @type {import('../types/contracts.js').SimEvent[]} */
  const events = [];
  /** @type {string[]} */
  const awards = [];
  for (let i = 0; i < 600 / DT; i++) {
    const stepId = mod.guidance.mission[copilot.stepIndex]?.id ?? 'end';
    const flight = stepFlight(mod, s, copilot, child(stepId, missionArrow(mission, s, shipArrowTarget)), ctx, mission);
    s = flight.state;
    copilot = flight.copilot;
    events.push(...flight.events);
    const m = stepMission(mission, s, flight.events);
    mission = m.mission;
    if (m.award !== null) awards.push(m.award);
    if (awards.length > 0 && flightOver(mod, s)) break;
  }
  return { events, awards };
}

for (const [k, pad] of SHIP_PADS.entries()) {
  test(`the scripted child also docks the container ship softly at ${pad.landmarkId} for seeds 4 to 40, no bump, within 10 simulated minutes (the shared guard runs seeds 1 to 3)`, () => {
    for (let seed = 4; seed <= 40; seed++) {
      const run = dockingMission(k, seed);
      assert.deepEqual(run.events, [{ type: 'docked', at: pad.landmarkId }], `seed ${seed}: one soft dock, no bump`);
      assert.deepEqual(run.awards, [pad.landmarkId], `seed ${seed}: the stamp`);
    }
  });
}

// ---- the mesh ------------------------------------------------------------------------------------

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('the view draws it as "container", with the harbor and the ship pads', () => {
  const model = vehicleModel(ID);
  assert.equal(model.build().name, ID);
  assert.equal(model.harbor, true);
  assert.equal(buildStage(WORLD, ID).vehicle.name, ID);
});

test('it reads as a container ship: stacks of boxes along the deck, two or three high, and the bridge aft, standing above them', () => {
  const mesh = vehicleModel(ID).build();
  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return /** @type {import('three').Object3D} */ (o);
  };
  const hull = box(part('hull'));
  const deck = hull.max.y;
  const boxes = part('containers');
  // Every box is one 12-triangle cuboid; the stacks are merged per colour, so count by triangles.
  let tris = 0;
  boxes.traverse((o) => {
    if (o instanceof THREE.Mesh) tris += o.geometry.getAttribute('position').count / 3;
  });
  const count = tris / 12;
  assert.equal(count, 55, 'container boxes: seven bays of three stacks, two or three high');
  const stacks = box(boxes);
  assert.ok(stacks.min.y >= deck - 0.01, `the boxes stand on the deck (${stacks.min.y.toFixed(2)} against ${deck.toFixed(2)} m)`);
  assert.ok(stacks.max.y - deck >= 7, `stacked about three high: ${(stacks.max.y - deck).toFixed(1)} m over the deck`);
  assert.ok(stacks.max.z - stacks.min.z >= 0.55 * (hull.max.z - hull.min.z), `the stacks run ${(stacks.max.z - stacks.min.z).toFixed(1)} m along the deck`);

  // A ray straight down onto the middle of the foredeck meets a container, not the bare deck.
  const hit = new THREE.Raycaster(new THREE.Vector3(0, 60, -10), new THREE.Vector3(0, -1, 0)).intersectObject(mesh, true)[0];
  assert.ok(hit && hit.point.y > deck + 4, `the foredeck is stacked: hit at ${hit?.point.y.toFixed(1)} m`);
  const mat = /** @type {import('three').MeshLambertMaterial} */ (/** @type {import('three').Mesh} */ (hit.object).material);
  assert.ok(BOX_COLORS.includes(mat.color.getHex()), 'and that box is painted in a container colour');

  const bridge = box(part('bridge'));
  assert.ok(bridge.min.z > 0, `the bridge is aft (from z = ${bridge.min.z.toFixed(1)} m)`);
  assert.ok(stacks.max.z <= bridge.min.z + 0.01, 'the stacks are forward of the bridge');
  assert.ok(bridge.max.y > stacks.max.y + 2, `the bridge (top ${bridge.max.y.toFixed(1)} m) looks over the stacks (top ${stacks.max.y.toFixed(1)} m)`);
  const eye = /** @type {NonNullable<typeof entry>} */ (entry).spec.camera.cockpit;
  assert.ok(eye.y > stacks.max.y && eye.z >= bridge.min.z && eye.z <= bridge.max.z, 'the bridge eye is in the bridge, above the stacks');
});

test('the livery and the container palette paint the mesh: only livery colours, the neutrals and the box colours; each livery colour and at least four box colours used', () => {
  assert.ok(entry?.spec.livery);
  const c = entry.spec.livery.colors;
  const allowed = new Set([c.body, c.trim, c.accent, c.window, ...NEUTRALS, ...BOX_COLORS]);
  /** @type {Set<number>} */
  const used = new Set();
  vehicleModel(ID).build().traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const mat = /** @type {import('three').MeshLambertMaterial} */ (m);
      assert.ok(mat instanceof THREE.MeshLambertMaterial, `${o.name}: a Lambert material`);
      assert.equal(mat.flatShading, true, `${o.name}: flat shaded`);
      assert.equal(mat.map, null, `${o.name}: no texture`);
      const hex = mat.color.getHex();
      assert.ok(allowed.has(hex), `${o.name}: colour #${hex.toString(16)} is outside the livery and the palette`);
      used.add(hex);
    }
  });
  for (const [k, v] of Object.entries(c)) assert.ok(used.has(v), `livery ${k} #${v.toString(16)} is used`);
  assert.ok(BOX_COLORS.filter((b) => used.has(b)).length >= 4, 'colourful: at least four box colours');
});
