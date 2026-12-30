// Camera views slice A (#106, feature request #78): the pure camera-pose function and the
// per-vehicle camera offsets. Each view puts the vehicle in frame, the camera never goes below
// the terrain or the water plane and never inside the vehicle's mesh bounds (over a grid of
// poses: the harbor, the four ship docks, the airplane's runway and the hills), the same state
// gives the same pose, and the cockpit pose is today's camera (checked against the real
// vendored Three.js camera riding in the vehicle group, as js/view/scene.js builds it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const {
  DEFAULT_CAMERA_OFFSETS, VIEWS, cameraOffsetsOf, cameraPose, defaultView,
} = await import('../js/core/camera.js');
const { AIRPLANE } = await import('../js/vehicles/airplane/index.js');
const { SHIP } = await import('../js/vehicles/ship/index.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR_SPAWN, HOME_RUNWAY_START, RUNWAY, WATER_LEVEL, WORLD } = await import('../js/world/terrain.js');
const { COCKPIT_EYE, buildAircraftMesh } = await import('../js/view/aircraft-mesh.js');
const { BRIDGE_EYE, buildShipMesh } = await import('../js/view/ship-mesh.js');
const { vehicleModel } = await import('../js/view/vehicle-models.js');
const { REGISTRY } = await import('../js/vehicles/registry.js');
const { A350_1000 } = await import('../js/vehicles/airplane/models.js');
const { FERRY } = await import('../js/vehicles/ship/models.js');

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').CameraPose} CameraPose */
/** @typedef {import('../types/contracts.js').CameraOffsets} CameraOffsets */
/** @typedef {import('../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../types/contracts.js').Vec3} Vec3 */
/** @typedef {Pick<import('../types/contracts.js').VehicleModule, 'cameraOffsets'>} WithOffsets */

const DEG = Math.PI / 180;
/**
 * The clearance (m) the camera must keep above the ground and the water: a fixed number, not
 * the implementation's CAMERA_CLEARANCE, so lowering that constant turns these tests red. The
 * camera's near plane is 0.3 m.
 */
const MIN_CLEARANCE_M = 1;
/**
 * Every corner of the vehicle stays within this angle of an outside view's axis: the camera's
 * vertical field of view is 60°. Fixed here, not read from the implementation.
 */
const FRAME_HALF_ANGLE_LIMIT_DEG = 28;

/**
 * @param {Partial<BaseVehicleState> & { pos: Vec3 }} s
 * @returns {BaseVehicleState}
 */
function state(s) {
  return { heading: 0, pitch: 0, bank: 0, speed: 0, onGround: false, tick: 0, ...s };
}

/** @param {Vec3} a @param {Vec3} b */
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
/** @param {Vec3} a @param {Vec3} b */
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
/** @param {Vec3} a */
const len = (a) => Math.hypot(a.x, a.y, a.z);
/** @param {Vec3} a @param {Vec3} b */
const angleDeg = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b) / (len(a) * len(b))))) / DEG;

/**
 * The eight corners of a vehicle's local bounds, in the world (sim axes).
 * @param {BaseVehicleState} s
 * @param {CameraOffsets} o
 * @returns {Vec3[]}
 */
function cornersInWorld(s, o) {
  const { min, max } = o.bounds;
  /** @type {Vec3[]} */
  const out = [];
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    // The local frame is the mesh's: x right, y up, nose along -z. Rotate as three.js does
    // (Euler YXZ: -heading, pitch, -bank) and flip z back to the sim's north.
    const g = new THREE.Object3D();
    g.rotation.order = 'YXZ';
    g.rotation.set(s.pitch, -s.heading, -s.bank);
    g.position.set(s.pos.x, s.pos.y, -s.pos.z);
    g.updateMatrixWorld();
    const v = new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
    out.push({ x: v.x, y: v.y, z: -v.z });
  }
  return out;
}

/**
 * A world point (sim axes) in the vehicle's local frame, worked out with three.js (the vehicle
 * group as scene.js builds it), not with the implementation's own helper.
 * @param {Vec3} p
 * @param {BaseVehicleState} s
 * @returns {Vec3}
 */
function worldToVehicle(p, s) {
  const g = new THREE.Object3D();
  g.rotation.order = 'YXZ';
  g.rotation.set(s.pitch, -s.heading, -s.bank);
  g.position.set(s.pos.x, s.pos.y, -s.pos.z);
  g.updateMatrixWorld();
  const v = g.worldToLocal(new THREE.Vector3(p.x, p.y, -p.z));
  return { x: v.x, y: v.y, z: v.z };
}

/**
 * The distance from the local origin to the bounds' farthest corner.
 * @param {CameraOffsets['bounds']} b
 */
function farthestCorner(b) {
  let r = 0;
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
    r = Math.max(r, Math.hypot(x, y, z));
  }
  return r;
}

// ---- the poses the grid runs over ------------------------------------------------

/** @type {Array<{ label: string; s: BaseVehicleState }>} */
const PLANE_POSES = [];
// On the runway: every 200 m along it, both directions, level and in the takeoff rotation.
for (let along = 0; along <= RUNWAY.length; along += 200) {
  for (const heading of [0, Math.PI]) {
    for (const pitch of [0, 10 * DEG]) {
      const z = -RUNWAY.length / 2 + along;
      PLANE_POSES.push({ label: `runway along ${along} hdg ${heading.toFixed(2)} pitch ${pitch.toFixed(2)}`,
        s: state({ pos: { x: 0, y: WORLD.heightAt(0, z), z }, heading, pitch, onGround: true }) });
    }
  }
}
PLANE_POSES.push({ label: 'home runway start', s: state({ pos: HOME_RUNWAY_START.pos, heading: HOME_RUNWAY_START.heading, onGround: true }) });
// Airborne over the hills, the coast and the sea: low and higher, turning, climbing, diving.
for (let x = -10500; x <= 10500; x += 3000) {
  for (let z = -10500; z <= 10500; z += 3000) {
    const floor = Math.max(WORLD.heightAt(x, z), WATER_LEVEL);
    for (const agl of [12, 80]) {
      for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        for (const [pitch, bank] of /** @type {Array<[number, number]>} */ ([[0, 0], [15 * DEG, -30 * DEG], [-15 * DEG, 30 * DEG]])) {
          PLANE_POSES.push({ label: `air (${x}, ${z}) agl ${agl} hdg ${heading.toFixed(2)} p ${pitch.toFixed(2)} b ${bank.toFixed(2)}`,
            s: state({ pos: { x, y: floor + agl, z }, heading, pitch, bank, speed: 40 }) });
        }
      }
    }
  }
}
// The hills themselves: low over the steepest slopes found on a 250 m scan, facing up and down hill.
{
  /** @type {Array<{ x: number; z: number; slope: number; up: number }>} */
  const slopes = [];
  for (let x = -9500; x <= 9500; x += 250) {
    for (let z = -9500; z <= 9500; z += 250) {
      const gx = (WORLD.heightAt(x + 5, z) - WORLD.heightAt(x - 5, z)) / 10;
      const gz = (WORLD.heightAt(x, z + 5) - WORLD.heightAt(x, z - 5)) / 10;
      slopes.push({ x, z, slope: Math.hypot(gx, gz), up: Math.atan2(gx, gz) });
    }
  }
  slopes.sort((a, b) => b.slope - a.slope);
  for (const p of slopes.slice(0, 12)) {
    for (const heading of [p.up, p.up + Math.PI, p.up + Math.PI / 2, p.up - Math.PI / 2]) {
      for (const agl of [4, 12]) { // 4 m: low enough that the outside cameras must climb over the slope
        PLANE_POSES.push({ label: `hill slope ${p.slope.toFixed(2)} at (${p.x}, ${p.z}) agl ${agl} hdg ${heading.toFixed(2)}`,
          s: state({ pos: { x: p.x, y: WORLD.heightAt(p.x, p.z) + agl, z: p.z }, heading, pitch: -10 * DEG, speed: 40 }) });
      }
    }
  }
}

/** @type {Array<{ label: string; s: BaseVehicleState }>} */
const SHIP_POSES = [];
const BOB = [[0, 0, 0], [0.3, 1 * DEG, 1.5 * DEG], [-0.3, -1 * DEG, -1.5 * DEG]];
for (const [dy, pitch, bank] of BOB) {
  SHIP_POSES.push({ label: `harbor spawn bob ${dy}`,
    s: state({ pos: { ...HARBOR_SPAWN.pos, y: HARBOR_SPAWN.pos.y + /** @type {number} */ (dy) }, heading: HARBOR_SPAWN.heading,
      pitch: /** @type {number} */ (pitch), bank: /** @type {number} */ (bank), onGround: true }) });
  for (const pad of SHIP_PADS) {
    for (const heading of [pad.dockHeading, pad.dockHeading + Math.PI]) {
      SHIP_POSES.push({ label: `dock ${pad.landmarkId} hdg ${heading.toFixed(2)} bob ${dy}`,
        s: state({ pos: { ...pad.dockPos, y: pad.dockPos.y + /** @type {number} */ (dy) }, heading,
          pitch: /** @type {number} */ (pitch), bank: /** @type {number} */ (bank), onGround: true }) });
    }
  }
}
// Around the harbor: the quay's approaches in every direction.
for (let dx = -600; dx <= 0; dx += 150) {
  for (let dz = -900; dz <= 900; dz += 300) {
    const x = HARBOR_SPAWN.pos.x + dx;
    const z = HARBOR_SPAWN.pos.z + dz;
    if (!WORLD.isWater(x, z)) continue;
    for (let k = 0; k < 8; k++) {
      SHIP_POSES.push({ label: `harbor (${x}, ${z}) hdg ${k * 45}°`,
        s: state({ pos: { x, y: WATER_LEVEL, z }, heading: k * 45 * DEG, speed: 8, onGround: true }) });
    }
  }
}
// Open sea round the world's coast.
for (let x = -11500; x <= 11500; x += 2300) {
  for (const z of [-11500, 11500]) {
    for (const [px, pz] of [[x, z], [z, x]]) {
      if (!WORLD.isWater(/** @type {number} */ (px), /** @type {number} */ (pz))) continue;
      SHIP_POSES.push({ label: `sea (${px}, ${pz})`,
        s: state({ pos: { x: /** @type {number} */ (px), y: WATER_LEVEL, z: /** @type {number} */ (pz) }, heading: 1, speed: 12, onGround: true }) });
    }
  }
}

/**
 * Every model of every vehicle (vehicle models, M0): its module, its vehicle's grid of poses. The
 * default models' ids are their vehicles' ids, so their test names are the vehicles' names.
 * @type {Array<{ id: string; vehicle: 'airplane' | 'ship'; mod: WithOffsets; poses: typeof PLANE_POSES }>}
 */
const VEHICLES = REGISTRY.flatMap((e) => (e.models ?? []).map((m) => {
  const vehicle = /** @type {'airplane' | 'ship'} */ (e.id);
  return { id: m.spec.id, vehicle, mod: m.module, poses: vehicle === 'ship' ? SHIP_POSES : PLANE_POSES };
}));

test('the camera grid runs over every model, the two defaults first', () => {
  assert.deepEqual(VEHICLES.filter((v) => v.id === v.vehicle).map((v) => v.mod), [AIRPLANE, SHIP]);
});

/** The distance band (metres from the vehicle's origin) every outside view stays in, per vehicle. */
const BAND = /** @type {const} */ ({ airplane: { min: 10, max: 120 }, ship: { min: 60, max: 400 } });

// ---- the list of views and the default view ----------------------------------------

test('VIEWS is the button order: cockpit, chase, side, top-down', () => {
  assert.deepEqual([...VIEWS], ['cockpit', 'chase', 'side', 'top-down']);
});

test('default view (#108 decision): cockpit for the airplane, chase for the ship', () => {
  assert.equal(defaultView('airplane'), 'cockpit');
  assert.equal(defaultView('ship'), 'chase');
  assert.equal(defaultView('rocket'), 'cockpit', 'a vehicle with no decision yet starts in the cockpit');
});

// ---- offsets live next to modelId, and the view reads today's eye from there ------------

test('each vehicle declares its camera offsets next to its modelId; the view reads the eye from them', () => {
  assert.ok(AIRPLANE.cameraOffsets, 'airplane declares cameraOffsets');
  assert.ok(SHIP.cameraOffsets, 'ship declares cameraOffsets');
  assert.equal(COCKPIT_EYE, AIRPLANE.cameraOffsets.cockpit, 'one shared place for the airplane eye');
  assert.equal(BRIDGE_EYE, SHIP.cameraOffsets.cockpit, 'one shared place for the bridge eye');
  assert.equal(vehicleModel(AIRPLANE.modelId).eye, AIRPLANE.cameraOffsets.cockpit);
  assert.equal(vehicleModel(SHIP.modelId).eye, SHIP.cameraOffsets.cockpit);
  // Today's values, unchanged: this slice draws nothing new.
  assert.deepEqual({ ...COCKPIT_EYE }, { x: 0, y: 2.5, z: -2.6 });
  assert.deepEqual({ ...BRIDGE_EYE }, { x: 0, y: 17.5, z: -11.5 });
});

test('the A350-1000 cockpit eye and the ferry bridge eye are pinned by literals (#197)', () => {
  // Literals, not read back from the specs: moving either eye (say the A350's to the tail) turns this red.
  assert.deepEqual({ ...A350_1000.camera.cockpit }, { x: 0, y: 3.4, z: -6.4 });
  assert.deepEqual({ ...FERRY.camera.cockpit }, { x: 0, y: 15.5, z: -10 });
  assert.equal(vehicleModel('a350-1000').eye, A350_1000.camera.cockpit, 'the view draws from the same eye');
  assert.equal(vehicleModel('ferry').eye, FERRY.camera.cockpit, 'the view draws from the same eye');
});

test('the declared mesh bounds contain the mesh the view draws', () => {
  assert.equal(vehicleModel('airplane').build, buildAircraftMesh);
  assert.equal(vehicleModel('ship').build, buildShipMesh);
  for (const { id, mod } of VEHICLES) {
    const o = mod.cameraOffsets;
    assert.ok(o, `${id}: offsets`);
    const box = new THREE.Box3().setFromObject(vehicleModel(id).build());
    const f32 = 1e-6; // the mesh's vertices are float32
    for (const axis of /** @type {const} */ (['x', 'y', 'z'])) {
      assert.ok(o.bounds.min[axis] <= box.min[axis] + f32, `${id}: bounds.min.${axis} ${o.bounds.min[axis]} ≤ mesh ${box.min[axis]}`);
      assert.ok(o.bounds.max[axis] >= box.max[axis] - f32, `${id}: bounds.max.${axis} ${o.bounds.max[axis]} ≥ mesh ${box.max[axis]}`);
    }
  }
});

test('a vehicle with no offsets block (the rocket, later) falls back to the defaults', () => {
  /** @type {WithOffsets} */
  const bare = {};
  assert.equal(cameraOffsetsOf(bare), DEFAULT_CAMERA_OFFSETS);
  assert.equal(cameraOffsetsOf(AIRPLANE), AIRPLANE.cameraOffsets);
  const s = state({ pos: HOME_RUNWAY_START.pos, onGround: true });
  for (const view of VIEWS) {
    assert.deepEqual(cameraPose(view, s, bare, WORLD), cameraPose(view, s, { cameraOffsets: DEFAULT_CAMERA_OFFSETS }, WORLD),
      `${view}: no offsets is the same as the defaults`);
  }
});

// ---- the cockpit is today's camera ------------------------------------------------

/**
 * Today's camera, built as js/view/scene.js builds it: a child of the vehicle group at the eye,
 * the group at (x, y, -z) with rotation (pitch, -heading, -bank) in YXZ order.
 * @param {BaseVehicleState} s
 * @param {Vec3} eye
 */
function todaysCamera(s, eye) {
  const vehicle = new THREE.Group();
  vehicle.rotation.order = 'YXZ';
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 30000);
  camera.position.set(eye.x, eye.y, eye.z);
  vehicle.add(camera);
  vehicle.position.set(s.pos.x, s.pos.y, -s.pos.z);
  vehicle.rotation.set(s.pitch, -s.heading, -s.bank);
  vehicle.updateMatrixWorld();
  return camera;
}

/**
 * The camera a pose gives, set up the way slice B will: position, up, lookAt(target).
 * @param {CameraPose} p
 */
function poseCamera(p) {
  const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 30000);
  camera.position.set(p.pos.x, p.pos.y, -p.pos.z);
  camera.up.set(p.up.x, p.up.y, -p.up.z);
  camera.lookAt(p.target.x, p.target.y, -p.target.z);
  camera.updateMatrixWorld();
  return camera;
}

test('the cockpit pose is exactly today\'s camera (airplane cockpit and ship bridge, every grid pose)', () => {
  for (const { id, mod, poses } of VEHICLES) {
    const eye = mod.cameraOffsets?.cockpit;
    assert.ok(eye, `${id}: cockpit eye`);
    for (const { label, s } of poses) {
      const want = todaysCamera(s, eye);
      const got = poseCamera(cameraPose('cockpit', s, mod, WORLD));
      const wp = want.getWorldPosition(new THREE.Vector3());
      const gp = got.getWorldPosition(new THREE.Vector3());
      assert.ok(wp.distanceTo(gp) < 1e-9, `${id} ${label}: position off by ${wp.distanceTo(gp)} m`);
      const wq = want.getWorldQuaternion(new THREE.Quaternion());
      const gq = got.getWorldQuaternion(new THREE.Quaternion());
      // Component-wise (q and -q are the same turn): angleTo's acos cannot resolve below ~3e-8 rad.
      const dq = Math.min(
        Math.hypot(wq.x - gq.x, wq.y - gq.y, wq.z - gq.z, wq.w - gq.w),
        Math.hypot(wq.x + gq.x, wq.y + gq.y, wq.z + gq.z, wq.w + gq.w),
      );
      assert.ok(dq < 1e-12, `${id} ${label}: orientation off by ${dq} (quaternion distance)`);
    }
  }
});

// ---- every view, every vehicle, the whole grid ------------------------------------

for (const { id, vehicle, mod, poses } of VEHICLES) {
  test(`${id}: the grid covers its places (${poses.length} poses)`, () => {
    if (vehicle === 'ship') {
      for (const pad of SHIP_PADS) assert.ok(poses.some((p) => p.label.startsWith(`dock ${pad.landmarkId}`)), `dock ${pad.landmarkId}`);
      assert.ok(poses.some((p) => p.label.startsWith('harbor spawn')), 'harbor spawn');
      assert.ok(poses.filter((p) => p.label.startsWith('harbor (')).length >= 40, 'around the harbor');
    } else {
      assert.ok(poses.some((p) => p.label.startsWith('runway')), 'runway');
      assert.ok(poses.filter((p) => p.label.startsWith('hill')).length >= 30, 'hill slopes');
      assert.ok(poses.some((p) => p.label.startsWith('air') && WORLD.heightAt(p.s.pos.x, p.s.pos.z) > 150), 'over high hills');
    }
  });

  for (const view of VIEWS) {
    test(`${id} / ${view}: above the ground and the water at every pose, deterministic, finite`, () => {
      for (const { label, s } of poses) {
        const p = cameraPose(view, s, mod, WORLD);
        assert.deepEqual(cameraPose(view, structuredClone(s), mod, WORLD), p, `${label}: same state, same pose`);
        for (const v of [p.pos, p.target, p.up]) {
          for (const n of [v.x, v.y, v.z]) assert.ok(Number.isFinite(n), `${label}: finite`);
        }
        const floor = Math.max(WORLD.heightAt(p.pos.x, p.pos.z), WATER_LEVEL) + MIN_CLEARANCE_M;
        assert.ok(p.pos.y >= floor - 1e-9, `${label}: camera y ${p.pos.y.toFixed(2)} below floor ${floor.toFixed(2)}`);
        assert.ok(Math.abs(len(p.up) - 1) < 1e-9, `${label}: up is a unit vector`);
        const fwd = sub(p.target, p.pos);
        assert.ok(len(fwd) > 0.1, `${label}: target is not the camera`);
        assert.ok(Math.abs(dot(fwd, p.up)) / len(fwd) < 0.99, `${label}: up is not along the view`);
      }
    });

    if (view === 'cockpit') continue; // the cockpit is inside the vehicle by design; it is today's camera (above)

    test(`${id} / ${view}: the vehicle is in frame, outside its mesh bounds, inside the distance band`, () => {
      const o = cameraOffsetsOf(mod);
      const band = BAND[vehicle];
      for (const { label, s } of poses) {
        const p = cameraPose(view, s, mod, WORLD);
        const fwd = sub(p.target, p.pos);
        // Looks at the vehicle: its origin is near the middle of the picture.
        assert.ok(angleDeg(fwd, sub(s.pos, p.pos)) <= 20, `${label}: looks at the vehicle (${angleDeg(fwd, sub(s.pos, p.pos)).toFixed(1)}°)`);
        // The whole vehicle inside the field of view (60° vertical; ≥ 60° horizontal on a landscape screen).
        for (const c of cornersInWorld(s, o)) {
          const a = angleDeg(fwd, sub(c, p.pos));
          assert.ok(a <= FRAME_HALF_ANGLE_LIMIT_DEG, `${label}: a corner of the vehicle is ${a.toFixed(1)}° off the view axis`);
        }
        // Not inside the mesh: the camera in the vehicle's frame is outside its bounds.
        const l = worldToVehicle(p.pos, s);
        const { min, max } = o.bounds;
        const inside = l.x > min.x && l.x < max.x && l.y > min.y && l.y < max.y && l.z > min.z && l.z < max.z;
        assert.ok(!inside, `${label}: camera inside the vehicle's bounds at local (${l.x.toFixed(1)}, ${l.y.toFixed(1)}, ${l.z.toFixed(1)})`);
        // Not a speck and not in the vehicle's face.
        const d = len(sub(p.pos, s.pos));
        assert.ok(d >= band.min && d <= band.max, `${label}: ${d.toFixed(1)} m from the vehicle, band ${band.min}..${band.max}`);
        assert.ok(d > farthestCorner(o.bounds), `${label}: farther than the bounds' radius`);
      }
    });
  }
}

test('chase puts the vehicle below the middle of the picture (behind and above)', () => {
  for (const { id, vehicle, mod } of VEHICLES) {
    const s = vehicle === 'ship'
      ? state({ pos: HARBOR_SPAWN.pos, heading: HARBOR_SPAWN.heading })
      : state({ pos: { x: 0, y: 300, z: 0 }, heading: 0.7 });
    const p = cameraPose('chase', s, mod, WORLD);
    const fwd = sub(p.target, p.pos);
    const toVehicle = sub(s.pos, p.pos);
    assert.ok(p.pos.y > s.pos.y, `${id}: above`);
    const nose = { x: Math.sin(s.heading), y: 0, z: Math.cos(s.heading) };
    assert.ok(dot(toVehicle, nose) > 0, `${id}: behind (the vehicle is ahead of the camera)`);
    const below = Math.asin(toVehicle.y / len(toVehicle)) - Math.asin(fwd.y / len(fwd));
    assert.ok(below < 0, `${id}: the vehicle is below the view axis (${(below / DEG).toFixed(1)}°)`);
  }
});

test('top-down looks straight down with the nose up the screen', () => {
  for (const { id, vehicle, mod } of VEHICLES) {
    const s = vehicle === 'ship'
      ? state({ pos: HARBOR_SPAWN.pos, heading: HARBOR_SPAWN.heading })
      : state({ pos: { x: 0, y: 300, z: 0 }, heading: 0.7 });
    const p = cameraPose('top-down', s, mod, WORLD);
    const fwd = sub(p.target, p.pos);
    assert.ok(angleDeg(fwd, { x: 0, y: -1, z: 0 }) < 1e-6, `${id}: straight down`);
    assert.ok(angleDeg(p.up, { x: Math.sin(s.heading), y: 0, z: Math.cos(s.heading) }) < 1e-6, `${id}: nose up the screen`);
  }
});

test('the side view looks across the beam, from the left', () => {
  for (const { id, mod } of VEHICLES) {
    const s = state({ pos: { x: 0, y: 300, z: 0 }, heading: 0 });
    const p = cameraPose('side', s, mod, WORLD);
    assert.ok(p.pos.x < s.pos.x - 0.8 * Math.abs(p.pos.z - s.pos.z), `${id}: west of a north-facing vehicle (its left)`);
  }
});

test('a camera that would sink into a hill rises over it, still looking at the vehicle', () => {
  // A plane skimming 3 m over flat ground with a wall of rising ground behind it.
  const wall = { ...WORLD, heightAt: (/** @type {number} */ x, /** @type {number} */ z) => (z < -5 ? 60 : 0) };
  const s = state({ pos: { x: 0, y: 3, z: 0 }, heading: 0 });
  const p = cameraPose('chase', s, AIRPLANE, wall);
  assert.ok(p.pos.y >= wall.heightAt(p.pos.x, p.pos.z) + MIN_CLEARANCE_M - 1e-9, `camera y ${p.pos.y}`);
  assert.ok(angleDeg(sub(p.target, p.pos), sub(s.pos, p.pos)) <= 20, 'still looks at the plane');
});

// ---- the three ways a low camera is kept off the ground and the water (#111) ----------
// Each has its own pose and its own literal numbers (not the implementation's constants), so
// turning off just one of them turns a test red.

/**
 * A world with level ground at `h` metres everywhere, on top of the real water plane.
 * @param {number} h
 */
const flatWorld = (h) => ({ ...WORLD, heightAt: () => h });

test('over deep water the camera stays 1 m above the water surface, though the sea floor is far below', () => {
  // A small low chase offset: 10 m out, 2° up puts the camera 0.35 m over the vehicle, which sits
  // on the water. The ground here is the -30 m sea floor, so only the water level can lift it.
  /** @type {WithOffsets} */
  const lowChase = { cameraOffsets: { ...DEFAULT_CAMERA_OFFSETS, chase: { distance: 10, azimuthDeg: 180, elevationDeg: 2, lookUp: 1 } } };
  const s = state({ pos: { x: 0, y: WATER_LEVEL, z: 0 }, heading: 0 });
  const p = cameraPose('chase', s, lowChase, flatWorld(-30));
  assert.ok(p.pos.y >= WATER_LEVEL + 1 - 1e-9, `camera y ${p.pos.y.toFixed(2)} is under ${WATER_LEVEL + 1} (1 m over the water)`);
  // It got there by climbing the sphere, so it is still 10 m from the vehicle.
  assert.ok(Math.abs(len(sub(p.pos, s.pos)) - 10) < 1e-9, `still 10 m away: ${len(sub(p.pos, s.pos))}`);
});

/** Literal offsets for the climb and lift tests: a 22 m chase at 12°, so tuning the defaults changes nothing here. */
/** @type {WithOffsets} */
const CHASE_22 = { cameraOffsets: { ...DEFAULT_CAMERA_OFFSETS, chase: { distance: 22, azimuthDeg: 180, elevationDeg: 12, lookUp: 4 } } };

test('a camera under the ground climbs its sphere: higher, the same distance, then looks at the vehicle', () => {
  // Level ground 10 m up; the airplane 3 m up, the default chase 22 m out at 12° (7.6 m up) is under it.
  // At 22° (11.2 m up) it clears the ground by more than 1 m with no lift needed.
  const s = state({ pos: { x: 0, y: 3, z: 0 }, heading: 0 });
  const open = cameraPose('chase', s, CHASE_22, flatWorld(-100));
  const p = cameraPose('chase', s, CHASE_22, flatWorld(10));
  assert.ok(Math.abs(len(sub(open.pos, s.pos)) - 22) < 1e-9, 'unobstructed: 22 m out');
  assert.ok(p.pos.y > open.pos.y + 1, `higher than the unobstructed camera (${p.pos.y.toFixed(2)} vs ${open.pos.y.toFixed(2)})`);
  assert.ok(p.pos.y >= 11 - 1e-9, `at least 1 m over the 10 m ground: ${p.pos.y}`);
  // One 5° step (to 17°) is not enough; two (to 22°) is; a bigger step would overshoot this.
  assert.ok(p.pos.y < 3 + 22 * Math.sin(27 * DEG), `climbed in small steps, not past 27°: ${p.pos.y}`);
  assert.ok(Math.abs(len(sub(p.pos, s.pos)) - 22) < 1e-9, `keeps its 22 m distance: ${len(sub(p.pos, s.pos))}`);
  assert.ok(angleDeg(sub(p.target, p.pos), sub(s.pos, p.pos)) <= 20, 'still looks at the vehicle');
});

test('when no climb is high enough the camera is lifted straight up, over the same spot', () => {
  // Level ground 100 m up and the airplane 0 m up: even at the 80° top of the climb the camera
  // (22 m * sin 80° = 21.7 m up) is far under it, so it is lifted to 101 m.
  const s = state({ pos: { x: 0, y: 0, z: 0 }, heading: 0 });
  const p = cameraPose('chase', s, CHASE_22, flatWorld(100));
  assert.ok(Math.abs(p.pos.y - 101) < 1e-9, `lifted to 1 m over the ground: ${p.pos.y}`);
  // The spot over the ground is the climb's top, 22 m * cos 80° = 3.82 m out, due behind (south).
  assert.ok(Math.abs(Math.hypot(p.pos.x, p.pos.z) - 22 * Math.cos(80 * DEG)) < 1e-9, `horizontal ${Math.hypot(p.pos.x, p.pos.z)}`);
  assert.ok(Math.abs(p.pos.x) < 1e-9 && p.pos.z < 0, 'straight behind the north-facing vehicle');
});

test('an unknown view throws, so a wiring mistake is loud and not an undefined pose', () => {
  const s = state({ pos: HOME_RUNWAY_START.pos, onGround: true });
  assert.throws(() => cameraPose(/** @type {any} */ ('sideways'), s, AIRPLANE, WORLD), /unknown camera view.*sideways/);
  assert.throws(() => cameraPose(/** @type {any} */ (undefined), s, AIRPLANE, WORLD), /unknown camera view/);
});
