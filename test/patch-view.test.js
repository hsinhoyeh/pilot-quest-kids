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
const { PATCH_NEAR, buildGroundMaterial } = await import('../js/view/ground-material.js');
const { groundImage } = await import('../js/view/ground-cache.js');
const { paintDetail } = await import('../js/view/ground-detail.js');
const { createPatchCache, premultiplyPatch } = await import('../js/view/patch-cache.js');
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
  let inFlight = 0;
  let peak = 0;
  const load = async (/** @type {string} */ src) => {
    asked.push(src);
    inFlight++;
    peak = Math.max(peak, inFlight);
    await settle(); // a load that takes a task, so overlapping loads would show
    inFlight--;
    return layer(src.includes('fuji') ? 200 : 100);
  };
  cache.warm(patches, load);
  cache.warm(patches, load); // a second call does nothing
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(asked, ['assets/patches/fuji.webp', 'assets/patches/taipei101.webp'], 'in list order, once');
  assert.equal(peak, 1, 'one load in flight at a time');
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

test('material: outside the slots the patch work is skipped: the vertex shader marks vertices within PATCH_NEAR of a switched-on slot, and the fragment shader runs the slot loop and the patch fetch only where that mark is above 0 (B5)', () => {
  const sh = compile(buildGroundMaterial(groundImage('high'), paintDetail(256), 'high'));
  assert.match(sh.vertexShader, /varying float vPatchNear;/);
  assert.match(sh.vertexShader, /uniform vec3 uPatchSlot\[8\];/);
  assert.match(sh.vertexShader, /uniform float uPatchOn\[8\];/);
  assert.match(sh.vertexShader, new RegExp(`s\\.z \\+ ${PATCH_NEAR.toFixed(1).replace('.', '\\.')}`), 'the slot half-size widened by PATCH_NEAR');
  const frag = sh.fragmentShader;
  const gate = frag.indexOf('if (vPatchNear > 0.0) {');
  assert.ok(gate > 0, 'the fragment work is behind the mark');
  assert.ok(frag.indexOf('for (int i = 0;') > gate, 'the slot loop is inside it');
  assert.ok(frag.indexOf('texture(uPatches') > gate, 'the patch fetch is inside it');
  assert.equal((frag.match(/texture\(uPatches/g) ?? []).length, 1, 'no other patch fetch');
});

test('material: PATCH_NEAR covers the largest terrain triangle (a 24 km / 128 cell\'s diagonal, 265 m), so every triangle that reaches into a slot has all three corners marked', () => {
  assert.ok(PATCH_NEAR >= (24000 / 128) * Math.SQRT2, `${PATCH_NEAR} m`);
  assert.ok(PATCH_NEAR <= 400, 'and not much more, so little ground outside the slots pays for the patch');
});

test('material: both tiers draw the patches; the low tier uploads 128² layers (each the 2 x 2 box average of its 256² layer, the first mip), and switching back restores the 256² ones', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high', 16);
  const sh = compile(ground);
  // A layer whose texels all differ: R = x, G = y, B = (x + y) & 255, A = 255 (row 0 south).
  const pattern = new Uint8Array(LAYER);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) pattern.set([x, y, (x + y) & 255, 255], (y * 256 + x) * 4);
  }
  const layers = SLOT_IDS.map((_, i) => (i === 3 ? null : pattern));
  ground.setPatches(layers);
  const high = /** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value);
  assert.equal(high.image.width, 256);
  assert.equal(high.anisotropy, 8);
  let disposed = 0;
  high.addEventListener('dispose', () => { disposed++; });

  ground.setTier(groundImage('low'), 'low');
  const low = /** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value);
  assert.notEqual(low, high, 'a new, smaller texture');
  assert.equal(disposed, 1, 'the 256² texture is disposed');
  assert.deepEqual([low.image.width, low.image.height, low.image.depth], [128, 128, 8]);
  assert.equal(low.anisotropy, 4);
  assert.equal(low.colorSpace, THREE.SRGBColorSpace);
  assert.equal(low.generateMipmaps, true);
  const data = /** @type {Uint8Array} */ (low.image.data);
  assert.equal(data.length, 128 * 128 * 4 * 8);
  // The box average written out, rounded half up: texel (x, y) covers 256² texels 2x..2x+1, 2y..2y+1.
  /** The pattern's texel (x, y), channel c. */
  const src = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ c) => [x, y, (x + y) & 255, 255][c] ?? -1;
  for (const [x, y] of /** @type {[number, number][]} */ ([[0, 0], [5, 9], [127, 0], [64, 127], [127, 127]])) {
    const at = 1 * 128 * 128 * 4 + (y * 128 + x) * 4; // layer 1
    for (let c = 0; c < 4; c++) {
      const sum = src(2 * x, 2 * y, c) + src(2 * x + 1, 2 * y, c) + src(2 * x, 2 * y + 1, c) + src(2 * x + 1, 2 * y + 1, c);
      assert.equal(data[at + c], Math.floor(sum / 4 + 0.5), `channel ${c} at (${x}, ${y})`);
    }
  }
  for (let i = 3 * 128 * 128 * 4; i < 4 * 128 * 128 * 4; i++) assert.equal(data[i], 0, 'the empty slot stays empty');
  assert.deepEqual(Array.from(/** @type {ArrayLike<number>} */ (sh.uniforms['uPatchOn']?.value)), layers.map((l) => (l ? 1 : 0)));
  assert.equal(ground.patches(), 7);

  ground.setTier(groundImage('high'), 'high');
  const back = /** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value);
  assert.equal(back.image.width, 256);
  assert.equal(back.anisotropy, 8);
  assert.equal(/** @type {Uint8Array} */ (back.image.data)[256 * 256 * 4 + (7 * 256 + 9) * 4], 9, 'the 256² bytes as given');
  assert.equal(ground.patches(), 7);
});

test('material: patches arriving while the low tier shows go straight in at 128²', () => {
  const ground = buildGroundMaterial(groundImage('low'), paintDetail(256), 'low');
  const sh = compile(ground);
  ground.setPatches(SLOT_IDS.map(() => layer(60)));
  const tex = /** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value);
  assert.deepEqual([tex.image.width, tex.image.depth], [128, 8]);
  assert.equal(/** @type {Uint8Array} */ (tex.image.data)[5], 60);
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

// ---- the water mask (#351): the patch's alpha is the photo's land share ---------------------

test('material: the shader multiplies the patch weight by the patch\'s alpha (its water mask: 0 photo water) after the waterline rule, and un-premultiplies the colour before the mix', () => {
  const frag = compile(buildGroundMaterial(groundImage('high'), paintDetail(256), 'high')).fragmentShader;
  const waterline = frag.search(new RegExp(`patchW \\*= smoothstep\\(\\s*${WATER_LEVEL.toFixed(1).replace('.', '\\.').replace('-', '\\-')}\\s*,`));
  const fetch = frag.indexOf('vec4 patchColor = texture(uPatches');
  const mask = frag.indexOf('patchW *= patchColor.a;');
  const unpremultiply = frag.search(/patchColor\.rgb \/= max\(patchColor\.a, /);
  const mix = frag.indexOf('mix(diffuseColor.rgb, patchColor.rgb, patchW)');
  assert.ok(waterline > 0 && fetch > 0 && mask > 0 && unpremultiply > 0 && mix > 0, 'each step is there');
  assert.ok(waterline < mask && fetch < mask && mask < mix && unpremultiply < mix, 'in order: waterline, fetch, mask, then the mix');
  // The 150 m fade and the PATCH_NEAR gate stay (their own tests above).
  assert.match(frag, /smoothstep\(\s*s\.z - 150\.0\s*,\s*s\.z\s*,/);
  assert.ok(frag.indexOf('if (vPatchNear > 0.0) {') < mask);
});

test('material: the mask travels in the alpha bytes: the high tier uploads them as given, the low tier\'s 128² layers carry their 2 x 2 box average', () => {
  const ground = buildGroundMaterial(groundImage('high'), paintDetail(256), 'high');
  const sh = compile(ground);
  // A layer of one colour whose alpha differs per texel: A = (3x + 5y) & 255 (row 0 south).
  const masked = new Uint8Array(LAYER);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) masked.set([90, 120, 60, (3 * x + 5 * y) & 255], (y * 256 + x) * 4);
  ground.setPatches(SLOT_IDS.map((id) => (id === 'liberty' ? masked : null)));
  const at = 3 * LAYER; // the liberty layer
  const high = /** @type {Uint8Array} */ (/** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value).image.data);
  for (const [x, y] of /** @type {[number, number][]} */ ([[0, 0], [17, 40], [255, 255]])) assert.equal(high[at + (y * 256 + x) * 4 + 3], (3 * x + 5 * y) & 255, `high alpha at (${x}, ${y})`);
  ground.setTier(groundImage('low'), 'low');
  const low = /** @type {Uint8Array} */ (/** @type {import('three').DataArrayTexture} */ (sh.uniforms['uPatches']?.value).image.data);
  const a = (/** @type {number} */ x, /** @type {number} */ y) => (3 * x + 5 * y) & 255;
  for (const [x, y] of /** @type {[number, number][]} */ ([[0, 0], [10, 3], [60, 100], [127, 127]])) {
    const sum = a(2 * x, 2 * y) + a(2 * x + 1, 2 * y) + a(2 * x, 2 * y + 1) + a(2 * x + 1, 2 * y + 1);
    assert.equal(low[3 * 128 * 128 * 4 + (y * 128 + x) * 4 + 3], Math.floor(sum / 4 + 0.5), `low alpha at (${x}, ${y})`);
  }
});

test('premultiplyPatch: each texel\'s colour times its alpha in linear light, stored back as sRGB bytes (so the texture\'s filtering and the shader\'s divide give the photo\'s colour back); alpha unchanged', () => {
  const lin = (/** @type {number} */ v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); // the sRGB curve, written out
  const enc = (/** @type {number} */ v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const want = (/** @type {number} */ c, /** @type {number} */ a) => Math.round(255 * enc(lin(c / 255) * (a / 255)));
  const texels = [[255, 128, 0, 255], [200, 100, 50, 0], [255, 255, 255, 128], [180, 90, 30, 57], [12, 200, 77, 226]];
  const layer = new Uint8Array(LAYER);
  for (const [i, t] of texels.entries()) layer.set(t, i * 4);
  const out = premultiplyPatch(layer);
  assert.equal(out.length, LAYER);
  assert.notEqual(out, layer, 'a new array');
  for (const [i, [r, g, b, a]] of /** @type {[number, number, number, number][]} */ (texels).entries()) {
    const got = Array.from(out.subarray(i * 4, i * 4 + 4));
    for (const [c, v] of [r, g, b].entries()) assert.ok(Math.abs((got[c] ?? -9) - want(v, a)) <= 1, `texel ${i} channel ${c}: ${got[c]} vs ${want(v, a)}`);
    assert.equal(got[3], a, `texel ${i} alpha`);
  }
  assert.deepEqual(Array.from(out.subarray(0, 4)), [255, 128, 0, 255], 'an opaque texel is unchanged');
  assert.deepEqual(Array.from(out.subarray(4, 8)), [0, 0, 0, 0], 'photo water: no colour');
});
