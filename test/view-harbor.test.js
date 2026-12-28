// Harbor world (#69, ship slice 3): water at the water level with waves (flat and tinted in the
// low tier), the harbor quay and berths, the cruise-ship mesh picked by the vehicle's modelId,
// and the four ship pads' landmark models. Built with the real vendored Three.js in Node, as
// in view-budget.test.js: no DOM and no WebGL are needed to count triangles or read geometry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { buildStage } = await import('../js/view/stage.js');
const { VEHICLE_MODELS, vehicleModel } = await import('../js/view/vehicle-models.js');
const { COCKPIT_EYE } = await import('../js/view/aircraft-mesh.js');
const { BRIDGE_EYE, buildShipMesh } = await import('../js/view/ship-mesh.js');
const { buildWater } = await import('../js/view/water.js');
const { buildHarbor } = await import('../js/view/harbor.js');
const { buildShipPadLandmarks } = await import('../js/view/landmark-models.js');
const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { TIERS } = await import('../js/view/quality.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR, HARBOR_SPAWN, WATER_LEVEL, WORLD, isWater } = await import('../js/world/terrain.js');
const { AIRPLANE } = await import('../js/vehicles/airplane/index.js');
const { SHIP } = await import('../js/vehicles/ship/index.js');
const { TUNING, hullPoints } = await import('../js/vehicles/ship/dynamics.js');

const SCENE_BUDGET = 60000;
const MODEL_BUDGET = 2000;

/**
 * Triangles drawn for an object tree: instanced meshes count once per drawn instance.
 * @param {import('three').Object3D} root
 * @returns {number}
 */
function triangles(root) {
  let n = 0;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const g = o.geometry;
    const perCopy = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    n += perCopy * (o instanceof THREE.InstancedMesh ? o.count : 1);
  });
  return n;
}

// ---- vehicle mesh by modelId -------------------------------------------------------

test('the view picks the vehicle mesh by modelId: airplane → aircraft, ship → cruise ship', () => {
  assert.equal(vehicleModel(AIRPLANE.modelId).build().name, 'aircraft');
  assert.equal(vehicleModel(AIRPLANE.modelId).eye, COCKPIT_EYE);
  assert.equal(vehicleModel(SHIP.modelId).build().name, 'ship');
  assert.equal(vehicleModel(SHIP.modelId).eye, BRIDGE_EYE);
  assert.deepEqual(Object.keys(VEHICLE_MODELS).sort(), ['airplane', 'ship']);
});

test('an unknown modelId is an error, not a silent airplane', () => {
  assert.throws(() => vehicleModel('rocket'), /rocket/);
});

test('the stage carries the mesh for its modelId (the ship no longer renders as the airplane)', () => {
  assert.equal(buildStage(WORLD, 'ship').vehicle.name, 'ship');
  assert.equal(buildStage(WORLD, 'airplane').vehicle.name, 'aircraft');
});

// ---- cruise-ship mesh ------------------------------------------------------------

test(`cruise ship: hull matches the dynamics (${2 * TUNING.halfLength} m × ${2 * TUNING.halfBeam} m), bow along -z, waterline at y = 0, ≤ ${MODEL_BUDGET} triangles`, () => {
  const ship = buildShipMesh();
  const tris = triangles(ship);
  assert.ok(tris > 0 && tris <= MODEL_BUDGET, `${tris} triangles`);
  const box = new THREE.Box3().setFromObject(ship);
  const size = box.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.z - 2 * TUNING.halfLength) <= 2, `length ${size.z.toFixed(1)} m`);
  assert.ok(Math.abs(size.x - 2 * TUNING.halfBeam) <= 2, `beam ${size.x.toFixed(1)} m`);
  assert.ok(box.min.y < 0 && box.min.y > -8, `keel ${box.min.y.toFixed(1)} m under the waterline`);
  assert.ok(box.max.y > 15, `superstructure ${box.max.y.toFixed(1)} m tall: reads as a cruise ship`);
  // The bow is the pointed end: the hull's width near the front is less than amidships.
  // Half-width at the waterline at local z: a ray from starboard toward the centreline.
  /** @type {(z: number) => number} */
  const halfWidthAt = (z) => {
    const hit = new THREE.Raycaster(new THREE.Vector3(50, 0, z), new THREE.Vector3(-1, 0, 0)).intersectObject(ship, true)[0];
    return hit ? hit.point.x : 0;
  };
  assert.ok(Math.abs(halfWidthAt(0) - TUNING.halfBeam) < 0.5, `amidships half-width ${halfWidthAt(0).toFixed(1)} m`);
  assert.ok(halfWidthAt(-TUNING.halfLength + 3) < 0.5 * TUNING.halfBeam, 'pointed bow at -z');
  assert.ok(halfWidthAt(TUNING.halfLength - 3) > 0.9 * TUNING.halfBeam, 'square stern at +z');
});

test('bridge eye: above the decks and forward of amidships, looking over the bow', () => {
  assert.ok(BRIDGE_EYE.y > 10, `eye at ${BRIDGE_EYE.y} m`);
  assert.ok(BRIDGE_EYE.z < 0 && BRIDGE_EYE.z > -TUNING.halfLength, `eye at z = ${BRIDGE_EYE.z} m`);
});

// ---- water ------------------------------------------------------------------------

test('water: one flat plane at WATER_LEVEL covering the world and the sea beyond it', () => {
  const water = buildWater(WORLD);
  const mesh = water.object;
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  assert.ok(Math.abs(box.min.y - WATER_LEVEL) < 1e-6 && Math.abs(box.max.y - WATER_LEVEL) < 1e-6, `y ${box.min.y}..${box.max.y}`);
  for (const v of [box.min.x, box.min.z]) assert.ok(v <= -2 * WORLD.halfSize, `${v}`);
  for (const v of [box.max.x, box.max.z]) assert.ok(v >= 2 * WORLD.halfSize, `${v}`);
});

test('water: waves in the high tier, a flat tinted plane in the low tier; both tiers set from TIERS', () => {
  assert.equal(TIERS.high.waves, true);
  assert.equal(TIERS.low.waves, false);
  const water = buildWater(WORLD);
  /** @type {() => import('three').Material} */
  const material = () => {
    const m = water.object.material;
    assert.ok(!Array.isArray(m));
    return m;
  };
  water.setWaves(true);
  const wavy = material();
  assert.equal(wavy.userData.waves, true);
  water.setWaves(false);
  const flat = material();
  assert.notEqual(flat, wavy);
  assert.equal(flat.userData.waves, false);
  assert.equal(flat.onBeforeCompile, THREE.Material.prototype.onBeforeCompile, 'the flat plane has no custom shader');
  assert.ok(flat instanceof THREE.MeshLambertMaterial && flat.color.getHex() !== 0xffffff, 'tinted');
  // update runs without a renderer and moves the wave clock
  water.setWaves(true);
  water.update(12.5, new THREE.Vector3(-10200, 10, 5500));
});

// The drawn waterline is where the terrain mesh, interpolated between its 187.5 m cells,
// dips under the water plane; the ship's shore is where heightAt dips under WATER_LEVEL.
// Along the harbor coast the two must agree, or the ship would bump an invisible shore.
const terrain = buildTerrainMesh(WORLD);
terrain.updateMatrixWorld(true);
const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
/**
 * The drawn terrain height at sim (x, z).
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function drawnHeight(x, z) {
  ray.set(new THREE.Vector3(x, 1000, -z), DOWN);
  const hit = ray.intersectObject(terrain, false)[0];
  assert.ok(hit, `terrain under (${x}, ${z})`);
  return hit.point.y;
}
/**
 * Bisects for the x where `wet(x)` flips, west (wet) to east (dry).
 * @param {(x: number) => boolean} wet
 * @returns {number}
 */
function shoreX(wet) {
  let lo = -10600;
  let hi = -9800;
  assert.ok(wet(lo) && !wet(hi));
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (wet(m)) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

test('the drawn waterline matches isWater along the harbor coast (within 25 m)', () => {
  for (let z = -6500; z <= -4500; z += 100) {
    const truth = shoreX((x) => isWater(x, z));
    const drawn = shoreX((x) => drawnHeight(x, z) < WATER_LEVEL);
    assert.ok(Math.abs(drawn - truth) <= 25, `z=${z}: drawn ${drawn.toFixed(1)} vs isWater ${truth.toFixed(1)}`);
  }
});

test('a ship moored at each dock, and at the harbor spawn, floats on drawn water', () => {
  const spots = [
    ...SHIP_PADS.map((p) => ({ name: p.landmarkId, x: p.dockPos.x, z: p.dockPos.z, h: p.dockHeading })),
    { name: 'harbor spawn', x: HARBOR_SPAWN.pos.x, z: HARBOR_SPAWN.pos.z, h: HARBOR_SPAWN.heading },
  ];
  for (const s of spots) {
    for (const [x, z] of hullPoints(s.x, s.z, s.h)) {
      assert.ok(drawnHeight(x, z) < WATER_LEVEL, `${s.name}: drawn ground under (${x.toFixed(0)}, ${z.toFixed(0)}) is under water`);
    }
  }
});

// ---- harbor -----------------------------------------------------------------------

test('harbor: a quay at HARBOR.quay and one berth per ship pad, all on land (nothing in the ship lane)', () => {
  const harbor = buildHarbor(HARBOR, SHIP_PADS);
  harbor.updateMatrixWorld(true);
  assert.ok(harbor.getObjectByName('quay'), 'main quay');
  for (const p of SHIP_PADS) assert.ok(harbor.getObjectByName(`berth-${p.landmarkId}`), `berth for ${p.landmarkId}`);
  const box = new THREE.Box3().setFromObject(harbor);
  assert.ok(box.min.x >= HARBOR.quay.x - 0.5, `west edge ${box.min.x.toFixed(1)} at the waterline (${HARBOR.quay.x})`);
  const quay = /** @type {import('three').Object3D} */ (harbor.getObjectByName('quay'));
  const qb = new THREE.Box3().setFromObject(quay);
  assert.ok(qb.min.z <= -HARBOR.quay.z && qb.max.z >= -HARBOR.quay.z, 'the quay spans the harbor z (north is -z)');
  for (const p of SHIP_PADS) {
    const b = new THREE.Box3().setFromObject(/** @type {import('three').Object3D} */ (harbor.getObjectByName(`berth-${p.landmarkId}`)));
    assert.ok(b.min.z <= -p.dockPos.z && b.max.z >= -p.dockPos.z, `${p.landmarkId}: berth beside its dock`);
  }
  assert.ok(triangles(harbor) <= 3000, `${triangles(harbor)} triangles`);
});

// ---- ship pads' landmark models -------------------------------------------------------

test('ship pads: the coastal four models stand on their ship pads, in three.js axes (north is -z)', () => {
  const group = buildShipPadLandmarks(SHIP_PADS, WORLD);
  assert.equal(group.children.length, SHIP_PADS.length);
  for (const p of SHIP_PADS) {
    const node = group.getObjectByName(`shippad-${p.landmarkId}`);
    assert.ok(node, `${p.landmarkId} placed`);
    assert.deepEqual([node.position.x, node.position.y, node.position.z], [p.pos.x, WORLD.heightAt(p.pos.x, p.pos.z), -p.pos.z]);
    assert.ok(node.getObjectByName(`model-${p.landmarkId}`), `${p.landmarkId}: the same model builder`);
  }
});

test('the harbor and the ship pads are in the ship stage only; water is in both', () => {
  const ship = buildStage(WORLD, 'ship');
  const plane = buildStage(WORLD, 'airplane');
  const names = (/** @type {readonly import('three').Object3D[]} */ objs) => objs.map((o) => o.name);
  assert.ok(names(ship.objects).includes('harbor') && names(ship.objects).includes('ship-pads'));
  assert.ok(!names(plane.objects).includes('harbor') && !names(plane.objects).includes('ship-pads'));
  assert.ok(names(ship.objects).includes('water') && names(plane.objects).includes('water'));
});

// ---- scene budget, every vehicle and tier ------------------------------------------------

for (const modelId of ['airplane', 'ship']) {
  for (const tier of /** @type {const} */ (['high', 'low'])) {
    test(`scene budget (${modelId}, ${tier} tier): everything the stage draws ≤ ${SCENE_BUDGET} triangles`, () => {
      const stage = buildStage(WORLD, modelId);
      stage.setTier(tier);
      const total = stage.objects.reduce((n, o) => n + triangles(o), 0) + triangles(stage.vehicle);
      assert.ok(total <= SCENE_BUDGET, `${total} triangles`);
    });
  }
}
