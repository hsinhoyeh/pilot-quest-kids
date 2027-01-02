// No wave crest over land (#333). The water is one plane at WATER_LEVEL under the whole world,
// and from about 2 km out the depth buffer cannot tell it from flat land 1 m above, so the plane
// wins the depth test on land in patches. Its colour then matches the ground (map look G4, #236),
// but the high tier's crests must not show there: they are weighted by a sea mask that is zero
// wherever the drawn terrain can be above the water.
// Oracles: the drawn land is read from the terrain mesh's own vertices (buildTerrainMesh on the
// shared height grid); the open-sea weight is the design's 0 at the waterline to full from 10 m
// deep, computed here from the grid's heights. Real three.js in Node (no WebGL): the mask is
// checked as a texture, the shader as injected text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { buildWater } = await import('../js/view/water.js');
const { buildTerrainMesh } = await import('../js/view/terrain-mesh.js');
const { groundGrid } = await import('../js/view/ground-cache.js');
const { WATER_LEVEL, WORLD } = await import('../js/world/terrain.js');

const GRID = groundGrid(WORLD);
const MAP = new THREE.DataTexture(new Uint8Array(4), 1, 1);

/**
 * The high-tier water's shader after its onBeforeCompile, on three's own Lambert source.
 * @returns {{ uniforms: Record<string, { value: any }>; vertexShader: string; fragmentShader: string }}
 */
function wavyShader() {
  const water = buildWater(WORLD, MAP, GRID);
  water.setWaves(true);
  const wavy = /** @type {import('three').MeshLambertMaterial} */ (water.object.material);
  const shader = {
    uniforms: /** @type {Record<string, { value: any }>} */ ({}),
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  wavy.onBeforeCompile(/** @type {any} */ (shader), /** @type {any} */ (null));
  return shader;
}

/**
 * The sea mask the crests are weighted by, with the world-to-texture mapping the shader uses
 * (uv = drawn xz · uSeaScale + uSeaOffset).
 */
function seaMask() {
  const sh = wavyShader();
  const tex = sh.uniforms['uSeaMask']?.value;
  assert.ok(tex instanceof THREE.DataTexture, 'the high-tier water has a sea mask texture');
  const scale = /** @type {import('three').Vector2} */ (sh.uniforms['uSeaScale']?.value);
  const offset = /** @type {import('three').Vector2} */ (sh.uniforms['uSeaOffset']?.value);
  assert.ok(scale && offset, 'the mask has its mapping uniforms');
  const { width, height, data } = /** @type {{ width: number; height: number; data: Uint8Array }} */ (tex.image);
  return { tex, width, height, data, scale, offset };
}

test('the crest term is weighted by the sea mask, not by the ground map alpha (the forest weight on land)', () => {
  const sh = wavyShader();
  const frag = sh.fragmentShader;
  assert.match(frag, /uniform sampler2D uSeaMask;/);
  assert.match(frag, /float sea = texture2D\( uSeaMask, vSeaUv \)\.r;/, 'the weight is the mask');
  assert.match(frag, /0\.45 \* crest \* near \* sea\b/, 'the crest term is multiplied by it');
  assert.doesNotMatch(frag, /texture2D\( map, vMapUv \)\.a/, 'the map alpha no longer weights the crests');
  assert.match(sh.vertexShader, /vSeaUv = \(modelMatrix \* vec4\(transformed, 1\.0\)\)\.xz \* uSeaScale \+ uSeaOffset;/);
});

test('the sea mask is one texel per height-grid point, single channel, linear, no mipmaps, clamped, uploaded as is', () => {
  const { tex, width, height, data } = seaMask();
  assert.equal(width, GRID.n);
  assert.equal(height, GRID.n);
  assert.equal(data.length, GRID.n * GRID.n, 'one byte per texel');
  assert.equal(tex.format, THREE.RedFormat);
  assert.equal(tex.type, THREE.UnsignedByteType);
  // Mipmaps would average a texel on land with its sea neighbours into a non-zero weight.
  assert.equal(tex.generateMipmaps, false);
  assert.equal(tex.minFilter, THREE.LinearFilter);
  assert.equal(tex.magFilter, THREE.LinearFilter);
  assert.equal(tex.wrapS, THREE.ClampToEdgeWrapping);
  assert.equal(tex.wrapT, THREE.ClampToEdgeWrapping);
  assert.equal(tex.flipY, false);
});

test('the mask texel (k, r) is centred on height-grid point (k, r): x = k·step - H, sim z = H - r·step (drawn z = -sim z)', () => {
  const { scale, offset } = seaMask();
  const n = GRID.n;
  const H = ((n - 1) * GRID.step) / 2;
  assert.equal(H, WORLD.halfSize);
  for (const [k, r] of [[0, 0], [n - 1, 0], [0, n - 1], [256, 100], [n - 1, n - 1]]) {
    const x = /** @type {number} */ (k) * GRID.step - H;
    const z3 = -(H - /** @type {number} */ (r) * GRID.step);
    const u = x * scale.x + offset.x;
    const v = z3 * scale.y + offset.y;
    assert.ok(Math.abs(u - (/** @type {number} */ (k) + 0.5) / n) < 1e-9, `u at (${k}, ${r}): ${u}`);
    assert.ok(Math.abs(v - (/** @type {number} */ (r) + 0.5) / n) < 1e-9, `v at (${k}, ${r}): ${v}`);
  }
});

test('no crest over land: the mask is 0 on every texel a drawn terrain triangle reaching the water level can sample', () => {
  const { width, data, scale, offset } = seaMask();
  const mesh = buildTerrainMesh(WORLD, GRID);
  mesh.updateMatrixWorld(true);
  const pos = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.getIndex();
  const v = new THREE.Vector3();
  const count = index ? index.count : pos.count;
  let landTriangles = 0;
  let checked = 0;
  for (let t = 0; t < count; t += 3) {
    let maxY = -Infinity;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let j = 0; j < 3; j++) {
      v.fromBufferAttribute(pos, index ? index.getX(t + j) : t + j).applyMatrix4(mesh.matrixWorld);
      maxY = Math.max(maxY, v.y);
      [x0, x1, z0, z1] = [Math.min(x0, v.x), Math.max(x1, v.x), Math.min(z0, v.z), Math.max(z1, v.z)];
    }
    if (maxY < WATER_LEVEL) continue; // wholly under the water: the water is in front anyway
    landTriangles++;
    // Texel-space box (texel centres at integers); a bilinear sample reads the texels round it.
    const tu0 = (x0 * scale.x + offset.x) * width - 0.5;
    const tu1 = (x1 * scale.x + offset.x) * width - 0.5;
    const tv0 = (z0 * scale.y + offset.y) * width - 0.5;
    const tv1 = (z1 * scale.y + offset.y) * width - 0.5;
    const clamp = (/** @type {number} */ i) => Math.min(width - 1, Math.max(0, i));
    for (let r = clamp(Math.floor(Math.min(tv0, tv1) - 1e-6)); r <= clamp(Math.ceil(Math.max(tv0, tv1) + 1e-6)); r++) {
      for (let k = clamp(Math.floor(Math.min(tu0, tu1) - 1e-6)); k <= clamp(Math.ceil(Math.max(tu0, tu1) + 1e-6)); k++) {
        checked++;
        if (data[k + width * r] !== 0) assert.fail(`texel (${k}, ${r}) is ${data[k + width * r]} under a triangle reaching y = ${maxY.toFixed(2)} m`);
      }
    }
  }
  assert.ok(landTriangles > 10000 && checked > landTriangles, `${landTriangles} land triangles, ${checked} texel reads`);
});

test('the crests keep the open sea: 0 at the waterline to full from 10 m deep, at grid points 3 or more points from any land', () => {
  const { data } = seaMask();
  const { n, heights } = GRID;
  const h = (/** @type {number} */ k, /** @type {number} */ r) => /** @type {number} */ (heights[k + n * r]);
  let open = 0;
  let full = 0;
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) {
      let nearLand = false;
      for (let dr = -3; dr <= 3 && !nearLand; dr++) {
        for (let dk = -3; dk <= 3; dk++) {
          const [kk, rr] = [k + dk, r + dr];
          if (kk >= 0 && kk < n && rr >= 0 && rr < n && h(kk, rr) >= WATER_LEVEL) { nearLand = true; break; }
        }
      }
      if (nearLand) continue;
      open++;
      const want = Math.round(255 * Math.min(1, (WATER_LEVEL - h(k, r)) / 10));
      if (Math.abs(/** @type {number} */ (data[k + n * r]) - want) > 1) assert.fail(`(${k}, ${r}): ${data[k + n * r]}, want ${want}`);
      if (want === 255) full++;
    }
  }
  assert.ok(open > 50000 && full > 10000, `${open} open-sea points, ${full} at full weight`);
});

test("the mask's edges are full weight, so clamp-to-edge carries the crests over the open sea beyond the world", () => {
  const { data } = seaMask();
  const n = GRID.n;
  for (let i = 0; i < n; i++) {
    for (const [k, r] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]]) {
      assert.equal(data[/** @type {number} */ (k) + n * /** @type {number} */ (r)], 255, `(${k}, ${r})`);
    }
  }
});

test('the stage hands the water the one kept height grid (no second grid built)', async () => {
  const { buildStage } = await import('../js/view/stage.js');
  let calls = 0;
  const world = { ...WORLD, heightAt: (/** @type {number} */ x, /** @type {number} */ z) => { calls++; return WORLD.heightAt(x, z); } };
  buildStage(world, 'airplane');
  const once = calls;
  assert.ok(once >= GRID.n * GRID.n, `${once} heightAt calls`);
  calls = 0;
  buildStage(world, 'airplane');
  assert.ok(calls < GRID.n * GRID.n, `a second stage reuses the kept grid: ${calls} heightAt calls`);
});
