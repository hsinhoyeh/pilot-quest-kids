// Camera views slice B (#107, feature request #78): the camera the screen shows. The view
// button cycles cockpit → chase → side → top-down → cockpit; the shown camera follows
// `cameraPose` but eases its climbs over steep hills, so flying low downhill over the steepest
// slopes never jerks it more than a fixed limit per tick (the note from the judgment on PR #110:
// the raw pose jumps 1.74 m in one tick there), while it never sinks under the ground or the
// water. A view change, the first frame and a bump reset snap straight to the new pose.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cameraPose } from '../js/core/camera.js';
import { followCamera, nextView } from '../js/core/camera-follow.js';
import { DT } from '../js/core/clock.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { SHIP } from '../js/vehicles/ship/index.js';
import { HARBOR_SPAWN, WATER_LEVEL, WORLD } from '../js/world/terrain.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../types/contracts.js').Vec3} Vec3 */

const DEG = Math.PI / 180;
/**
 * The largest move (m) of the shown camera relative to the vehicle in one 1/60 s tick: a fixed
 * number, not read from the implementation, so raising its easing rate turns this red. The raw
 * pose's 5° climb steps move it 1.74 m (chase) and 1.57 m (side) in one tick.
 */
const MAX_TICK_JUMP_M = 0.35;
/** The clearance (m) above the ground and the water the shown camera keeps: fixed here too. */
const MIN_CLEARANCE_M = 1;

/**
 * @param {Partial<BaseVehicleState> & { pos: Vec3 }} s
 * @returns {BaseVehicleState}
 */
function state(s) {
  return { heading: 0, pitch: 0, bank: 0, speed: 0, onGround: false, tick: 0, ...s };
}
/** @param {Vec3} a @param {Vec3} b */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** @param {Vec3} a @param {Vec3} b */
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

test('the view button order: cockpit → chase → side → top-down → cockpit', () => {
  let v = /** @type {CameraView} */ ('cockpit');
  const seen = [v];
  for (let i = 0; i < 4; i++) { v = nextView(v); seen.push(v); }
  assert.deepEqual(seen, ['cockpit', 'chase', 'side', 'top-down', 'cockpit']);
});

test('the first frame, the cockpit and a view change show the exact pose', () => {
  const s = state({ pos: { x: 0, y: 300, z: 0 }, heading: 0.7, pitch: 0.1, bank: -0.2 });
  for (const view of /** @type {CameraView[]} */ (['cockpit', 'chase', 'side', 'top-down'])) {
    const first = followCamera(null, view, s, AIRPLANE, WORLD, DT);
    assert.deepEqual(first.pose, cameraPose(view, s, AIRPLANE, WORLD), `${view}: first frame`);
  }
  // In the chase view, then switched to the side view: no easing across the switch.
  const chase = followCamera(null, 'chase', s, AIRPLANE, WORLD, DT);
  const side = followCamera(chase.follow, 'side', s, AIRPLANE, WORLD, DT);
  assert.deepEqual(side.pose, cameraPose('side', s, AIRPLANE, WORLD), 'a view change snaps');
  const cockpit = followCamera(side.follow, 'cockpit', s, AIRPLANE, WORLD, DT);
  assert.deepEqual(cockpit.pose, cameraPose('cockpit', s, AIRPLANE, WORLD));
});

test('the shown camera rides with the vehicle: moving and turning do not lag it', () => {
  // High over the sea, nothing to climb over: every tick is the exact pose, turning or not.
  let s = state({ pos: { x: 0, y: 600, z: 0 }, heading: 0, speed: 60 });
  for (const view of /** @type {CameraView[]} */ (['chase', 'side', 'top-down'])) {
    let f = followCamera(null, view, s, AIRPLANE, WORLD, DT);
    for (let i = 0; i < 120; i++) {
      s = state({ pos: { x: s.pos.x + 60 * DT * Math.sin(s.heading), y: 600, z: s.pos.z + 60 * DT * Math.cos(s.heading) },
        heading: s.heading + 20 * DEG * DT, speed: 60 });
      f = followCamera(f.follow, view, s, AIRPLANE, WORLD, DT);
      const want = cameraPose(view, s, AIRPLANE, WORLD);
      assert.ok(dist(f.pose.pos, want.pos) < 1e-6, `${view} tick ${i}: ${dist(f.pose.pos, want.pos)} m off`);
      assert.deepEqual(f.pose.target, want.target);
    }
  }
});

test('the follow never changes the vehicle state it reads', () => {
  const s = Object.freeze(state({ pos: Object.freeze({ x: 0, y: 30, z: 0 }), heading: 1 }));
  const before = structuredClone(s);
  let f = followCamera(null, 'chase', s, AIRPLANE, WORLD, DT);
  f = followCamera(f.follow, 'chase', s, AIRPLANE, WORLD, DT);
  assert.deepEqual(s, before);
});

// ---- low and downhill over the steepest slopes -------------------------------------

/** The steepest slopes on a 250 m scan, as the #106 grid finds them (its "hill" poses). */
function steepest(/** @type {number} */ n) {
  /** @type {Array<{ x: number; z: number; slope: number; up: number }>} */
  const slopes = [];
  for (let x = -9500; x <= 9500; x += 250) {
    for (let z = -9500; z <= 9500; z += 250) {
      const gx = (WORLD.heightAt(x + 5, z) - WORLD.heightAt(x - 5, z)) / 10;
      const gz = (WORLD.heightAt(x, z + 5) - WORLD.heightAt(x, z - 5)) / 10;
      slopes.push({ x, z, slope: Math.hypot(gx, gz), up: Math.atan2(gx, gz) });
    }
  }
  return slopes.sort((a, b) => b.slope - a.slope).slice(0, n);
}

/**
 * A low pass over a slope: `agl` m above the ground, at `speed` m/s along `heading`, from
 * 400 m before the slope point to 400 m after it, one state per tick.
 * @param {{ x: number; z: number }} p
 * @param {number} heading
 * @param {number} agl
 * @param {number} speed
 * @returns {BaseVehicleState[]}
 */
function pass(p, heading, agl, speed) {
  /** @type {BaseVehicleState[]} */
  const out = [];
  const step = speed * DT;
  for (let d = -400; d <= 400; d += step) {
    const x = p.x + d * Math.sin(heading);
    const z = p.z + d * Math.cos(heading);
    out.push(state({ pos: { x, y: WORLD.heightAt(x, z) + agl, z }, heading, pitch: -10 * DEG, speed, tick: out.length }));
  }
  return out;
}

const PASSES = steepest(12).flatMap((p) => [
  { label: `downhill (${p.x}, ${p.z})`, path: pass(p, p.up + Math.PI, 4, 40) },
  { label: `uphill (${p.x}, ${p.z})`, path: pass(p, p.up, 4, 40) },
  { label: `across (${p.x}, ${p.z})`, path: pass(p, p.up + Math.PI / 2, 4, 40) },
  { label: `downhill fast (${p.x}, ${p.z})`, path: pass(p, p.up + Math.PI, 6, 70) },
]);

for (const view of /** @type {CameraView[]} */ (['chase', 'side', 'top-down'])) {
  test(`${view}: low over the steepest slopes, no per-tick jump above ${MAX_TICK_JUMP_M} m, never under the ground`, () => {
    let rawWorst = 0;
    for (const { label, path } of PASSES) {
      /** @type {Vec3 | null} */
      let lastRel = null;
      /** @type {Vec3 | null} */
      let lastRawRel = null;
      /** @type {ReturnType<typeof followCamera>['follow'] | null} */
      let follow = null;
      for (const s of path) {
        const f = followCamera(follow, view, s, AIRPLANE, WORLD, DT);
        follow = f.follow;
        const rel = sub(f.pose.pos, s.pos);
        if (lastRel) {
          const jump = dist(rel, lastRel);
          assert.ok(jump <= MAX_TICK_JUMP_M, `${label} tick ${s.tick}: the shown camera jumped ${jump.toFixed(2)} m`);
        }
        lastRel = rel;
        const rawRel = sub(cameraPose(view, s, AIRPLANE, WORLD).pos, s.pos);
        if (lastRawRel) rawWorst = Math.max(rawWorst, dist(rawRel, lastRawRel));
        lastRawRel = rawRel;
        const floor = Math.max(WORLD.heightAt(f.pose.pos.x, f.pose.pos.z), WATER_LEVEL) + MIN_CLEARANCE_M;
        assert.ok(f.pose.pos.y >= floor - 1e-9, `${label} tick ${s.tick}: camera ${f.pose.pos.y.toFixed(2)} under the floor ${floor.toFixed(2)}`);
        const toVehicle = dist(f.pose.pos, s.pos);
        assert.ok(toVehicle > 8, `${label} tick ${s.tick}: ${toVehicle.toFixed(1)} m from the plane, inside its mesh`);
      }
    }
    if (view !== 'top-down') {
      // The test has teeth: on the same passes the raw pose does jump past the limit.
      assert.ok(rawWorst > MAX_TICK_JUMP_M, `raw ${view} pose worst jump ${rawWorst.toFixed(2)} m`);
    }
  });
}

test('after the climb the shown camera settles on the exact pose', () => {
  const s = state({ pos: { x: 0, y: 3, z: 0 }, heading: 0 });
  const flat = { ...WORLD, heightAt: () => 0 };
  // A steep slope (1 in 1) rising behind the plane, from 2 m behind it.
  const hill = { ...WORLD, heightAt: (/** @type {number} */ _x, /** @type {number} */ z) => Math.max(0, -z - 2) };
  // Settled over flat ground, then the hill is there: the camera climbs over it within 2 s.
  let f = followCamera(null, 'chase', s, AIRPLANE, flat, DT);
  const want = cameraPose('chase', s, AIRPLANE, hill).pos;
  assert.ok(dist(f.pose.pos, want) > 3, 'the pose over the hill is somewhere else');
  for (let i = 0; i < 120; i++) f = followCamera(f.follow, 'chase', s, AIRPLANE, hill, DT);
  assert.ok(dist(f.pose.pos, want) < 1e-6, `settled on the pose (${dist(f.pose.pos, want).toFixed(2)} m off)`);
});

test('the ship: in the harbor the shown camera is the exact pose', () => {
  const s = state({ pos: HARBOR_SPAWN.pos, heading: HARBOR_SPAWN.heading, onGround: true });
  for (const view of /** @type {CameraView[]} */ (['cockpit', 'chase', 'side', 'top-down'])) {
    let f = followCamera(null, view, s, SHIP, WORLD, DT);
    f = followCamera(f.follow, view, s, SHIP, WORLD, DT);
    assert.ok(dist(f.pose.pos, cameraPose(view, s, SHIP, WORLD).pos) < 1e-6, view);
  }
});

// ---- the floor under an easing camera (fix round 1, B1) -----------------------------

/**
 * A follow left far under the vehicle (as after a climb the ease has not caught up with): the
 * next frames would put the camera under the ground or the water, so it is lifted. The floor is
 * worked out here with a literal 1 m clearance, not the implementation's CAMERA_CLEARANCE.
 * @param {import('../types/contracts.js').WorldQuery} world
 * @param {BaseVehicleState} s
 */
function sunkFollow(world, s) {
  /** @type {ReturnType<typeof followCamera>['follow']} */
  let follow = { view: 'chase', rel: { x: 0, y: -40, z: -20 } };
  let lifted = 0;
  for (let i = 0; i < 30; i++) {
    const f = followCamera(follow, 'chase', s, AIRPLANE, world, DT);
    follow = f.follow;
    const ground = world.heightAt(f.pose.pos.x, f.pose.pos.z);
    const floor = Math.max(ground, WATER_LEVEL) + 1;
    assert.ok(f.pose.pos.y >= floor - 1e-9, `tick ${i}: camera ${f.pose.pos.y.toFixed(2)} under the floor ${floor.toFixed(2)}`);
    if (Math.abs(f.pose.pos.y - floor) < 1e-9) lifted++;
  }
  return lifted;
}

test('an easing camera that would sink into the ground is lifted to 1 m above it', () => {
  const ground = { ...WORLD, heightAt: () => 20 };
  const s = state({ pos: { x: 0, y: 24, z: 0 }, heading: 0.4 });
  assert.ok(sunkFollow(ground, s) > 0, 'the case really hits the floor');
});

test('over deep water the floor is the water surface + 1 m, not the sea bed', () => {
  const sea = { ...WORLD, heightAt: () => -50 };
  const s = state({ pos: { x: 0, y: 3, z: 0 }, heading: -1.2 });
  assert.ok(sunkFollow(sea, s) > 0, 'the case really hits the water');
});

// ---- the cockpit shows the exact pose every frame (fix round 1, B2) ------------------

test('the cockpit shows exactly cameraPose every frame, rolling, pitching and turning hard', () => {
  /** @type {BaseVehicleState[]} */
  const frames = [];
  // In the air: 60° bank swings and 25° pitch swings each frame, so an eased camera would lag.
  for (let i = 0; i < 20; i++) {
    frames.push(state({ pos: { x: 10 * i, y: 400, z: 0 }, heading: 0.3 * i, pitch: (i % 2 ? 25 : -25) * DEG, bank: (i % 2 ? 60 : -60) * DEG }));
  }
  // On the runway: rotating for takeoff and back.
  for (let i = 0; i < 10; i++) {
    const z = -1000 + 5 * i;
    frames.push(state({ pos: { x: 0, y: WORLD.heightAt(0, z), z }, heading: 0, pitch: (i % 2 ? 12 : 0) * DEG, onGround: true }));
  }
  /** @type {ReturnType<typeof followCamera>['follow'] | null} */
  let follow = null;
  for (const [i, s] of frames.entries()) {
    const f = followCamera(follow, 'cockpit', s, AIRPLANE, WORLD, DT);
    follow = f.follow;
    assert.deepEqual(f.pose, cameraPose('cockpit', s, AIRPLANE, WORLD), `frame ${i}`);
  }
});

test('turning: the eased camera swings round with the vehicle (the easing is in its heading frame)', () => {
  // A steady left-hand turn high over the sea-level plain: 0.02 rad (1.15 degrees) a tick, 50 m/s.
  // The raw pose swings about 19.6 m (chase) / 17.8 m (side) x 0.02 = 0.39 / 0.36 m a tick round the vehicle
  // in the world, more than the 0.25 m a tick the easing allows, so an easing done in world axes would trail the pose. In the
  // vehicle's own frame the offset does not change, so the shown camera stays on the raw pose.
  for (const view of /** @type {CameraView[]} */ (['chase', 'side'])) {
    let s = state({ pos: { x: 0, y: 2000, z: 0 }, speed: 50 });
    let shown = followCamera(null, view, s, AIRPLANE, WORLD, DT);
    let worst = 0;
    for (let i = 0; i < 120; i++) {
      const heading = s.heading + 0.02;
      s = state({
        pos: { x: s.pos.x + Math.sin(heading) * (50 * DT), y: 2000, z: s.pos.z + Math.cos(heading) * (50 * DT) },
        heading, speed: 50,
      });
      shown = followCamera(shown.follow, view, s, AIRPLANE, WORLD, DT);
      worst = Math.max(worst, dist(shown.pose.pos, cameraPose(view, s, AIRPLANE, WORLD).pos));
    }
    assert.ok(worst < 0.001, `${view}: the shown camera trails the raw pose by up to ${worst.toFixed(2)} m in a turn`);
  }
});
