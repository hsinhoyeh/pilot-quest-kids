// View budgets (design doc, Test strategy §9). These build the real scene geometry with
// the real vendored Three.js in Node: no DOM and no WebGL are needed to count triangles.
// The triangle budget is CI's proxy for frame rate; the device itself is checked after
// release (verification ticket), because no CI runner is a tablet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { LANDMARK_BUILDERS, buildLandmarkModel, buildLandmarks } = await import('../js/view/landmark-models.js');
const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { buildClouds } = await import('../js/view/sky.js');
const { TIERS, chooseTier, tierFlag } = await import('../js/view/quality.js');
const { LANDMARKS } = await import('../js/world/landmarks.js');
const { WORLD } = await import('../js/world/terrain.js');

const MODEL_BUDGET = 2000;
const SCENE_BUDGET = 60000;

/**
 * Triangles drawn for an object tree: instanced meshes count once per drawn instance.
 * @param {import('three').Object3D} root
 * @returns {number}
 */
function triangles(root) {
  let n = 0;
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry;
    const perCopy = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    n += perCopy * (o instanceof THREE.InstancedMesh ? o.count : 1);
  });
  return n;
}

/** @type {readonly import('../types/contracts.js').LandmarkId[]} */
const IDS = ['taipei101', 'eiffel', 'pyramids', 'liberty', 'fuji', 'greatwall', 'sydney', 'bigben'];

test('every LandmarkId has a model builder and an SVG icon', () => {
  assert.deepEqual(Object.keys(LANDMARK_BUILDERS).sort(), [...IDS].sort());
  for (const lm of LANDMARKS) {
    assert.ok(existsSync(new URL(`../${lm.icon}`, import.meta.url)), `${lm.id}: ${lm.icon} exists`);
  }
});

for (const id of IDS) {
  test(`landmark model ${id}: ≤ ${MODEL_BUDGET} triangles, stands on the ground, and is big enough to see`, () => {
    const model = buildLandmarkModel(id);
    const tris = triangles(model);
    assert.ok(tris > 0 && tris <= MODEL_BUDGET, `${id}: ${tris} triangles`);
    const box = new THREE.Box3().setFromObject(model);
    assert.ok(Math.abs(box.min.y) < 1, `${id}: base at y=${box.min.y.toFixed(2)}`);
    const size = box.getSize(new THREE.Vector3());
    assert.ok(Math.max(size.x, size.y, size.z) >= 80, `${id}: ${Math.max(size.x, size.y, size.z).toFixed(0)} m across`);
  });
}

test('landmarks are placed on their pads, in three.js axes (north is -z)', () => {
  const group = buildLandmarks(LANDMARKS, WORLD);
  assert.equal(group.children.length, LANDMARKS.length);
  for (const lm of LANDMARKS) {
    const node = group.getObjectByName(`landmark-${lm.id}`);
    assert.ok(node, `${lm.id} placed`);
    assert.deepEqual(
      [node.position.x, node.position.y, node.position.z],
      [lm.pos.x, WORLD.heightAt(lm.pos.x, lm.pos.z), -lm.pos.z],
    );
  }
});

for (const tier of /** @type {const} */ (['high', 'low'])) {
  test(`scene budget (${tier} tier): terrain + landmarks + clouds ≤ ${SCENE_BUDGET} triangles`, () => {
    const clouds = buildClouds(WORLD);
    clouds.count = TIERS[tier].clouds;
    const total = triangles(buildTerrainMesh(WORLD)) + triangles(buildLandmarks(LANDMARKS, WORLD)) + triangles(clouds);
    assert.ok(total <= SCENE_BUDGET, `${total} triangles`);
  });
}

test('quality tiers: low caps pixel ratio at 1, halves the clouds and brings the fog closer', () => {
  assert.equal(TIERS.low.maxPixelRatio, 1);
  assert.equal(TIERS.low.clouds * 2, TIERS.high.clouds);
  assert.ok(TIERS.high.clouds >= 30, `about 30 clouds in high (${TIERS.high.clouds})`);
  assert.ok(TIERS.low.fogFar < TIERS.high.fogFar);
  assert.ok(buildClouds(WORLD).count >= TIERS.high.clouds, 'cloud mesh holds the high count');
});

const TIER_CASES = [
  { name: 'a 20 ms median → high', frames: Array(90).fill(20), tier: 'high' },
  { name: 'a 16.7 ms median → high', frames: Array(180).fill(16.7), tier: 'high' },
  { name: 'a 40 ms median → low', frames: Array(75).fill(40), tier: 'low' },
  { name: 'a 34 ms median → low', frames: Array(88).fill(34), tier: 'low' },
  { name: 'a few long frames do not move a fast median → high', frames: [...Array(80).fill(18), ...Array(10).fill(200)], tier: 'high' },
  { name: 'no frames measured → high', frames: [], tier: 'high' },
];
for (const c of TIER_CASES) {
  test(`chooseTier: ${c.name}`, () => {
    assert.equal(chooseTier(c.frames), c.tier);
  });
}

const FLAG_CASES = [
  { value: 'high', tier: 'high' },
  { value: 'low', tier: 'low' },
  { value: 'ultra', tier: null },
  { value: null, tier: null },
];
for (const c of FLAG_CASES) {
  test(`tierFlag: ?tier=${c.value} → ${c.tier ?? 'measure'}`, () => {
    assert.equal(tierFlag(c.value), c.tier);
  });
}
