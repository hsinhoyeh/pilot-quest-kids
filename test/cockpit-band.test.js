// Panel band in frame (cockpit dashboard design, Test strategy §4, slice D3 #246): in the inside
// view the panel takes the bottom 25 % of the screen, and the runway on final and the dock on
// approach must stay above it. Every model of both vehicles, flown or sailed by the real core,
// projected with the real vendored three at the cockpit pose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { cameraPose } = await import('../js/core/camera.js');
const { createCopilot } = await import('../js/core/copilot.js');
const { DT } = await import('../js/core/clock.js');
const { createMission, missionArrow } = await import('../js/core/mission.js');
const { stepFlight } = await import('../js/app/flight.js');
const { AIRPLANE_MODELS } = await import('../js/vehicles/airplane/index.js');
const { SHIP_MODELS, shipArrowTarget } = await import('../js/vehicles/ship/index.js');
const { DOCK_TUNING, approachHeadings, dockFrame } = await import('../js/vehicles/ship/docking.js');
const { APPROACH, approachFrame, approachStart, glidePathAltitude } = await import('../js/world/approach.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR_SPAWN, RUNWAY, WATER_LEVEL, WORLD } = await import('../js/world/terrain.js');
const { landingPilot, spawnOnApproach } = await import('./support/golden-pilot.js');
const { scriptedChild } = await import('./support/ship-child.js');

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../types/contracts.js').Vec3} Vec3 */
/** @typedef {import('../types/contracts.js').VehicleModule} VehicleModule */
/** @typedef {import('../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */
/** @typedef {import('../types/contracts.js').VehicleModule<ShipState>} ShipModule */

// Literals, not read back from the implementation: the panel takes 25 % of the viewport height,
// so its top edge is at normalised device y = -1 + 2 * 0.25.
const BAND_TOP_NDC = -0.5;
const ASPECTS = [4 / 3, 16 / 9, 844 / 390];
const DEG = Math.PI / 180;
/** The ship has turned towards the dock within this heading of the approach (design §4). */
const TURNED_MAX_DEG = 45;
const CTX = { world: WORLD, dt: DT };
const SEEDS = [1, 2, 3];

/**
 * The places out of frame behind the panel or off the sides, over every state and aspect.
 * With `sides` false only the panel is checked (and that the place is ahead).
 * @param {VehicleModule} module
 * @param {readonly BaseVehicleState[]} states
 * @param {(s: BaseVehicleState) => readonly (readonly [string, Vec3])[]} places
 * @param {boolean} [sides]
 * @returns {string[]}
 */
function outOfFrame(module, states, places, sides = true) {
  /** @type {string[]} */
  const bad = [];
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 30000);
  for (const s of states) {
    const pose = cameraPose('cockpit', s, module, WORLD);
    // World z is flipped for three, as js/view/scene.js builds the scene.
    camera.position.set(pose.pos.x, pose.pos.y, -pose.pos.z);
    camera.up.set(pose.up.x, pose.up.y, -pose.up.z);
    camera.lookAt(pose.target.x, pose.target.y, -pose.target.z);
    for (const aspect of ASPECTS) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      for (const [name, p] of places(s)) {
        const v = new THREE.Vector3(p.x, p.y, -p.z);
        const inFront = v.clone().applyMatrix4(camera.matrixWorldInverse).z < 0;
        const ndc = v.project(camera);
        if (!inFront || !(ndc.y > BAND_TOP_NDC) || (sides && !(Math.abs(ndc.x) <= 1))) {
          bad.push(`${name} at aspect ${aspect.toFixed(2)} from (${s.pos.x.toFixed(0)}, ${s.pos.y.toFixed(0)}, ${s.pos.z.toFixed(0)})`
            + ` heading ${(s.heading / DEG).toFixed(0)}°: ndc (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)})${inFront ? '' : ', behind'}`);
        }
      }
    }
  }
  return bad;
}

/** @param {readonly string[]} bad */
const report = (bad) => `${bad.length} out of frame, e.g.\n${bad.slice(0, 5).join('\n')}`;

// ---- the runway on final -------------------------------------------------------------------

/** Where the glide path meets the runway, and the runway's far (north) end. */
const AIM_Z = -RUNWAY.length / 2 + APPROACH.aimAlong;
const RUNWAY_PLACES = /** @type {const} */ ([
  ['aim point', { x: 0, y: WORLD.heightAt(0, AIM_Z), z: AIM_Z }],
  ['runway far end', { x: 0, y: WORLD.heightAt(0, RUNWAY.length / 2), z: RUNWAY.length / 2 }],
]);
/** Metres before the aim point where the promise ends. */
const FINAL_END = 300;

/**
 * The golden landing pilot's states from the approach spawn to FINAL_END before the aim point.
 * @param {PlaneModule} module
 * @param {number} seed
 * @returns {PlaneState[]}
 */
function landingStates(module, seed) {
  const script = module.guidance;
  let s = spawnOnApproach(seed);
  let cs = { ...createCopilot('mission', s.tick), stepIndex: script.mission.findIndex((x) => x.id === 'slowDown') };
  const states = [s];
  for (let i = 0; i < 300 / DT && approachFrame(s.pos, s.heading).toAim > FINAL_END; i++) {
    const input = landingPilot(s, script.mission[cs.stepIndex]?.id ?? 'end');
    const flight = stepFlight(/** @type {VehicleModule} */ (/** @type {unknown} */ (module)), s, cs, input, CTX, null);
    assert.equal(flight.bumped, false, `seed ${seed}: no bump on final`);
    s = /** @type {PlaneState} */ (flight.state);
    cs = flight.copilot;
    states.push(s);
  }
  assert.ok(approachFrame(s.pos, s.heading).toAim <= FINAL_END, `seed ${seed}: flown all the way in`);
  return states;
}

/**
 * On the glide path every 100 m, off it sideways and in attitude.
 * @param {PlaneModule} module
 * @returns {PlaneState[]}
 */
function approachEnvelope(module) {
  const base = module.spawn(approachStart(WORLD));
  /** @type {PlaneState[]} */
  const states = [];
  for (let toAim = APPROACH.corridorLength; toAim >= FINAL_END; toAim -= 100) {
    const y = glidePathAltitude(WORLD, toAim);
    for (const x of [-50, 0, 50]) {
      for (const heading of [-10, 0, 10]) {
        for (const pitch of [-6, -2, 0, 4]) {
          for (const bank of [-10, 0, 10]) {
            states.push({ ...base, pos: { x, y, z: AIM_Z - toAim }, heading: heading * DEG, pitch: pitch * DEG, bank: bank * DEG });
          }
        }
      }
    }
  }
  return states;
}

for (const { spec, module } of AIRPLANE_MODELS) {
  const plane = /** @type {PlaneModule} */ (/** @type {unknown} */ (module));
  const vehicle = /** @type {VehicleModule} */ (module);

  test(`the runway stays above the panel on final: ${spec.id}, the golden pilot's landings`, () => {
    for (const seed of SEEDS) {
      const bad = outOfFrame(vehicle, landingStates(plane, seed), () => RUNWAY_PLACES);
      assert.equal(bad.length, 0, `seed ${seed}: ${report(bad)}`);
    }
  });

  test(`the runway stays above the panel on final: ${spec.id}, off the glide path's line and attitude`, () => {
    const bad = outOfFrame(vehicle, approachEnvelope(plane), () => RUNWAY_PLACES);
    assert.equal(bad.length, 0, report(bad));
  });
}

// ---- the dock on approach ------------------------------------------------------------------

/** The stretch of the approach the promise covers: metres from the ship's centre to the dock. */
const DOCK_FAR = 250;
const DOCK_NEAR = 100;

/** @param {(typeof SHIP_PADS)[number]} pad @returns {readonly (readonly [string, Vec3])[]} */
const dockPlaces = (pad) => [[`${pad.landmarkId} dock`, pad.dockPos]];

/** @param {BaseVehicleState} s @param {(typeof SHIP_PADS)[number]} pad */
const onStretch = (s, pad) => {
  const d = Math.hypot(s.pos.x - pad.dockPos.x, s.pos.z - pad.dockPos.z);
  return d <= DOCK_FAR && d >= DOCK_NEAR;
};

/**
 * The scripted ship child's docking run: every state on the stretch, and of those the ones where
 * the ship has turned towards the dock: within TURNED_MAX_DEG of the approach heading.
 * @param {ShipModule} module
 * @param {(typeof SHIP_PADS)[number]} pad
 * @param {number} seed
 * @returns {{ readonly all: ShipState[]; readonly turned: ShipState[] }}
 */
function dockingStates(module, pad, seed) {
  const child = scriptedChild(seed);
  const mission = createMission(pad.landmarkId);
  const script = module.guidance;
  let s = module.spawn(HARBOR_SPAWN);
  let cs = createCopilot('mission', s.tick);
  /** @type {ShipState[]} */
  const all = [];
  /** @type {ShipState[]} */
  const turned = [];
  let docked = false;
  for (let i = 0; i < 900 / DT && !docked; i++) {
    const input = child(script.mission[cs.stepIndex]?.id ?? 'end', missionArrow(mission, s, shipArrowTarget));
    const flight = stepFlight(/** @type {VehicleModule} */ (/** @type {unknown} */ (module)), s, cs, input, CTX, mission);
    s = /** @type {ShipState} */ (flight.state);
    cs = flight.copilot;
    docked = flight.events.some((e) => e.type === 'docked');
    if (!onStretch(s, pad)) continue;
    all.push(s);
    if (Math.abs(dockFrame(s.pos, s.heading, pad).headingErr) <= TURNED_MAX_DEG * DEG) turned.push(s);
  }
  assert.ok(docked, `${pad.landmarkId}, seed ${seed}: docked`);
  return { all, turned };
}

/**
 * The approach lines, from both ends of the quay.
 * @param {ShipModule} module
 * @param {(typeof SHIP_PADS)[number]} pad
 * @returns {ShipState[]}
 */
function approachLineStates(module, pad) {
  const base = module.spawn(HARBOR_SPAWN);
  /** @type {ShipState[]} */
  const states = [];
  for (const h of approachHeadings(pad)) {
    for (let d = DOCK_FAR; d >= DOCK_NEAR; d -= 10) {
      const pos = { x: pad.dockPos.x - Math.sin(h) * d, y: WATER_LEVEL, z: pad.dockPos.z - Math.cos(h) * d };
      states.push({ ...base, pos, heading: h });
    }
  }
  return states;
}

test('the dock stretch is the design\'s: the approach starts 250 m out', () => {
  assert.equal(DOCK_TUNING.approachDist, DOCK_FAR);
});

for (const { spec, module } of SHIP_MODELS) {
  const ship = /** @type {ShipModule} */ (/** @type {unknown} */ (module));
  const vehicle = /** @type {VehicleModule} */ (module);

  test(`the dock stays above the panel on its approach: ${spec.id}, the approach lines`, () => {
    for (const pad of SHIP_PADS) {
      const bad = outOfFrame(vehicle, approachLineStates(ship, pad), () => dockPlaces(pad));
      assert.equal(bad.length, 0, report(bad));
    }
  });

  // A child still turning onto the approach has the dock off to one side of the window, whatever
  // the panel's height: the panel is checked on every state, the sides once the ship has turned towards the dock.
  test(`the dock stays above the panel on its approach: ${spec.id}, the scripted child's docking runs`, () => {
    for (const pad of SHIP_PADS) {
      for (const seed of SEEDS) {
        const { all, turned } = dockingStates(ship, pad, seed);
        assert.ok(all.length > 0, `${pad.landmarkId}, seed ${seed}: sailed the stretch`);
        assert.ok(turned.length > 0, `${pad.landmarkId}, seed ${seed}: some of the stretch is sailed turned towards the dock`);
        const behindPanel = outOfFrame(vehicle, all, () => dockPlaces(pad), false);
        assert.equal(behindPanel.length, 0, `seed ${seed}: ${report(behindPanel)}`);
        const offScreen = outOfFrame(vehicle, turned, () => dockPlaces(pad));
        assert.equal(offScreen.length, 0, `seed ${seed}: ${report(offScreen)}`);
      }
    }
  });
}

// ---- the CSS ---------------------------------------------------------------------------------

test('the CSS band is 25vh', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const declared = [...html.matchAll(/--panel-band\s*:\s*([^;}]+)[;}]/g)].map((m) => m[1]?.trim());
  assert.deepEqual(declared, ['min(25vh, 184px)'], 'one declaration of --panel-band, never over 25 % of the viewport height');
});
