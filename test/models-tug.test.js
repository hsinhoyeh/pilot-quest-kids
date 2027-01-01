// Vehicle models P1: the tugboat (#153; docs/architecture/vehicle-models.md, components 2, 6 and
// 7; PRD "Later phases"; owner decision on #153: small, stout and nimble, not fast, never harder
// to dock than the cruise ship). The M0 guard suites (models*.test.js, ship-fuzz.test.js,
// ship-reset-budget.test.js, view-harbor.test.js, camera-pose.test.js, trademarks.test.js)
// already loop over every model of the registry; this file checks what is particular to the tug:
// its registry entry and availability, its labels and its fictional operator in both languages,
// its hull, each way it feels different from the cruise ship (one test per comparison, each
// with literal limits), more docking seeds than the shared guard, the world edge, and that its
// mesh reads as a tug painted only in its livery. Expected strings, sizes, speeds, turn rates,
// the cockpit eye and the neutral colours are literals here, never read from the spec.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { REGISTRY, findModel, spawnVehicle } from '../js/vehicles/registry.js';
import { SHIP, SHIP_ORDER, shipArrowTarget } from '../js/vehicles/ship/index.js';
import { flightOver, stepFlight, stepMission } from '../js/app/flight.js';
import { createCopilot } from '../js/core/copilot.js';
import { createMission, missionArrow, pickTarget } from '../js/core/mission.js';
import { SHIP_PADS } from '../js/world/ship-pads.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { scriptedChild } from './support/ship-child.js';

register('./support/three-hook.js', import.meta.url);
const THREE = await import('three');
const { vehicleModel } = await import('../js/view/vehicle-models.js');
const { buildStage } = await import('../js/view/stage.js');

/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */

const ID = 'tug';
const DEG = Math.PI / 180;
const ships = REGISTRY.find((e) => e.id === 'ship')?.models ?? [];
const entry = ships.find((m) => m.spec.id === ID);
const tug = () => /** @type {ShipModule} */ (entry?.module);
const cruise = /** @type {ShipModule} */ (SHIP);
/** Open sea everywhere: the feel tests sail far from any shore and from the world edge. */
const OPEN_SEA = { ...WORLD, isWater: () => true };

test('the tugboat is a ship model with its own module and card, and the ship\'s co-pilot', () => {
  assert.ok(entry, 'listed among the ship models');
  assert.equal(entry.spec.vehicle, 'ship');
  assert.equal(entry.spec.card, 'assets/models/tug.svg');
  assert.equal(entry.module.modelId, ID);
  assert.notEqual(entry.module, SHIP, 'not the default module');
  assert.equal(entry.module.guidance, SHIP.guidance, 'the same co-pilot script');
});

test('the tugboat is available: found by its id, and it spawns as itself', () => {
  assert.ok(entry);
  assert.equal(entry.spec.available, true);
  assert.equal(findModel(REGISTRY, ID)?.vehicle, 'ship');
  assert.equal(spawnVehicle('ship', HARBOR_SPAWN, REGISTRY, ID)?.module, entry.module);
});

test('its card label is "Tugboat 拖船", and it sails for the fictional "Pumpkin Tugs 南瓜拖船"', () => {
  assert.ok(entry);
  assert.equal(entry.spec.labelKey, 'model_tug');
  assert.equal(EN.model_tug, 'Tugboat');
  assert.equal(ZH_TW.model_tug, '拖船');
  assert.ok(entry.spec.livery, 'it has an operator');
  const nameKey = entry.spec.livery.nameKey;
  assert.equal(EN[nameKey], 'Pumpkin Tugs');
  assert.equal(ZH_TW[nameKey], '南瓜拖船');
});

test('its wheelhouse eye is pinned by a literal, and the view draws from the same eye', () => {
  assert.ok(entry);
  assert.deepEqual({ ...entry.spec.camera.cockpit }, { x: 0, y: 8, z: -5.5 });
  assert.equal(vehicleModel(ID).eye, entry.spec.camera.cockpit);
});

test('it is smaller than the cruise ship: a 30 m × 12 m hull against 80 m × 20 m (each half size below the cruise ship\'s)', () => {
  assert.ok(entry?.spec.hull);
  assert.deepEqual({ ...entry.spec.hull }, { halfLength: 15, halfBeam: 6 });
  assert.ok(entry.spec.hull.halfLength < 40, `half length ${entry.spec.hull.halfLength} m against the cruise ship's 40 m`);
  assert.ok(entry.spec.hull.halfBeam < 10, `half beam ${entry.spec.hull.halfBeam} m against the cruise ship's 10 m`);
  const cam = entry.module.cameraOffsets;
  assert.ok(cam);
  assert.deepEqual([cam.bounds.min.x, cam.bounds.max.x, cam.bounds.min.z, cam.bounds.max.z], [-6, 6, -15, 15], 'the camera bounds come from the hull');
});

// ---- the feel: one test per comparison with the cruise ship, literal limits ------------------

/**
 * The ship after holding `input` for `seconds` from `s`, on the open sea.
 * @param {ShipModule} mod @param {ShipState} s @param {number} seconds
 * @param {Partial<import('../types/contracts.js').ControlInput>} input
 */
function hold(mod, s, seconds, input) {
  for (let i = 0; i < Math.round(seconds / DT); i++) s = mod.step(s, { ...NEUTRAL_INPUT, ...input }, { world: OPEN_SEA, dt: DT }).state;
  return s;
}

/** A ship stopped in the middle of the open sea, heading north. @param {ShipModule} mod */
const stopped = (mod) => /** @type {ShipState} */ (mod.spawn({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0, airborne: false }));

/**
 * The turn rate in °/s over one second of full rudder, the rudder already full over, after
 * `seconds` at `throttle` with the rudder centred.
 * @param {ShipModule} mod @param {number} throttle @param {number} seconds
 */
function turnRateDeg(mod, throttle, seconds) {
  const s = { ...hold(mod, stopped(mod), seconds, { throttle }), rudder: 1 };
  const after = hold(mod, s, 1, { throttle, bank: 1 });
  return Math.abs(Math.atan2(Math.sin(after.heading - s.heading), Math.cos(after.heading - s.heading))) / DEG;
}

test('it is as fast as the cruise ship (16 m/s), no faster; slower than the ferry (18)', () => {
  const top = hold(tug(), stopped(tug()), 180, { throttle: 1 }).speed;
  const cruiseTop = hold(cruise, stopped(cruise), 180, { throttle: 1 }).speed;
  assert.ok(top > 15.9 && top <= 16, `the tug's top speed ${top.toFixed(3)} m/s`);
  assert.ok(cruiseTop > 15.9 && cruiseTop <= 16, `the cruise ship's ${cruiseTop.toFixed(3)} m/s`);
  assert.ok(top <= cruiseTop, 'no faster than the cruise ship');
  const ferry = /** @type {ShipModule} */ (ships.find((m) => m.spec.id === 'ferry')?.module);
  const ferryTop = hold(ferry, stopped(ferry), 180, { throttle: 1 }).speed;
  assert.ok(ferryTop > 17.9 && ferryTop <= 18, `the ferry's ${ferryTop.toFixed(3)} m/s`);
  assert.ok(ferryTop - top > 1, `slower than the ferry by more than 1 m/s (${top.toFixed(3)} against ${ferryTop.toFixed(3)})`);
});

test('at full speed it turns faster than the cruise ship (8 °/s against 6), so in a tighter circle (about 115 m radius against 153 m)', () => {
  const rate = turnRateDeg(tug(), 1, 180);
  const cruiseRate = turnRateDeg(cruise, 1, 180);
  assert.ok(rate > 7.5 && rate < 8.5, `the tug turns ${rate.toFixed(2)} °/s`);
  assert.ok(cruiseRate > 5.5 && cruiseRate < 6.5, `the cruise ship turns ${cruiseRate.toFixed(2)} °/s`);
  assert.ok(rate > cruiseRate);
  // The radius of the circle at full speed: speed / turn rate.
  const radius = hold(tug(), stopped(tug()), 180, { throttle: 1 }).speed / (rate * DEG);
  const cruiseRadius = hold(cruise, stopped(cruise), 180, { throttle: 1 }).speed / (cruiseRate * DEG);
  assert.ok(radius > 110 && radius < 120, `the tug's circle: ${radius.toFixed(1)} m radius`);
  assert.ok(cruiseRadius > 148 && cruiseRadius < 158, `the cruise ship's: ${cruiseRadius.toFixed(1)} m radius`);
  assert.ok(radius < cruiseRadius);
});

test('its rudder is quicker than the cruise ship\'s: centre to full in 0.5 s, against 0.67 s', () => {
  const after = (/** @type {ShipModule} */ mod, /** @type {number} */ seconds) => hold(mod, stopped(mod), seconds, { bank: 1 }).rudder;
  assert.equal(after(tug(), 0.55), 1, 'the tug\'s rudder is full over after 0.55 s');
  assert.ok(after(tug(), 0.45) < 1, 'and not yet after 0.45 s');
  assert.ok(after(cruise, 0.55) < 1, 'the cruise ship\'s is not full over after 0.55 s');
});

test('stopped, it turns more gently than the cruise ship (1.2 °/s against 1.5), so it comes into a berth less steeply (#226)', () => {
  const rate = turnRateDeg(tug(), 0, 1);
  const cruiseRate = turnRateDeg(cruise, 0, 1);
  assert.ok(rate > 1.15 && rate < 1.25, `the tug turns ${rate.toFixed(2)} °/s`);
  assert.ok(cruiseRate > 1.45 && cruiseRate < 1.55, `the cruise ship turns ${cruiseRate.toFixed(2)} °/s`);
});

// ---- never harder to dock: more seeds than the shared guard ----------------------------------

// Seeds 1 to 40 at every dock, as the cruise ship manages (#226). Before, the tug bumped in seed 25
// at liberty and bigben: it met the berth more than 20° off the dock heading and had to go round.

/**
 * A mission to SHIP_PADS[k] (the pads before it stamped) with the scripted child, in the
 * composition root's order; the same loop as test/models-golden.test.js.
 * @param {ShipModule} mod @param {number} k @param {number} seed
 */
function sail(mod, k, seed) {
  const child = scriptedChild(seed);
  let state = /** @type {ShipState} */ (mod.spawn(HARBOR_SPAWN));
  /** @type {MissionState | null} */
  let mission = createMission(pickTarget(SHIP_ORDER.slice(0, k), SHIP_ORDER));
  let copilot = createCopilot('mission', state.tick);
  /** @type {string[]} */
  const awards = [];
  let bumps = 0;
  let i = 0;
  for (; i < 600 / DT; i++) {
    const stepId = mod.guidance.mission[copilot.stepIndex]?.id ?? 'end';
    const flight = stepFlight(mod, state, copilot, child(stepId, missionArrow(mission, state, shipArrowTarget)), { world: WORLD, dt: DT }, mission);
    state = /** @type {ShipState} */ (flight.state);
    copilot = flight.copilot;
    if (flight.bumped) bumps++;
    const m = stepMission(mission, state, flight.events);
    mission = m.mission;
    if (m.award !== null) awards.push(m.award);
    if (awards.length > 0 && flightOver(mod, state)) break;
  }
  return { awards, bumps, seconds: i * DT };
}

for (const [k, pad] of SHIP_PADS.entries()) {
  test(`the scripted child also docks the tugboat softly at ${pad.landmarkId} for seeds 4 to 40, no go-around, within 10 simulated minutes (the shared guard runs seeds 1 to 3)`, () => {
    for (let seed = 4; seed <= 40; seed++) {
      const run = sail(tug(), k, seed);
      assert.equal(run.bumps, 0, `seed ${seed}: no bump`);
      assert.deepEqual(run.awards, [pad.landmarkId], `seed ${seed}: the stamp`);
      assert.ok(run.seconds < 600, `seed ${seed}: ${run.seconds.toFixed(0)} s`);
    }
  });
}

// ---- the world edge ---------------------------------------------------------------------------

// The shared edge tests in ship-fuzz.test.js sail the default ship only: the same starts here.
test('the edge assist turns the tugboat back: full ahead straight out from 3 km inside for 10 minutes, it turns within 800 m of the edge and never reaches the clamp 100 m inside it', () => {
  for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, -3 * Math.PI / 4]) {
    let s = tug().spawn({ pos: { x: 9000 * Math.sin(heading), y: WATER_LEVEL, z: 9000 * Math.cos(heading) }, heading, airborne: false });
    let far = 0;
    for (let i = 0; i < 600 / DT; i++) {
      s = tug().step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: OPEN_SEA, dt: DT }).state;
      far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    }
    assert.ok(far < WORLD.halfSize - 100 - 1, `heading ${heading.toFixed(2)}: reached ${far.toFixed(1)} m, at the clamp (${WORLD.halfSize - 100} m)`);
    assert.ok(far > WORLD.halfSize - 800, `heading ${heading.toFixed(2)}: the assist waits until 800 m from the edge (turned at ${far.toFixed(1)} m)`);
  }
});

// ---- the mesh ----------------------------------------------------------------------------------

/** Neutral colours the tug may use besides its livery: the deck grey and the fenders' black. */
const NEUTRALS = [0x222222, 0xbfc5cc];

/** @param {import('three').Object3D} o */
const box = (o) => new THREE.Box3().setFromObject(o);

test('it reads as a tugboat: a tall wheelhouse forward, a funnel behind it, a low towing deck aft with a winch and a towing post, a fender band all round', () => {
  const mesh = vehicleModel(ID).build();
  const part = (/** @type {string} */ n) => {
    const o = mesh.getObjectByName(n);
    assert.ok(o, `has "${n}"`);
    return box(o);
  };
  const whole = box(mesh);
  const deck = part('deck');
  const wheelhouse = part('wheelhouse');
  const windows = part('windows');
  const funnel = part('funnel');
  const winch = part('winch');
  const post = part('towing-post');
  const fender = part('fender');
  // Stout: the length is at most three times the beam (the hull is 30 m × 12 m).
  const length = whole.max.z - whole.min.z;
  const beam = whole.max.x - whole.min.x;
  assert.ok(length <= 3 * beam, `${length.toFixed(1)} m long, ${beam.toFixed(1)} m across`);
  // The wheelhouse stands forward of amidships, its windows near the top, well above the deck.
  assert.ok((wheelhouse.min.z + wheelhouse.max.z) / 2 < 0, 'the wheelhouse is forward of amidships (bow at -z)');
  assert.ok(wheelhouse.max.y - deck.max.y >= 4.5, `the wheelhouse rises ${(wheelhouse.max.y - deck.max.y).toFixed(2)} m above the deck`);
  assert.ok(windows.min.y > deck.max.y + 3, 'the windows sit high, in the wheelhouse');
  assert.ok(windows.max.x > wheelhouse.max.x && windows.min.x < wheelhouse.min.x, 'the window band shows on both sides');
  // The funnel is behind the wheelhouse and stands on the deck.
  assert.ok(funnel.min.z > wheelhouse.max.z, 'the funnel is behind the wheelhouse');
  assert.ok(Math.abs(funnel.min.y - deck.max.y) < 0.05, `the funnel stands on the deck (${funnel.min.y.toFixed(2)} against ${deck.max.y.toFixed(2)})`);
  // The towing deck aft is open and low: the winch and the post stand on it, behind the funnel.
  for (const [name, b] of /** @type {const} */ ([['winch', winch], ['towing post', post]])) {
    assert.ok(b.min.z > funnel.max.z, `the ${name} is aft of the funnel`);
    assert.ok(Math.abs(b.min.y - deck.max.y) < 0.05, `the ${name} stands on the deck`);
    assert.ok(b.max.y < deck.max.y + 2.5, `the ${name} is low`);
  }
  // The fender band runs the full width at the top of the hull.
  assert.ok(Math.abs(fender.max.x - 6) < 0.01 && Math.abs(fender.min.x + 6) < 0.01, 'the fender band is the full beam');
  assert.ok(fender.max.y <= deck.max.y && fender.min.y > 0, 'the fender band is above the waterline, at the top of the hull');
  // The stage draws it with the harbor.
  assert.equal(vehicleModel(ID).harbor, true, 'the tug stage has the harbor and the ship pads');
  assert.equal(buildStage(WORLD, ID).vehicle.name, ID);
});

test('the livery paints the mesh: only its body, trim, accent and window colours plus the deck grey and black, each livery colour used', () => {
  assert.ok(entry?.spec.livery);
  const c = entry.spec.livery.colors;
  assert.deepEqual({ ...c }, { body: 0xf28c28, trim: 0x2d6a4f, accent: 0xfff1d0, window: 0x1d3557 }, 'pumpkin orange, leaf green, cream, navy');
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
