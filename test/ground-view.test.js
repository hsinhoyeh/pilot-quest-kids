// View wiring of the textured ground (map look design, Test strategy §5, slice G1 #233): the
// terrain's map texture per tier, its filtering, the tier swap, the ground cache and the one
// shared height grid. Real three.js in Node (no WebGL): the textures are checked as objects.
// Oracles: the texture bytes are compared with G0's paintGround and downsample2x run here
// directly on a fresh heightGrid; the filter settings and sizes are literals from the design.
// Slice G4 (#236) adds the steady-ground wiring: the runway decals' polygon offsets and the water
// drawing the same map as the terrain, with the wave crests fading in the shallows (by the sea
// mask since #333).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { buildStage } = await import('../js/view/stage.js');
const { buildGroundMaterial } = await import('../js/view/ground-material.js');
const { buildWater } = await import('../js/view/water.js');
const { groundGrid, groundImage, warmGround } = await import('../js/view/ground-cache.js');
const { downsample2x, paintChunks, paintGround } = await import('../js/view/ground-paint.js');
const { paintDetail } = await import('../js/view/ground-detail.js');
const { groundLayout } = await import('../js/world/ground-layout.js');
const { heightGrid } = await import('../js/world/height-grid.js');
const { WORLD } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').WorldQuery} WorldQuery */

/** The 2048 map painted in one go, straight from G0's painter: the oracle for the texture bytes. */
const HIGH = paintGround(heightGrid(WORLD), groundLayout(WORLD), 2048);
const LOW = downsample2x(HIGH);

/**
 * A copy of WORLD (so the ground cache keeps a separate entry for it) whose heightAt counts calls.
 * @returns {{ world: WorldQuery; calls: () => number }}
 */
function countingWorld() {
  let n = 0;
  return { world: { ...WORLD, heightAt: (x, z) => { n++; return WORLD.heightAt(x, z); } }, calls: () => n };
}

/**
 * A scheduler that queues tasks until the test runs them.
 * @returns {{ schedule: (fn: () => void) => void; runOne: () => boolean; drain: () => number; pending: () => number }}
 */
function fakeScheduler() {
  /** @type {(() => void)[]} */
  const queue = [];
  const runOne = () => {
    const fn = queue.shift();
    if (!fn) return false;
    fn();
    return true;
  };
  return {
    schedule: (fn) => { queue.push(fn); },
    runOne,
    drain: () => { let n = 0; while (runOne()) n++; return n; },
    pending: () => queue.length,
  };
}

/**
 * @param {import('../js/view/stage.js').Stage} stage
 * @returns {import('three').MeshLambertMaterial}
 */
function terrainMaterial(stage) {
  const terrain = stage.objects.find((o) => o.name === 'terrain');
  assert.ok(terrain instanceof THREE.Mesh, 'the stage has the terrain mesh');
  return /** @type {import('three').MeshLambertMaterial} */ (terrain.material);
}

/**
 * @param {import('three').Texture | null} tex
 * @returns {import('three').DataTexture}
 */
function dataTexture(tex) {
  assert.ok(tex instanceof THREE.DataTexture, 'a DataTexture');
  return tex;
}

/**
 * @param {Uint8Array} got
 * @param {Uint8Array} want
 */
function sameBytes(got, want) {
  assert.equal(got.length, want.length);
  assert.ok(Buffer.from(got.buffer, got.byteOffset, got.byteLength).equals(Buffer.from(want.buffer, want.byteOffset, want.byteLength)), 'the same bytes');
}

// ---- the terrain's material and map -----------------------------------------------------

test("the terrain's material is smooth-shaded Lambert with a map and no vertex colours", () => {
  const m = terrainMaterial(buildStage(WORLD, 'airplane'));
  assert.ok(m instanceof THREE.MeshLambertMaterial);
  assert.equal(m.flatShading, false);
  assert.equal(m.vertexColors, false);
  assert.ok(m.map, 'it has a map');
});

test("the high tier's map is the 2048² painted picture: RGBA8, mipmapped, trilinear, clamp-to-edge, sRGB, row 0 south", () => {
  const tex = dataTexture(terrainMaterial(buildStage(WORLD, 'airplane')).map);
  assert.equal(tex.image.width, 2048);
  assert.equal(tex.image.height, 2048);
  sameBytes(/** @type {Uint8Array} */ (tex.image.data), HIGH.data);
  assert.equal(tex.format, THREE.RGBAFormat);
  assert.equal(tex.type, THREE.UnsignedByteType);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(tex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(tex.magFilter, THREE.LinearFilter);
  assert.equal(tex.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(tex.wrapT, THREE.ClampToEdgeWrapping);
  assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
  assert.equal(tex.flipY, false, 'uploaded as painted: row 0 at v = 0, the south edge');
  assert.ok(tex.version > 0, 'flagged for upload');
});

test('anisotropy is the tier’s (8 high, 4 low), capped by the device maximum, never below 1', () => {
  const stage = buildStage(WORLD, 'airplane');
  assert.equal(terrainMaterial(stage).map?.anisotropy, 8);
  stage.setTier('low');
  assert.equal(terrainMaterial(stage).map?.anisotropy, 4);

  const capped = buildStage(WORLD, 'airplane', 2);
  assert.equal(terrainMaterial(capped).map?.anisotropy, 2);
  capped.setTier('low');
  assert.equal(terrainMaterial(capped).map?.anisotropy, 2);

  // WebGL without the anisotropic extension reports a maximum of 0.
  assert.equal(terrainMaterial(buildStage(WORLD, 'airplane', 0)).map?.anisotropy, 1);
});

// ---- the tier swap -----------------------------------------------------------------------

test("setTier('low') shows a 1024 map equal to downsample2x of the 2048 and disposes the 2048 texture; setTier('high') the reverse", () => {
  const stage = buildStage(WORLD, 'airplane');
  const material = terrainMaterial(stage);
  const high = dataTexture(material.map);
  let highDisposed = 0;
  high.addEventListener('dispose', () => { highDisposed++; });

  stage.setTier('low');
  assert.equal(terrainMaterial(stage), material, 'the same material: only its texture changes');
  const low = dataTexture(material.map);
  assert.equal(low.image.width, 1024);
  assert.equal(low.image.height, 1024);
  sameBytes(/** @type {Uint8Array} */ (low.image.data), LOW.data);
  assert.equal(low.generateMipmaps, true);
  assert.equal(low.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(low.colorSpace, THREE.SRGBColorSpace);
  assert.equal(highDisposed, 1, 'the 2048 texture is disposed');
  let lowDisposed = 0;
  low.addEventListener('dispose', () => { lowDisposed++; });

  stage.setTier('high');
  const again = dataTexture(material.map);
  assert.equal(again.image.width, 2048);
  sameBytes(/** @type {Uint8Array} */ (again.image.data), HIGH.data);
  assert.equal(again.anisotropy, 8);
  assert.equal(lowDisposed, 1, 'the 1024 texture is disposed');
});

test('setTier to the tier already shown keeps the texture it has', () => {
  const stage = buildStage(WORLD, 'airplane');
  const tex = terrainMaterial(stage).map;
  stage.setTier('high');
  assert.equal(terrainMaterial(stage).map, tex);
  stage.setTier('low');
  const low = terrainMaterial(stage).map;
  stage.setTier('low');
  assert.equal(terrainMaterial(stage).map, low);
});

test('stage.ground() reports the map size, the detail texture and the anisotropy shown', () => {
  const stage = buildStage(WORLD, 'airplane', 16);
  assert.deepEqual(stage.ground(), { mapSize: 2048, detail: true, anisotropy: 8 });
  stage.setTier('low');
  assert.deepEqual(stage.ground(), { mapSize: 1024, detail: false, anisotropy: 4 });
  stage.setTier('high');
  assert.deepEqual(stage.ground(), { mapSize: 2048, detail: true, anisotropy: 8 });
});

test('the ground material carries the 256² detail texture in the high tier only, mipmapped at the same anisotropy', () => {
  const detail = paintDetail(256);
  const ground = buildGroundMaterial(HIGH, detail, 'high');
  const tex = dataTexture(ground.detail());
  assert.equal(tex.image.width, 256);
  sameBytes(/** @type {Uint8Array} */ (tex.image.data), detail);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(tex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(tex.wrapS, THREE.RepeatWrapping, 'it tiles');
  assert.equal(tex.wrapT, THREE.RepeatWrapping);
  assert.equal(tex.anisotropy, 8);
  let disposed = 0;
  tex.addEventListener('dispose', () => { disposed++; });
  ground.setTier(LOW, 'low');
  assert.equal(ground.detail(), null);
  assert.equal(disposed, 1, 'the detail texture is disposed in the low tier');
  assert.equal(buildGroundMaterial(LOW, detail, 'low').detail(), null);
});

test('buildGroundMaterial refuses an image whose size is not the tier’s map size', () => {
  assert.throws(() => buildGroundMaterial(LOW, paintDetail(256), 'high'), /2048/);
  const ground = buildGroundMaterial(HIGH, paintDetail(256), 'high');
  assert.throws(() => ground.setTier(HIGH, 'low'), /1024/);
});

// ---- the ground cache --------------------------------------------------------------------

test('warmGround spreads the work over scheduled tasks: the grid, then at most one 64-row band per task', () => {
  const { world } = countingWorld();
  const s = fakeScheduler();
  warmGround(s.schedule, world);
  // The first task builds the grid; each later one runs one step of paintChunks, which yields
  // after every band of at most 64 rows: one task per step, and 2048 rows make at least 32 steps.
  const tasks = s.drain();
  let steps = 0;
  const gen = paintChunks(heightGrid(WORLD), groundLayout(WORLD), 2048);
  while (!gen.next().done) steps++;
  steps++; // the step that returns the image
  assert.ok(steps >= 2048 / 64 + 1, `${steps} paint steps`);
  assert.equal(tasks, 1 + steps);
  sameBytes(groundImage('high', world).data, HIGH.data);
});

test('groundImage after a partial warm finishes the paint with the one-shot bytes, and the queued tasks then stop', () => {
  const { world, calls } = countingWorld();
  const s = fakeScheduler();
  warmGround(s.schedule, world);
  for (let i = 0; i < 6; i++) assert.ok(s.runOne(), `task ${i} ran`);
  const image = groundImage('high', world);
  assert.equal(image.size, 2048);
  assert.equal(image.metresPerTexel, HIGH.metresPerTexel);
  sameBytes(image.data, HIGH.data);
  const before = calls();
  assert.ok(s.drain() <= 1, 'at most the one task already queued runs, and it queues no more');
  assert.equal(calls(), before, 'no heightAt call after the paint');
  assert.equal(groundImage('high', world), image, 'the same image');
});

test('groundImage: one paint per world; the low image is downsample2x of the high one, also kept', () => {
  const { world, calls } = countingWorld();
  const high = groundImage('high', world);
  assert.equal(groundImage('high', world), high);
  const low = groundImage('low', world);
  assert.equal(low.size, 1024);
  sameBytes(low.data, LOW.data);
  assert.equal(groundImage('low', world), low);
  assert.equal(calls(), 263169, 'one height grid, nothing else');
});

test('the grid is built once per world: warmGround, groundImage and groundGrid together call heightAt 263,169 times', () => {
  const { world, calls } = countingWorld();
  const grid = groundGrid(world);
  const s = fakeScheduler();
  warmGround(s.schedule, world);
  s.drain();
  groundImage('high', world);
  groundImage('low', world);
  assert.equal(groundGrid(world), grid);
  assert.equal(calls(), 263169);
});

test('a throw while warming is left for groundImage, which paints synchronously', () => {
  let fail = true;
  const world = { ...WORLD, heightAt: (/** @type {number} */ x, /** @type {number} */ z) => {
    if (fail) { fail = false; throw new Error('boom'); }
    return WORLD.heightAt(x, z);
  } };
  const s = fakeScheduler();
  warmGround(s.schedule, world);
  assert.doesNotThrow(() => s.drain());
  sameBytes(groundImage('high', world).data, HIGH.data);
});

test('warmGround on a world already warming or painted schedules nothing', () => {
  const { world } = countingWorld();
  const s = fakeScheduler();
  warmGround(s.schedule, world);
  warmGround(s.schedule, world);
  assert.equal(s.pending(), 1, 'one task chain');
  s.runOne();
  warmGround(s.schedule, world);
  assert.equal(s.pending(), 1, 'still one task chain once it has started');
  groundImage('high', world);
  s.drain();
  const t = fakeScheduler();
  warmGround(t.schedule, world);
  assert.equal(t.drain(), 0);
});

// ---- one height grid per page ------------------------------------------------------------

test('buildStage keeps the height grid per world: a second stage on the same world makes 263,169 fewer heightAt calls', () => {
  const { world, calls } = countingWorld();
  buildStage(world, 'airplane');
  const first = calls();
  buildStage(world, 'airplane');
  const second = calls() - first;
  assert.equal(first - second, 263169);
});

test('buildStage on a world whose grid is already kept builds no grid: the mesh and the map both use the kept one (fewer than 263,169 heightAt calls)', () => {
  const { world, calls } = countingWorld();
  groundImage('high', world);
  const before = calls();
  buildStage(world, 'ship');
  assert.ok(calls() - before < 263169, `${calls() - before} calls`);
});

// ---- steady ground (slice G4 #236; design decision 4) --------------------------------------
// Oracles: the polygon offsets, the UV formula (H = 12,000 m) and the crest fade are literals
// from the design, not read from the code. Texture identity is asserted with ===, so a failure
// does not print a 16 MB texture.

/**
 * @param {import('three').Object3D} root
 * @returns {import('three').Material[]}
 */
function materialsUnder(root) {
  /** @type {import('three').Material[]} */
  const out = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) out.push(...(Array.isArray(o.material) ? o.material : [o.material]));
  });
  return out;
}

/**
 * @param {import('../js/view/stage.js').Stage} stage
 * @returns {import('three').MeshLambertMaterial}
 */
function waterMaterial(stage) {
  const m = stage.water.object.material;
  assert.ok(m instanceof THREE.MeshLambertMaterial, 'the water is Lambert');
  return m;
}

test('decals are polygon-offset: every material under runway and runway-outline, strip factor -1 units -2, marks and outline -2 / -4', () => {
  const stage = buildStage(WORLD, 'airplane');
  const runway = stage.objects.find((o) => o.name === 'runway');
  const outline = stage.objects.find((o) => o.name === 'runway-outline');
  assert.ok(runway && outline, 'the stage has the runway and its outline');
  const all = [...materialsUnder(runway), ...materialsUnder(outline)];
  assert.ok(all.length >= 3, `${all.length} decal materials`);
  for (const m of all) {
    assert.equal(m.polygonOffset, true, `${m.type} is polygon-offset`);
    assert.ok(m.polygonOffsetFactor < 0 && m.polygonOffsetUnits < 0, `${m.type} is pulled toward the camera`);
  }
  const strip = runway.children.find((c) => c instanceof THREE.Mesh && !(c instanceof THREE.InstancedMesh));
  const marks = runway.children.find((c) => c instanceof THREE.InstancedMesh);
  assert.ok(strip instanceof THREE.Mesh && marks instanceof THREE.InstancedMesh, 'the strip and the marks');
  const s = /** @type {import('three').Material} */ (strip.material);
  assert.deepEqual([s.polygonOffsetFactor, s.polygonOffsetUnits], [-1, -2], 'the strip');
  for (const m of [/** @type {import('three').Material} */ (marks.material), ...materialsUnder(outline)]) {
    assert.deepEqual([m.polygonOffsetFactor, m.polygonOffsetUnits], [-2, -4], 'the marks, the outline and the aim blocks');
  }
  assert.ok(Math.abs(s.polygonOffsetFactor) < Math.abs(/** @type {import('three').Material} */ (marks.material).polygonOffsetFactor), "the strip's offset is smaller than the marks'");
});

test('the terrain and the water share one map texture in both tiers, and the water is not tinted (the same colour as the seabed under it)', () => {
  const stage = buildStage(WORLD, 'airplane');
  const terrain = terrainMaterial(stage);
  assert.ok(terrain.map, 'the terrain has a map');
  assert.ok(waterMaterial(stage).map === terrain.map, 'high tier: the same texture object');
  assert.equal(waterMaterial(stage).color.getHex(), terrain.color.getHex(), 'high tier: the same material colour');
  stage.setTier('low');
  assert.equal(dataTexture(terrain.map).image.width, 1024);
  assert.ok(waterMaterial(stage).map === terrain.map, 'low tier: the same (1024) texture object');
  assert.equal(waterMaterial(stage).color.getHex(), terrain.color.getHex(), 'low tier: the same material colour');
  stage.setTier('high');
  assert.equal(dataTexture(terrain.map).image.width, 2048);
  assert.ok(waterMaterial(stage).map === terrain.map, 'back to high: the 2048 texture again');
});

test('both water materials (waves on and off) draw the map they are given, and setMap swaps it on both', () => {
  const a = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const b = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const water = buildWater(WORLD, a);
  const mat = () => /** @type {import('three').MeshLambertMaterial} */ (water.object.material);
  water.setWaves(true);
  assert.ok(mat().map === a, 'the map given');
  water.setWaves(false);
  assert.ok(mat().map === a, 'the map given');
  water.setMap(b);
  assert.ok(mat().map === b, 'the map set');
  water.setWaves(true);
  assert.ok(mat().map === b, 'the map set');
});

test("the water plane's UVs follow the terrain's formula: u = (x + H) / 2H, v = (H - z3) / 2H, H = 12,000 m", () => {
  assert.equal(WORLD.halfSize, 12000);
  const H = 12000;
  const water = buildWater(WORLD, new THREE.DataTexture(new Uint8Array(4), 1, 1));
  water.object.updateMatrixWorld(true);
  const geo = water.object.geometry;
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  assert.ok(uv, 'the plane has UVs');
  const v = new THREE.Vector3();
  // The plane's four vertices: UVs are interpolated linearly between them, and the formula is linear too.
  const probes = [];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(water.object.matrixWorld);
    probes.push({ x: v.x, z3: v.z, u: uv.getX(i), w: uv.getY(i) });
  }
  assert.equal(probes.length, 4, 'four corners');
  for (const p of probes) {
    assert.ok(Math.abs(p.u - (p.x + H) / (2 * H)) < 1e-6, `u at (${p.x}, ${p.z3})`);
    assert.ok(Math.abs(p.w - (H - p.z3) / (2 * H)) < 1e-6, `v at (${p.x}, ${p.z3})`);
  }
});

test('the wave crests fade in the shallows: the injected crest term is multiplied by the sea mask (#333; its values are checked in test/water-crest.test.js)', () => {
  const water = buildWater(WORLD, new THREE.DataTexture(new Uint8Array(4), 1, 1));
  water.setWaves(true);
  const wavy = /** @type {import('three').MeshLambertMaterial} */ (water.object.material);
  const shader = {
    uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  wavy.onBeforeCompile(/** @type {any} */ (shader), /** @type {any} */ (null));
  const frag = shader.fragmentShader;
  assert.match(frag, /float sea = texture2D\( uSeaMask, vSeaUv \)\.r;/, 'the weight is the sea mask, not the map alpha');
  assert.match(frag, /0\.45 \* crest \* near \* sea\b/, 'the crest term fades with it');
});

// Map look G5 (#237): the detail blend in the ground shader. No WebGL here: the injected shader
// text and the uniforms are checked; the real compile is the e2e's (a bad shader logs a console error).
/**
 * Runs the material's onBeforeCompile on a fake shader holding the chunk markers it patches.
 * @param {{ material: import('three').Material }} ground
 */
function compile(ground) {
  const shader = {
    uniforms: /** @type {Record<string, { value: unknown }>} */ ({}),
    vertexShader: '#include <common>\n#include <begin_vertex>\nvoid main(){}',
    fragmentShader: '#include <common>\n#include <map_fragment>\nvoid main(){}',
  };
  /** @type {(s: unknown, r: unknown) => void} */ (/** @type {unknown} */ (ground.material.onBeforeCompile))(shader, null);
  return shader;
}

test('the ground shader blends the detail at two scales with the 120 m to 450 m fade, relative to a snapped origin', () => {
  const sh = compile(buildGroundMaterial(HIGH, paintDetail(256), 'high'));
  assert.match(sh.fragmentShader, /uniform sampler2D uDetail/);
  assert.match(sh.fragmentShader, /smoothstep\(\s*120\.0\s*,\s*450\.0\s*,\s*length\(vViewPosition\)\s*\)/);
  assert.match(sh.fragmentShader, /0\.35/);
  assert.match(sh.fragmentShader, /48\.0/, 'the fine scale: one tile per 48 m');
  assert.match(sh.fragmentShader, /336\.0/, 'the coarse scale: one tile per 7 x 48 m');
  assert.match(sh.fragmentShader, /sampledDiffuseColor\.a/, 'the map alpha (forest weight) picks the pattern');
  assert.match(sh.vertexShader, /uDetailOrigin/);
  for (const k of ['uDetail', 'uDetailOn', 'uDetailOrigin']) assert.ok(k in sh.uniforms, k);
});

test('the detail is on in the high tier and off in the low tier, through one uniform on the one material', () => {
  const ground = buildGroundMaterial(HIGH, paintDetail(256), 'high');
  const sh = compile(ground);
  assert.equal(sh.uniforms['uDetailOn']?.value, 1);
  assert.equal(sh.uniforms['uDetail']?.value, ground.detail());
  ground.setTier(LOW, 'low');
  assert.equal(sh.uniforms['uDetailOn']?.value, 0);
  ground.setTier(HIGH, 'high');
  assert.equal(sh.uniforms['uDetailOn']?.value, 1);
  assert.equal(sh.uniforms['uDetail']?.value, ground.detail());
  assert.equal(buildGroundMaterial(LOW, paintDetail(256), 'low').info().detail, false);
});

test('update snaps the detail origin to 1680 m (a whole number of both tiles) around the eye', () => {
  const ground = buildGroundMaterial(HIGH, paintDetail(256), 'high');
  const sh = compile(ground);
  const origin = /** @type {{ x: number; y: number }} */ (sh.uniforms['uDetailOrigin']?.value);
  ground.update(new THREE.Vector3(5000, 300, -3000));
  assert.deepEqual([origin.x, origin.y], [5040, -3360]); // 3 x 1680, -2 x 1680
  ground.update(new THREE.Vector3(5000 + 100, 5, -3000 + 100));
  assert.deepEqual([origin.x, origin.y], [5040, -3360], 'it holds until the eye is half a cell away');
  ground.update(new THREE.Vector3(5000 + 900, 5, -3000));
  assert.deepEqual([origin.x, origin.y], [5040 + 1680, -3360]);
});

test('the stage passes the eye to the terrain material: updateGround moves the detail origin', () => {
  const stage = buildStage(WORLD, 'airplane');
  const sh = compile({ material: terrainMaterial(stage) });
  stage.updateGround(new THREE.Vector3(5000, 300, -3000));
  const origin = /** @type {{ x: number; y: number } | undefined} */ (sh.uniforms['uDetailOrigin']?.value);
  assert.deepEqual([origin?.x, origin?.y], [5040, -3360]); // 3 x 1680 and -2 x 1680
});
