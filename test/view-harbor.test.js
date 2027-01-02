// Harbor world (#69, ship slice 3): water at the water level with waves (flat in the low tier;
// since map look G4 #236 both tiers draw the terrain's ground map), the harbor quay and berths, the cruise-ship mesh picked by the vehicle's modelId,
// and the four ship pads' landmark models. Built with the real vendored Three.js in Node, as
// in view-budget.test.js: no DOM and no WebGL are needed to count triangles or read geometry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { drawnHeightOf } from './support/drawn-height.js';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { buildStage } = await import('../js/view/stage.js');
const { VEHICLE_MODELS, vehicleModel } = await import('../js/view/vehicle-models.js');
const { COCKPIT_EYE } = await import('../js/view/aircraft-mesh.js');
const { BRIDGE_EYE, buildShipMesh } = await import('../js/view/ship-mesh.js');
const { buildWater } = await import('../js/view/water.js');
/** A one-texel stand-in for the ground map the stage hands the water (map look G4). */
const MAP = new THREE.DataTexture(new Uint8Array([40, 130, 200, 0]), 1, 1);
const { buildHarbor } = await import('../js/view/harbor.js');
const { buildShipPadLandmarks } = await import('../js/view/landmark-models.js');
const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { TIERS } = await import('../js/view/quality.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR, HARBOR_SPAWN, WATER_LEVEL, WORLD, distanceToShore, isWater } = await import('../js/world/terrain.js');
const { AIRPLANE } = await import('../js/vehicles/airplane/index.js');
const { SHIP } = await import('../js/vehicles/ship/index.js');
const { REGISTRY } = await import('../js/vehicles/registry.js');
const { TUNING, hullPoints } = await import('../js/vehicles/ship/dynamics.js');
const { hullOf } = await import('./support/model-hulls.js');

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
  assert.deepEqual(Object.keys(VEHICLE_MODELS).sort(), ['a350-1000', 'a380', 'airplane', 'b747', 'container', 'ferry', 'prop', 'ship', 'tallship', 'tug']);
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

// ---- every ship model's mesh against its own hull (vehicle models, test strategy 6) ----------

/** Every ship model of the registry, the default first. */
const SHIP_MODEL_ENTRIES = REGISTRY.find((e) => e.id === 'ship')?.models ?? [];

test('the ship-model mesh loop covers the cruise ship, the ferry, the container ship, the tugboat and the tall ship', () => {
  assert.deepEqual(SHIP_MODEL_ENTRIES.map((m) => m.spec.id), ['ship', 'ferry', 'container', 'tug', 'tallship']);
});

for (const { spec } of SHIP_MODEL_ENTRIES) {
  // The hull sizes come from the literal fixture (test/support/model-hulls.js), not from the spec.
  const hull = hullOf(spec.id);
  test(`${spec.id}: the mesh's waterline box matches its hull (${2 * hull.halfLength} m × ${2 * hull.halfBeam} m, within 0.5 m), bow along -z, waterline at y = 0`, () => {
    const mesh = vehicleModel(spec.id).build();
    assert.equal(mesh.name, spec.id, 'the mesh is named after its model');
    const box = new THREE.Box3().setFromObject(mesh);
    assert.ok(Math.abs(box.min.z + hull.halfLength) <= 0.5, `bow at z = ${box.min.z.toFixed(2)} m`);
    assert.ok(Math.abs(box.max.z - hull.halfLength) <= 0.5, `stern at z = ${box.max.z.toFixed(2)} m`);
    assert.ok(Math.abs(box.max.x - hull.halfBeam) <= 0.5 && Math.abs(box.min.x + hull.halfBeam) <= 0.5, `beam ${box.min.x.toFixed(2)}..${box.max.x.toFixed(2)} m`);
    assert.ok(box.min.y < 0 && box.max.y > 0, `the waterline (y = 0) is inside the hull: keel ${box.min.y.toFixed(1)} m`);
    /** @type {(z: number, y?: number) => number} the hull's half-width at local z, by a ray from starboard */
    const halfWidthAt = (z, y = 0) => {
      const hit = new THREE.Raycaster(new THREE.Vector3(50, y, z), new THREE.Vector3(-1, 0, 0)).intersectObject(mesh, true)[0];
      return hit ? hit.point.x : 0;
    };
    assert.ok(Math.abs(halfWidthAt(0) - hull.halfBeam) < 0.5, `amidships half-width at the waterline ${halfWidthAt(0).toFixed(2)} m`);
    assert.ok(halfWidthAt(-hull.halfLength + 3) < 0.5 * hull.halfBeam, 'the bow at -z is the narrow end');
    assert.ok(halfWidthAt(hull.halfLength - 3) > 0.9 * hull.halfBeam, 'a square stern at +z');
  });
}

test('the ferry: a short, high-sided ferry, not a scaled cruise ship (keel under the water, sides well above it)', () => {
  const ferry = vehicleModel('ferry').build();
  const box = new THREE.Box3().setFromObject(ferry);
  assert.ok(box.min.y < 0 && box.min.y > -6, `keel ${box.min.y.toFixed(1)} m`);
  assert.ok(box.max.y > 10 && box.max.y < 25, `top ${box.max.y.toFixed(1)} m`);
  // High sides: amidships, the hull is full width 6 m above the waterline (a car deck inside).
  const hit = new THREE.Raycaster(new THREE.Vector3(50, 6, 0), new THREE.Vector3(-1, 0, 0)).intersectObject(ferry, true)[0];
  assert.ok(hit && Math.abs(hit.point.x - 8) < 0.5, `side at 6 m: ${hit?.point.x.toFixed(2)} m`);
  assert.equal(vehicleModel('ferry').harbor, true, 'the ferry stage has the harbor and the ship pads');
  assert.equal(buildStage(WORLD, 'ferry').vehicle.name, 'ferry');
});

/** Neutral colours a livery mesh may use besides its livery: deck greys, a black funnel top. */
const NEUTRALS = [0x222222, 0x8d99ae, 0xbfc5cc];

test('the ferry is painted in its livery: every material colour is a livery colour or a neutral grey, and each livery colour is used', () => {
  const spec = SHIP_MODEL_ENTRIES.find((m) => m.spec.id === 'ferry')?.spec;
  assert.ok(spec?.livery);
  const livery = Object.values(spec.livery.colors);
  /** @type {Set<number>} */
  const used = new Set();
  vehicleModel('ferry').build().traverse((o) => {
    const m = /** @type {import('three').Mesh} */ (o).material;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) used.add(/** @type {import('three').MeshLambertMaterial} */ (mat).color.getHex());
  });
  for (const c of used) assert.ok(livery.includes(c) || NEUTRALS.includes(c), `colour #${c.toString(16).padStart(6, '0')} is not in the livery`);
  for (const c of livery) assert.ok(used.has(c), `livery colour #${c.toString(16).padStart(6, '0')} is on the mesh`);
});

test('bridge eye: above the decks and forward of amidships, looking over the bow', () => {
  assert.ok(BRIDGE_EYE.y > 10, `eye at ${BRIDGE_EYE.y} m`);
  assert.ok(BRIDGE_EYE.z < 0 && BRIDGE_EYE.z > -TUNING.halfLength, `eye at z = ${BRIDGE_EYE.z} m`);
});

// ---- water ------------------------------------------------------------------------

test('water: one flat plane at WATER_LEVEL covering the world and the sea beyond it', () => {
  const water = buildWater(WORLD, MAP);
  const mesh = water.object;
  mesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(mesh);
  assert.ok(Math.abs(box.min.y - WATER_LEVEL) < 1e-6 && Math.abs(box.max.y - WATER_LEVEL) < 1e-6, `y ${box.min.y}..${box.max.y}`);
  for (const v of [box.min.x, box.min.z]) assert.ok(v <= -2 * WORLD.halfSize, `${v}`);
  for (const v of [box.max.x, box.max.z]) assert.ok(v >= 2 * WORLD.halfSize, `${v}`);
});

test('water: waves in the high tier, a flat plane drawing the ground map in the low tier; both tiers set from TIERS', () => {
  assert.equal(TIERS.high.waves, true);
  assert.equal(TIERS.low.waves, false);
  const water = buildWater(WORLD, MAP);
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
  assert.ok(flat instanceof THREE.MeshLambertMaterial && flat.map === MAP, 'draws the ground map it was given');
  // update runs without a renderer and moves the wave clock
  water.setWaves(true);
  water.update(12.5, new THREE.Vector3(-10200, 10, 5500));
});

// The drawn waterline is where the terrain mesh, interpolated between its vertices, dips under
// the water plane; the ship's shore is where heightAt dips under WATER_LEVEL. Wherever a ship
// can sail the two must agree, or the ship would bump an invisible shore or sail over sand.
const terrain = buildTerrainMesh(WORLD);
terrain.updateMatrixWorld(true);
const ray = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);
/**
 * The drawn terrain height at sim (x, z), by a ray down onto the mesh.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function raycastHeight(x, z) {
  ray.set(new THREE.Vector3(x, 1000, -z), DOWN);
  const hit = ray.intersectObject(terrain, false)[0];
  assert.ok(hit, `terrain under (${x}, ${z})`);
  return hit.point.y;
}

/**
 * The drawn terrain height at sim (x, z), read straight off the mesh's triangles through a
 * bucket grid (the shared test/support/drawn-height.js): the same surface the ray hits, fast
 * enough to probe the whole sea at 20 m. The next test checks it against a ray, for every
 * file that shares it.
 * @type {(x: number, z: number) => number}
 */
const drawnHeight = drawnHeightOf(terrain, WORLD.halfSize);

test('the triangle lookup reads the same drawn height as a ray down onto the mesh', () => {
  for (const [x, z] of /** @type {const} */ ([[-10080, -6580], [-10060, -3860], [-10180, 9700], [0, 0], [5123, -7777], [11000, 10500]])) {
    const [a, b] = [drawnHeight(x, z), raycastHeight(x, z)];
    assert.ok(Math.abs(a - b) < 1e-3, `(${x}, ${z}): ${a} vs ${b}`);
  }
});

// No cracks (#86): a coastal cell is drawn as smaller sub-cells, its neighbours as two triangles.
// Where the two meet, each side's own triangles must give the same height along the shared edge.
// The coastal/whole split is read off the mesh itself (a whole cell holds 2 triangles, a split
// one more), not from terrain-mesh.js. The 128-cell grid is the documented value, written here
// again rather than imported; a mesh on any other grid fails the triangle-count and edge-count
// checks below. The drawn height is taken per
// cell, from the triangles whose centroid lies in that cell, so a lookup that picks whichever
// triangle comes first cannot hide a gap.
test('coastal and whole terrain cells share a straight edge: the heights on it agree within 1 mm', () => {
  const pos = terrain.geometry.getAttribute('position');
  const H = WORLD.halfSize;
  const cells = 128; // the grid the mesh is documented to use: 2H / 128 per cell side
  const size = (2 * H) / cells;
  assert.ok(pos.count / 3 >= 2 * cells * cells, `the mesh has at least 2 triangles per cell of a ${cells}-cell grid (${pos.count / 3} triangles)`);
  /** @type {Map<number, Float64Array[]>} cell index -> triangles, each [x0,y0,z0,x1,y1,z1,x2,y2,z2] in three.js axes */
  const byCell = new Map();
  for (let t = 0; t < pos.count / 3; t++) {
    const v = new Float64Array(9);
    for (let k = 0; k < 3; k++) v.set([pos.getX(t * 3 + k), pos.getY(t * 3 + k), pos.getZ(t * 3 + k)], k * 3);
    const cx = ((v[0] ?? 0) + (v[3] ?? 0) + (v[6] ?? 0)) / 3;
    const cz = ((v[2] ?? 0) + (v[5] ?? 0) + (v[8] ?? 0)) / 3;
    const key = Math.floor((cx + H) / size) + cells * Math.floor((cz + H) / size);
    const list = byCell.get(key) ?? [];
    list.push(v);
    byCell.set(key, list);
  }
  /**
   * Height of the cell's own triangles at three.js (x, z), or NaN if none covers it.
   * @type {(key: number, x: number, z: number) => number}
   */
  const inCell = (key, x, z) => {
    for (const tri of byCell.get(key) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = /** @type {[number, number, number, number, number, number, number, number, number]} */ (Array.from(tri));
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= -1e-6 && l2 >= -1e-6 && l3 >= -1e-6) return l1 * ay + l2 * by + l3 * cy;
    }
    return NaN;
  };
  const POINTS = 16;
  let edges = 0;
  let worst = 0;
  for (let iy = 0; iy < cells; iy++) {
    for (let ix = 0; ix < cells; ix++) {
      const a = ix + cells * iy;
      const split = (byCell.get(a)?.length ?? 0) > 2;
      // The east and the south neighbour; the shared edge is x = const or z = const.
      for (const [dx, dz] of /** @type {const} */ ([[1, 0], [0, 1]])) {
        if (ix + dx >= cells || iy + dz >= cells) continue;
        const b = a + dx + cells * dz;
        if (split === ((byCell.get(b)?.length ?? 0) > 2)) continue;
        edges++;
        for (let i = 0; i <= POINTS; i++) {
          const f = i / POINTS;
          const x = dx ? -H + (ix + 1) * size : -H + (ix + f) * size;
          const z = dx ? -H + (iy + f) * size : -H + (iy + 1) * size;
          const [ha, hb] = [inCell(a, x, z), inCell(b, x, z)];
          assert.ok(Number.isFinite(ha) && Number.isFinite(hb), `cells ${a}/${b} cover the edge point (${x}, ${z})`);
          worst = Math.max(worst, Math.abs(ha - hb));
        }
      }
    }
  }
  assert.ok(edges >= 100, `the coast has coastal/whole shared edges to check (${edges})`);
  assert.ok(worst < 1e-3, `worst edge gap ${worst} m over ${edges} edges`);
});

/**
 * Bisects for the x where `wet(x)` flips, west (wet) to east (dry).
 * @param {(x: number) => boolean} wet
 * @returns {number}
 */
function shoreX(wet) {
  let lo = -11300;
  let hi = -9800;
  assert.ok(wet(lo) && !wet(hi));
  for (let i = 0; i < 16; i++) {
    const m = (lo + hi) / 2;
    if (wet(m)) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

/** How far the drawn waterline may sit from the isWater shore, in metres. */
const WATERLINE_TOLERANCE = 25;

test(`the drawn waterline matches isWater along the west coast, z -9000..-2000 (within ${WATERLINE_TOLERANCE} m)`, () => {
  for (let z = -9000; z <= -2000; z += 50) {
    const truth = shoreX((x) => isWater(x, z));
    const drawn = shoreX((x) => drawnHeight(x, z) < WATER_LEVEL);
    assert.ok(Math.abs(drawn - truth) <= WATERLINE_TOLERANCE, `z=${z}: drawn ${drawn.toFixed(1)} vs isWater ${truth.toFixed(1)}`);
  }
});

// Every sea sample a ship can reach: a flood fill over a 20 m grid covering the whole world
// square (beyond it there is no ground, only the water plane), from the harbor spawn through
// isWater samples. At each one the drawn ground must lie under the water plane, or the ship
// would sail over sand. The tolerance is the waterline's: within WATERLINE_TOLERANCE of the
// isWater shore the drawn ground may break the surface, by at most SHORE_LIP metres (1.45 m
// measured; the true ground itself rises up to 3.1 m within 25 m of the sea).
const SHORE_LIP = 1.5;

test(`every sea sample reachable from the harbor spawn is drawn under the water (${WATERLINE_TOLERANCE} m / ${SHORE_LIP} m at the shore)`, () => {
  const G = 20;
  const H = WORLD.halfSize;
  const n = Math.round((2 * H) / G) + 1;
  /** @type {(i: number) => number} */
  const at = (i) => -H + i * G;
  const seen = new Uint8Array(n * n);
  const start = Math.round((HARBOR_SPAWN.pos.x + H) / G) + n * Math.round((HARBOR_SPAWN.pos.z + H) / G);
  seen[start] = 1;
  const queue = [start];
  let reached = 0;
  /** @type {Array<readonly [number, number, number]>} */
  const above = [];
  while (queue.length > 0) {
    const c = /** @type {number} */ (queue.pop());
    const i = c % n;
    const j = (c - i) / n;
    reached++;
    const h = drawnHeight(at(i), at(j));
    if (h >= WATER_LEVEL) above.push([at(i), at(j), h]);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + /** @type {number} */ (di);
      const jj = j + /** @type {number} */ (dj);
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const k = ii + n * jj;
      if (seen[k] || !isWater(at(ii), at(jj))) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  assert.ok(reached > 200000, `the whole sea ring is reached (${reached} samples)`);
  const far = above.filter(([x, z]) => distanceToShore(x, z) > WATERLINE_TOLERANCE);
  const tall = above.filter(([, , h]) => h - WATER_LEVEL > SHORE_LIP);
  /** @type {(list: Array<readonly [number, number, number]>) => string} */
  const show = (list) => list.slice(0, 5).map(([x, z, h]) => `(${x}, ${z}) ${(h - WATER_LEVEL).toFixed(2)} m above the water`).join(', ');
  assert.equal(far.length, 0, `${above.length} of ${reached} reachable sea samples drawn at or above the water, ${far.length} of them more than ${WATERLINE_TOLERANCE} m from the shore: ${show(far)}`);
  assert.equal(tall.length, 0, `${tall.length} reachable sea samples drawn more than ${SHORE_LIP} m above the water: ${show(tall)}`);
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

// ---- scene budget, every model and tier ------------------------------------------------

/**
 * Every model id of every vehicle (vehicle models, M0), with its vehicle: the default models'
 * ids are their vehicles' ids, so their test names are the vehicles' names.
 */
const MODEL_IDS = REGISTRY.flatMap((e) => (e.models ?? []).map((m) => ({ modelId: m.spec.id, vehicle: e.id })));
/** Per-model mesh caps by vehicle kind (vehicle models design, component 6): literals. */
const MESH_CAP = /** @type {const} */ ({ airplane: 1200, ship: 2000 });

test('the budget loops run over every model id, the two defaults included', () => {
  assert.deepEqual(MODEL_IDS.map((m) => m.modelId).filter((id) => id === 'airplane' || id === 'ship'), ['airplane', 'ship']);
});

for (const { modelId, vehicle } of MODEL_IDS) {
  test(`${modelId}: the vehicle mesh is within the ${vehicle} cap (≤ ${MESH_CAP[/** @type {'airplane' | 'ship'} */ (vehicle)]} triangles)`, () => {
    const tris = triangles(vehicleModel(modelId).build());
    assert.ok(tris > 0 && tris <= MESH_CAP[/** @type {'airplane' | 'ship'} */ (vehicle)], `${tris} triangles`);
  });
}

for (const { modelId, vehicle } of MODEL_IDS) {
  for (const tier of /** @type {const} */ (['high', 'low'])) {
    test(`scene budget (${modelId}, ${tier} tier): everything the stage draws ≤ ${SCENE_BUDGET} triangles`, () => {
      const stage = buildStage(WORLD, modelId);
      stage.setTier(tier);
      // The airplane's worst frame is the approach, when the glide-path hoops are shown
      // (scene.js turns them on from frame.glidePath); the ship never lands, so its
      // corridor stays hidden and its worst case is the plain scene.
      stage.glidePath.visible = vehicle === 'airplane';
      const total = stage.objects.reduce((n, o) => n + triangles(o), 0) + triangles(stage.vehicle);
      assert.ok(total <= SCENE_BUDGET, `${total} triangles`);
    });
  }
}

// The hoops are 24 tori of 6 x 16 segments = 192 triangles each = 4,608; the figure is
// written out here, not read back from the geometry, so a change to the hoops must be seen.
test('the airplane approach frame adds the 4,608 glide-path hoop triangles to the budget count', () => {
  for (const tier of /** @type {const} */ (['high', 'low'])) {
    const stage = buildStage(WORLD, 'airplane');
    stage.setTier(tier);
    const count = () => stage.objects.reduce((n, o) => n + triangles(o), 0) + triangles(stage.vehicle);
    stage.glidePath.visible = false;
    const cruise = count();
    stage.glidePath.visible = true;
    assert.equal(count() - cruise, 4608, `${tier}: hoops counted when shown`);
  }
});
