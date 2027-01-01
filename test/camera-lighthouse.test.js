// The ship's outside cameras and the harbor lighthouse (#161, owner decision of 2027-01-01):
// when the tower would come between the ship and the chase or side camera, the camera pulls in
// towards the ship until the tower is behind it, then slides back; it never shows the inside of
// the tower. The tower is written here as literals, as js/view/harbor.js draws it, and the last
// test compares both the drawing and the core's numbers with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { hullOf, modelHullAfloat } from './support/model-hulls.js';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { cameraPose, cameraOffsetsOf, toLocal } = await import('../js/core/camera.js');
const { followCamera } = await import('../js/core/camera-follow.js');
const { DT } = await import('../js/core/clock.js');
const { AIRPLANE } = await import('../js/vehicles/airplane/index.js');
const { REGISTRY } = await import('../js/vehicles/registry.js');
const { buildHarbor } = await import('../js/view/harbor.js');
const { LIGHTHOUSE } = await import('../js/world/lighthouse.js');
const { HARBOR, WATER_LEVEL, WORLD } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').CameraPose} CameraPose */
/** @typedef {import('../types/contracts.js').Vec3} Vec3 */

const DEG = Math.PI / 180;
const SHORE_X = -10048.5;
/** The drawn tower: 5 to 11 m inland of the waterline, 6 m square, 150 m south of the quay's middle. */
const TOWER = { x0: SHORE_X + 5, x1: SHORE_X + 11, z0: -5653, z1: -5647 };
const OUTSIDE_VIEWS = /** @type {const} */ (['chase', 'side']);
const SHIPS = (REGISTRY.find((e) => e.id === 'ship')?.models ?? []).map((m) => m.module);
/** A vehicle with these offsets and no id: the plain orbit, which knows no lighthouse. @param {{ cameraOffsets?: import('../types/contracts.js').CameraOffsets }} mod */
const plainOf = (mod) => ({ cameraOffsets: cameraOffsetsOf(mod) });

/** @param {number} x @param {number} z @param {number} heading @returns {BaseVehicleState} */
const ship = (x, z, heading) => ({ pos: { x, y: WATER_LEVEL, z }, heading, pitch: 0, bank: 0, speed: 0, onGround: true, tick: 0 });
/** @param {Vec3} a @param {Vec3} b */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * Whether the line from a to b crosses the tower grown by `margin` m, on the map (slab method);
 * a point (a = b) is inside it or not.
 * @param {Vec3} a @param {Vec3} b @param {number} margin
 */
function crossesTower(a, b, margin) {
  let t0 = 0;
  let t1 = 1;
  for (const [p, q, lo, hi] of /** @type {[number, number, number, number][]} */ ([[a.x, b.x, TOWER.x0 - margin, TOWER.x1 + margin], [a.z, b.z, TOWER.z0 - margin, TOWER.z1 + margin]])) {
    if (Math.abs(q - p) < 1e-12) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const u = (lo - p) / (q - p);
    const v = (hi - p) / (q - p);
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}

/** The camera is not in or within 1 m of the tower, and sees the ship with no tower in between. @param {CameraPose} p @param {string} label */
function assertClear(p, label) {
  assert.ok(!crossesTower(p.pos, p.pos, 1), `${label}: the camera is in or within 1 m of the lighthouse`);
  assert.ok(!crossesTower(p.pos, p.target, 0), `${label}: the lighthouse is between the camera and the ship`);
}

test('the sweep below runs over all five ship models', () => assert.equal(SHIPS.length, 5));

for (const mod of SHIPS) {
  for (const view of OUTSIDE_VIEWS) {
    test(`${mod.modelId} / ${view}: afloat anywhere near the lighthouse, the camera pulls in and never goes inside it`, () => {
      const hull = hullOf(mod.modelId);
      const offsets = cameraOffsetsOf(mod);
      let inTower = 0; // poses whose plain orbit spot is in or beside the tower: the bug
      let behindTower = 0; // poses whose plain orbit spot has the tower in between
      for (let off = 6; off <= 130; off += off < 40 ? 3 : 10) {
        for (let z = -5780; z <= -5520; z += 10) {
          for (let h = 0; h < 360; h += 5) {
            const s = ship(SHORE_X - off, z, h * DEG);
            if (!modelHullAfloat(WORLD, hull, s)) continue;
            const label = `${off} m off, z ${z}, heading ${h}`;
            const plain = cameraPose(view, s, plainOf(mod), WORLD);
            const p = cameraPose(view, s, mod, WORLD);
            assertClear(p, label);
            const pulled = dist(p.pos, plain.pos) > 1e-9;
            if (crossesTower(plain.pos, plain.pos, 1)) inTower++;
            if (crossesTower(plain.pos, plain.target, 0)) { behindTower++; assert.ok(pulled, `${label}: pulls in`); }
            if (!pulled) continue;
            // It pulls in towards the ship: on the same line to the same target, nearer.
            assert.deepEqual(p.target, plain.target);
            const whole = dist(plain.pos, plain.target);
            assert.ok(Math.abs(dist(plain.pos, p.pos) + dist(p.pos, p.target) - whole) < 1e-6, `${label}: stays on its line to the ship`);
            const l = toLocal(p.pos, s);
            const { min, max } = offsets.bounds;
            assert.ok(l.x < min.x || l.x > max.x || l.y < min.y || l.y > max.y || l.z < min.z || l.z > max.z, `${label}: the camera is inside the ship`);
          }
        }
      }
      assert.ok(inTower > 0, 'the sweep holds poses that used to be inside the tower');
      assert.ok(behindTower > 50, `the sweep holds poses with the tower in between (${behindTower})`);
    });
  }
}

/**
 * The shown camera, frame by frame along a course, checked clear of the tower at every one.
 * @param {typeof SHIPS[number]} mod @param {'chase' | 'side'} view
 * @param {(t: number) => BaseVehicleState} course the ship at t seconds
 * @param {number} seconds
 */
function follow(mod, view, course, seconds) {
  /** @type {ReturnType<typeof followCamera>['follow'] | null} */
  let carried = null;
  /** @type {number[]} */
  const away = [];
  let off = Infinity;
  for (let i = 0; i * DT <= seconds; i++) {
    const s = course(i * DT);
    assert.ok(modelHullAfloat(WORLD, hullOf(mod.modelId), s), `frame ${i}: the course stays afloat`);
    const f = followCamera(carried, view, s, mod, WORLD, DT);
    carried = f.follow;
    assertClear(f.pose, `frame ${i}`);
    away.push(dist(f.pose.pos, s.pos));
    off = dist(f.pose.pos, cameraPose(view, s, mod, WORLD).pos);
  }
  const steps = away.slice(1).map((d, i) => d - /** @type {number} */ (away[i]));
  return { nearest: Math.min(...away), end: away.at(-1) ?? 0, off, maxIn: -Math.min(...steps), maxOut: Math.max(...steps) };
}

for (const mod of SHIPS) {
  for (const { view, how, course, seconds } of /** @type {{ view: 'chase' | 'side'; how: string; course: (t: number) => BaseVehicleState; seconds: number }[]} */ ([
    // Bow south along the quay, 15 m off it at 16 m/s: the tower passes abeam.
    { view: 'side', how: 'sailing past', course: (t) => ship(SHORE_X - 15, -5450 - 16 * t, Math.PI), seconds: 30 },
    // A whole turn on the spot, 6 degrees a second, 45 m off: each camera sweeps over the tower.
    ...OUTSIDE_VIEWS.map((view) => ({ view, how: 'turning right', course: (/** @type {number} */ t) => ship(SHORE_X - 45, -5650, 6 * DEG * t), seconds: 65 })),
    ...OUTSIDE_VIEWS.map((view) => ({ view, how: 'turning left', course: (/** @type {number} */ t) => ship(SHORE_X - 45, -5650, -6 * DEG * t), seconds: 65 })),
  ])) {
    test(`${mod.modelId} / ${view}: ${how}, the shown camera pulls in, never enters the tower and slides back`, () => {
      const free = ship(SHORE_X - 2000, -5650, 0);
      const full = dist(cameraPose(view, free, mod, WORLD).pos, free.pos);
      const r = follow(mod, view, course, seconds);
      assert.ok(r.nearest < 0.8 * full, `it pulled in (nearest ${r.nearest.toFixed(1)} of ${full.toFixed(1)} m)`);
      assert.ok(Math.abs(r.end - full) < 0.01, `it slid all the way back (${r.end.toFixed(1)} of ${full.toFixed(1)} m)`);
      assert.ok(r.off < 1e-6, 'it settled on the exact pose');
      assert.ok(r.maxOut <= 0.35, `it slides back with no jump (${r.maxOut.toFixed(2)} m in a frame)`);
      // One cut would be 50 to 100 m; the closest pass takes about ten frames.
      assert.ok(r.maxIn <= 12, `it pulls in over several frames, not in one cut (${r.maxIn.toFixed(2)} m in a frame)`);
    });
  }
}

test('only the ship: the airplane\'s world draws no harbor, so its cameras do not dodge the tower', () => {
  // Low over the sea with the tower 10 m behind it, between the plane and its chase camera.
  const s = { ...ship(SHORE_X + 8, -5640, 0), pos: { x: SHORE_X + 8, y: 5, z: -5640 }, onGround: false };
  assert.deepEqual(cameraPose('chase', s, AIRPLANE, WORLD), cameraPose('chase', s, plainOf(AIRPLANE), WORLD));
});

test('the core\'s lighthouse is the drawn one', () => {
  const group = buildHarbor(HARBOR, []);
  group.updateMatrixWorld(true);
  // The tower's bands: every drawn box at the quay's south end that rises above the deck's edge strip (1.4 m).
  const drawn = new THREE.Box3();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const b = new THREE.Box3().setFromObject(o);
    if (-b.max.z < -5600 && -b.min.z < -5600 && b.max.y > 1.5) drawn.union(b);
  });
  const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ what) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a} against ${b}`);
  near(drawn.min.x, TOWER.x0, 'drawn west side');
  near(drawn.max.x, TOWER.x1, 'drawn east side');
  near(-drawn.max.z, TOWER.z0, 'drawn south side');
  near(-drawn.min.z, TOWER.z1, 'drawn north side');
  near(LIGHTHOUSE.x - LIGHTHOUSE.half, TOWER.x0, 'core west side');
  near(LIGHTHOUSE.x + LIGHTHOUSE.half, TOWER.x1, 'core east side');
  near(LIGHTHOUSE.z - LIGHTHOUSE.half, TOWER.z0, 'core south side');
  near(LIGHTHOUSE.z + LIGHTHOUSE.half, TOWER.z1, 'core north side');
});
