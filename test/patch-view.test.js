// View wiring of the landmark photo patches (#55; map look design, the P1 seam): the patch cache
// (loads once, after the caller says so, with an injected loader), the ground material's patch
// layers (one DataArrayTexture of 8 layers of 256², a per-slot on flag, both tiers), and the stage
// passing the loaded layers to the terrain. Real three.js in Node (no WebGL): textures and
// uniforms are checked as objects; the drawn blend is the e2e's (e2e/patches.spec.js).
// Oracles: PATCH_SLOTS order and the design's numbers as literals; hand-made layer bytes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { buildStage } = await import('../js/view/stage.js');
const { buildGroundMaterial } = await import('../js/view/ground-material.js');
const { groundImage } = await import('../js/view/ground-cache.js');
const { paintDetail } = await import('../js/view/ground-detail.js');
const { createPatchCache } = await import('../js/view/patch-cache.js');
const { WORLD, WATER_LEVEL } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').GroundPatch} GroundPatch */
/** @typedef {import('../types/contracts.js').LandmarkId} LandmarkId */

const SLOT_IDS = ['taipei101', 'eiffel', 'pyramids', 'liberty', 'fuji', 'greatwall', 'sydney', 'bigben'];
const LAYER = 256 * 256 * 4;

/** A layer of one grey value. */
const layer = (/** @type {number} */ v) => new Uint8Array(LAYER).fill(v);

/** @param {{ material: import('three').Material }} ground */
function compile(ground) {
  const shader = {
    uniforms: /** @type {Record<string, { value: unknown }>} */ ({}),
    vertexShader: '#include <common>\n#include <begin_vertex>\nvoid main(){}',
    fragmentShader: '#include <common>\n#include <map_fragment>\nvoid main(){}',
  };
  /** @type {(s: unknown, r: unknown) => void} */ (/** @type {unknown} */ (ground.material.onBeforeCompile))(shader, null);
  return shader;
}

/** Lets queued promise callbacks run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

// ---- the patch cache ---------------------------------------------------------------------

test('patch cache: nothing loads until warm is called; then each patch once, in its slot\'s place', async () => {
  const cache = createPatchCache();
  /** @type {string[]} */
  const asked = [];
  /** @type {GroundPatch[]} */
  const patches = [
    { slotId: 'fuji', src: 'assets/patches/fuji.webp', credit: '' },
    { slotId: 'taipei101', src: 'assets/patches/taipei101.webp', credit: '' },
  ];
  /** @type {(readonly (Uint8Array | null)[])[]} */
  const seen = [];
  cache.subscribe((l) => seen.push(l));
  assert.equal(cache.layers(), null);
  await settle();
  assert.equal(asked.length, 0, 'subscribing loads nothing');
  const load = async (/** @type {string} */ src) => { asked.push(src); return layer(src.includes('fuji') ? 200 : 100); };
  cache.warm(patches, load);
  cache.warm(patches, load); // a second call does nothing
  await settle(); await settle(); await settle();
  assert.deepEqual(asked, ['assets/patches/fuji.webp', 'assets/patches/taipei101.webp'], 'one at a time, in list order, once');
  const got = cache.layers();
  assert.ok(got);
  assert.equal(got.length, 8);
  assert.equal(got[SLOT_IDS.indexOf('fuji')]?.[0], 200);
  assert.equal(got[SLOT_IDS.indexOf('taipei101')]?.[0], 100);
  for (const [i, l] of got.entries()) if (i !== SLOT_IDS.indexOf('fuji') && i !== SLOT_IDS.indexOf('taipei101')) assert.equal(l, null, SLOT_IDS[i]);
  assert.equal(seen.length, 1, 'listeners hear once, when every patch has settled');
  assert.equal(seen[0], got);
  /** @type {unknown[]} */
  const late = [];
  cache.subscribe((l) => late.push(l));
  assert.deepEqual(late, [got], 'a late listener hears at once');
});

test('patch cache: a patch that fails to load, or loads with the wrong size, stays off; the others still load', async () => {
  const cache = createPatchCache();
  cache.warm([
    { slotId: 'eiffel', src: 'a', credit: '' }, { slotId: 'sydney', src: 'b', credit: '' }, { slotId: 'bigben', src: 'c', credit: '' },
  ], async (src) => {
    if (src === 'a') throw new Error('network');
    if (src === 'b') return new Uint8Array(16);
    return layer(9);
  });
  for (let i = 0; i < 5; i++) await settle();
  const got = cache.layers();
  assert.ok(got);
  assert.equal(got[SLOT_IDS.indexOf('eiffel')], null);
  assert.equal(got[SLOT_IDS.indexOf('sydney')], null);
  assert.equal(got[SLOT_IDS.indexOf('bigben')]?.[0], 9);
});

test('patch cache: an empty list loads nothing and reports eight empty slots', async () => {
  const cache = createPatchCache();
  let calls = 0;
  cache.warm([], async () => { calls++; return null; });
  await settle();
  assert.equal(calls, 0);
  assert.deepEqual(cache.layers(), Array(8).fill(null));
});

// ---- the ground material's patch layers ----------------------------------------------------

test('material: before any patch, no patch texture and every slot off: the painted map everywhere', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high');
  const sh = compile(ground);
  assert.equal(sh.uniforms['uPatches']?.value, null);
  assert.deepEqual(Array.from(/** @type {ArrayLike<number>} */ (sh.uniforms['uPatchOn']?.value)), Array(8).fill(0));
  assert.equal(ground.patches(), 0);
});

test('material: setPatches uploads one 256² x 8 RGBA8 array texture (mipmapped, trilinear, clamped, sRGB) and turns on the loaded slots', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high');
  const sh = compile(ground);
  const layers = SLOT_IDS.map((id, i) => (id === 'liberty' || id === 'bigben' ? null : layer(10 * (i + 1))));
  ground.setPatches(layers);
  const tex = sh.uniforms['uPatches']?.value;
  assert.ok(tex instanceof THREE.DataArrayTexture);
  assert.equal(tex.image.width, 256);
  assert.equal(tex.image.height, 256);
  assert.equal(tex.image.depth, 8);
  const data = /** @type {Uint8Array} */ (tex.image.data);
  for (const [i, l] of layers.entries()) assert.equal(data[i * LAYER + 5], l ? 10 * (i + 1) : 0, `layer ${i} (${SLOT_IDS[i]})`);
  assert.equal(tex.format, THREE.RGBAFormat);
  assert.equal(tex.type, THREE.UnsignedByteType);
  assert.equal(tex.generateMipmaps, true);
  assert.equal(tex.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(tex.magFilter, THREE.LinearFilter);
  assert.equal(tex.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(tex.wrapT, THREE.ClampToEdgeWrapping);
  assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
  assert.equal(tex.flipY, false, 'row 0 is the south edge, as the patch cache stores it');
  assert.deepEqual(Array.from(/** @type {ArrayLike<number>} */ (sh.uniforms['uPatchOn']?.value)), layers.map((l) => (l ? 1 : 0)));
  assert.equal(ground.patches(), 6);
});

test('material: the slot uniforms are the PATCH_SLOTS squares (x, z north, half-size), in the layers\' order', () => {
  const sh = compile(buildGroundMaterial(groundImage('high'), paintDetail(256), 'high'));
  const slots = /** @type {{ x: number; y: number; z: number }[]} */ (sh.uniforms['uPatchSlot']?.value);
  assert.deepEqual(slots.map((v) => [v.x, v.y, v.z]), [
    [3000, 4000, 1000], [-4500, 3500, 1000], [6500, -2500, 1000], [-6000, -3000, 1000],
    [1500, -7000, 1000], [-2000, 8000, 1000], [8000, 5500, 1000], [-8500, 1500, 1000],
  ]);
});

test('material: the shader blends the nearest patch over the map with the 150 m fade, above the waterline only', () => {
  const sh = compile(buildGroundMaterial(groundImage('high'), paintDetail(256), 'high'));
  assert.match(sh.fragmentShader, /uniform sampler2DArray uPatches/);
  assert.match(sh.fragmentShader, /smoothstep\(\s*s\.z - 150\.0\s*,\s*s\.z\s*,/);
  assert.match(sh.fragmentShader, new RegExp(`smoothstep\\(\\s*${WATER_LEVEL.toFixed(1).replace('.', '\\.').replace('-', '\\-')}\\s*,`));
  assert.match(sh.fragmentShader, /mix\(diffuseColor\.rgb, patchColor\.rgb, patchW\)/);
  // The patch goes in before the close-up detail, which then adds its grain on top.
  assert.ok(sh.fragmentShader.indexOf('patchColor') < sh.fragmentShader.indexOf('uDetailOn > 0.5'));
});

test('material: patches show in both tiers; the tier swap keeps them and sets the tier\'s anisotropy', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high', 16);
  const sh = compile(ground);
  ground.setPatches(SLOT_IDS.map(() => layer(50)));
  const tex = /** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value);
  assert.equal(tex.anisotropy, 8);
  ground.setTier(groundImage('low'), 'low');
  assert.equal(sh.uniforms['uPatches']?.value, tex, 'the same texture');
  assert.equal(tex.anisotropy, 4);
  assert.equal(ground.patches(), 8);
});

test('material: setPatches refuses a layer that is not 256² RGBA, and a list that is not one per slot', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high');
  assert.throws(() => ground.setPatches([layer(1)]), /8/);
  assert.throws(() => ground.setPatches(SLOT_IDS.map((_, i) => (i === 2 ? new Uint8Array(100) : null))), /262144/);
});

// ---- the stage ---------------------------------------------------------------------------

test('stage: hands the cache\'s layers to the terrain when they arrive, and reports how many are drawn', async () => {
  const cache = createPatchCache();
  const stage = buildStage(WORLD, 'airplane', Infinity, cache);
  assert.equal(stage.patches(), 0);
  cache.warm([{ slotId: 'eiffel', src: 'e', credit: '' }, { slotId: 'fuji', src: 'f', credit: '' }], async () => layer(77));
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(stage.patches(), 2);
  // A stage built after the patches arrived draws them at once.
  assert.equal(buildStage(WORLD, 'ship', Infinity, cache).patches(), 2);
});
