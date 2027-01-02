// Landmark photo patches e2e (#55; map look design, the P1 seam), in a real browser (software
// WebGL):
//  - the blend, drawn by the real ground material on a flat test plane over the Eiffel Tower's
//    slot, seen from straight above: inside the slot the patch, outside it the painted map, and
//    the 150 m edge fade between (the oracle is smoothstep written out here, not the app's code);
//    north is up in the patch; nothing below the waterline;
//  - the decoder: a WebP made in the page comes back as 256² RGBA with row 0 the south edge;
//  - the app: patches load after the start screen is up, a hung patch request blocks nothing,
//    every request stays on the page's origin, and the credits line shows.
// Which patches load is the same in and outside the dev mode (?test=1) while every record is real
// (placeholder: false), so the two app tests below request the same files today. The split that
// only the dev mode loads placeholders is pinned by the unit test 'groundPatches: one GroundPatch
// per record, placeholders only when asked for (dev), ...' in test/ground-patches.test.js.
import { PATCH_SOURCES } from '../js/world/patch-sources.js';
import { expect, test } from './support/test.js';

/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */

const REAL = PATCH_SOURCES.filter((p) => !p.placeholder);

/**
 * Collects console errors, requests to another origin and requests for patch files.
 * @param {import('@playwright/test').Page} page
 * @param {string | undefined} baseURL
 */
function watch(page, baseURL) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const foreign = [];
  /** @type {string[]} */
  const patches = [];
  const origin = new URL(baseURL ?? 'http://127.0.0.1:8123').origin;
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin) foreign.push(r.url());
    if (url.pathname.startsWith('/assets/patches/')) patches.push(url.pathname.slice(1));
  });
  return { errors, foreign, patches };
}

test('the blend: the patch inside its slot, the painted map outside, a 150 m fade at the edge, north up, dry land only', async ({ page }, info) => {
  await page.goto('/?test=1');
  await expect(page.locator('.mode-free')).toBeVisible();
  const out = await page.evaluate(async () => {
    const THREE = await import('three');
    // The app's own modules, by URL (the page's import map resolves their 'three').
    const at = (/** @type {string} */ path) => import(path);
    const { buildGroundMaterial } = /** @type {typeof import('../js/view/ground-material.js')} */ (await at('/js/view/ground-material.js'));
    const { PATCH_SLOTS } = /** @type {typeof import('../js/world/ground-layout.js')} */ (await at('/js/world/ground-layout.js'));
    const { WATER_LEVEL } = /** @type {typeof import('../js/world/terrain.js')} */ (await at('/js/world/terrain.js'));
    const index = PATCH_SLOTS.findIndex((s) => s.landmarkId === 'eiffel');
    const slot = PATCH_SLOTS[index];
    if (!slot) throw new Error('no eiffel slot');
    // The painted map here is all black, so what shows is the patch's share alone.
    const map = new Uint8Array(1024 * 1024 * 4);
    for (let i = 3; i < map.length; i += 4) map[i] = 255;
    const ground = buildGroundMaterial({ size: 1024, metresPerTexel: 24000 / 1024, data: map }, new Uint8Array(256 * 256 * 4), 'low');
    const N = 260; // pixels across 2,600 m: 10 m per pixel
    const canvas = document.createElement('canvas');
    canvas.width = N;
    canvas.height = N;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(N, N, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI)); // Lambert divides by pi: white then draws white
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2), ground.material);
    scene.add(plane);
    // Straight down on the slot centre, drawn axes (x, y, -z); screen up is north.
    const camera = new THREE.OrthographicCamera(-1300, 1300, 1300, -1300, 1, 5000);
    camera.up.set(0, 0, -1);
    camera.position.set(slot.x, 1000, -slot.z);
    camera.lookAt(slot.x, 0, -slot.z);
    const gl = renderer.getContext();
    /**
     * Draws the plane at height y with `layer` in the Eiffel slot; the green bytes, top row first.
     * @param {Uint8Array<ArrayBuffer>} layer @param {number} y
     */
    const shot = (layer, y) => {
      ground.setPatches(PATCH_SLOTS.map((_, i) => (i === index ? layer : null)));
      plane.position.set(slot.x, y, -slot.z);
      renderer.render(scene, camera);
      const buf = new Uint8Array(N * N * 4);
      gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      /** @type {number[][]} */
      const rows = [];
      for (let r = N - 1; r >= 0; r--) rows.push(Array.from({ length: N }, (_, c) => buf[(r * N + c) * 4 + 1] ?? -1));
      return rows;
    };
    const white = new Uint8Array(256 * 256 * 4).fill(255);
    const north = new Uint8Array(256 * 256 * 4);
    for (let r = 128; r < 256; r++) north.fill(255, r * 1024, (r + 1) * 1024); // rows 128..255: the north half
    for (let i = 3; i < north.length; i += 4) north[i] = 255;
    const above = shot(white, 50);
    const halves = shot(north, 50);
    const wet = shot(white, WATER_LEVEL - 1);
    renderer.dispose();
    return { above, halves, wet, n: N };
  });
  const lin = (/** @type {number} */ v) => ((v / 255 + 0.055) / 1.055) ** 2.4; // sRGB byte to linear
  const smooth = (/** @type {number} */ e0, /** @type {number} */ e1, /** @type {number} */ x) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const mid = out.n / 2; // row / column 130: the pixel centred 5 m east (south) of the slot centre
  const full = lin(out.above[mid]?.[mid] ?? 0);
  expect(full).toBeGreaterThan(0.5);
  /** The drawn share of the patch at (row, col), 0..1. */
  const share = (/** @type {number[][]} */ img, /** @type {number} */ r, /** @type {number} */ c) => lin(img[r]?.[c] ?? -1) / full;
  // Along the row through the centre: pixel c is centred (c + 0.5) * 10 - 1300 m east of it.
  for (let c = 0; c < out.n; c++) {
    const dx = (c + 0.5) * 10 - 1300;
    const want = 1 - smooth(850, 1000, Math.abs(dx));
    expect(Math.abs(share(out.above, mid, c) - want), `row, ${dx} m east: ${share(out.above, mid, c)} vs ${want}`).toBeLessThan(0.05);
  }
  // And down the column: north to south.
  for (let r = 0; r < out.n; r++) {
    const dz = 1300 - (r + 0.5) * 10;
    const want = 1 - smooth(850, 1000, Math.abs(dz));
    expect(Math.abs(share(out.above, r, mid) - want), `column, ${dz} m north`).toBeLessThan(0.05);
  }
  expect(share(out.above, 30, 30)).toBeLessThan(0.02); // 1,000 m north-west and further: the map
  expect(share(out.above, 50, 210)).toBeCloseTo(1, 1); // 800 m north, 800 m east: still inside
  // North up: the patch's north half (rows 128 to 255) lies north of the centre.
  expect(share(out.halves, mid - 40, mid)).toBeGreaterThan(0.95); // 395 m north
  expect(share(out.halves, mid + 40, mid)).toBeLessThan(0.02); // 405 m south
  // Below the waterline the patch is off, so the coast keeps the map's colour (map look decision 4).
  expect(share(out.wet, mid, mid)).toBeLessThan(0.02);
  info.annotations.push({ type: 'blend', description: `centre ${out.above[mid]?.[mid]}, 925 m east ${out.above[mid]?.[222]}` });
});

test('the decoder: a WebP comes back as 256² RGBA, row 0 the south edge; any other size is refused', async ({ page }) => {
  await page.goto('/?test=1');
  await expect(page.locator('.mode-free')).toBeVisible();
  const out = await page.evaluate(async () => {
    const at = (/** @type {string} */ path) => import(path);
    const { decodePatch } = /** @type {typeof import('../js/view/patch-cache.js')} */ (await at('/js/view/patch-cache.js'));
    /** @param {number} size @returns {Promise<Blob>} a WebP, white in its top (north) half */
    const webp = (size) => new Promise((resolve, reject) => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size / 2);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('no blob'))), 'image/webp', 0.9);
    });
    const blob = await webp(256);
    const bytes = await decodePatch(blob, document);
    const small = await decodePatch(await webp(128), document);
    const row = (/** @type {number} */ r) => (bytes ? bytes[(r * 256 + 128) * 4] : -1);
    return { type: blob.type, length: bytes?.length ?? 0, south: row(10), north: row(245), small };
  });
  expect(out.type).toBe('image/webp');
  expect(out.length).toBe(256 * 256 * 4);
  expect(out.north).toBeGreaterThan(240);
  expect(out.south).toBeLessThan(15);
  expect(out.small).toBeNull();
});

test('the app in dev mode (?test=1): every patch in the manifest is requested after the start screen is up, from this origin only, and reaches the ground', async ({ page, baseURL }, info) => {
  const seen = watch(page, baseURL);
  /** @type {boolean[]} */
  const startUp = [];
  await page.route('**/assets/patches/*.webp', async (route) => {
    startUp.push(await page.evaluate(() => document.querySelector('.mode-free') !== null));
    await route.continue();
  });
  await page.goto('/?test=1');
  await expect(page.locator('.mode-free')).toBeVisible();
  await expect(page.locator('.start-credits')).toHaveCount(REAL.length > 0 ? 1 : 0);
  await expect.poll(() => seen.patches.length).toBe(8);
  await expect.poll(() => startUp.length).toBe(8); // each route handler records after its own page check
  expect(startUp).toEqual(Array(8).fill(true));
  expect([...seen.patches].sort()).toEqual(PATCH_SOURCES.map((p) => p.src).sort());
  await page.locator('.mode-free').click();
  await expect(page.locator('canvas#view')).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(0.1);
    return hook.snapshot().patches;
  })).toBe(8);
  await page.screenshot({ path: info.outputPath('patches-1-flight.png') });
  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});

test('the app: a patch request that never answers blocks neither the start screen nor the flight', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL);
  await page.route('**/assets/patches/*.webp', () => {}); // never answered
  await page.goto('/?test=1&mode=free');
  await expect(page.locator('canvas#view')).toBeVisible();
  await expect.poll(() => seen.patches.length).toBeGreaterThan(0);
  const snap = await page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(1);
    return hook.snapshot();
  });
  expect(snap.ground?.mapSize).toBe(1024);
  expect(snap.patches).toBe(0);
  expect(snap.seconds).toBeGreaterThan(0.9);
  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
});

test('the app outside dev mode: the patches requested are exactly the manifest\'s non-placeholder ones, and the credits line shows when there is one', async ({ page, baseURL }) => {
  const seen = watch(page, baseURL);
  await page.goto('/');
  await expect(page.locator('.mode-free')).toBeVisible();
  await expect(page.locator('.start-credits')).toHaveCount(REAL.length > 0 ? 1 : 0);
  await page.locator('.mode-free').click();
  await expect(page.locator('canvas#view')).toBeVisible();
  await expect.poll(() => seen.patches.length).toBe(REAL.length);
  await page.waitForTimeout(1000); // and nothing more after a second of flight
  expect([...seen.patches].sort()).toEqual(REAL.map((p) => p.src).sort());
  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});

// ---- the water mask (#351) -----------------------------------------------------------------

test('the committed patches decode with their water mask: alpha 0 photo water to 255 photo land, as much water as the manifest records, none where it records none', async ({ page }) => {
  await page.goto('/?test=1');
  await expect(page.locator('.mode-free')).toBeVisible();
  const out = await page.evaluate(async (srcs) => {
    const at = (/** @type {string} */ path) => import(path);
    const { loadPatch } = /** @type {typeof import('../js/view/patch-cache.js')} */ (await at('/js/view/patch-cache.js'));
    /** @type {{ src: string; length: number; min: number; max: number; water: number }[]} */
    const rows = [];
    for (const src of srcs) {
      const layer = await loadPatch(src, window);
      let min = 255;
      let max = 0;
      let wet = 0;
      for (let i = 3; i < (layer?.length ?? 0); i += 4) {
        const a = layer?.[i] ?? 0;
        min = Math.min(min, a);
        max = Math.max(max, a);
        wet += 1 - a / 255;
      }
      rows.push({ src, length: layer?.length ?? 0, min, max, water: (100 * wet) / (256 * 256) });
    }
    return rows;
  }, PATCH_SOURCES.map((p) => p.src));
  for (const [i, r] of out.entries()) {
    const rec = PATCH_SOURCES[i];
    expect(r.length, r.src).toBe(256 * 256 * 4);
    if (rec?.mask.method === 'none') {
      expect([r.min, r.max], `${r.src}: all photo land`).toEqual([255, 255]);
    } else {
      expect([r.min, r.max], `${r.src}: photo water and photo land`).toEqual([0, 255]);
      expect(Math.abs(r.water - (rec?.mask.waterShare ?? -100)), `${r.src}: ${r.water.toFixed(1)}% water vs ${rec?.mask.waterShare}% recorded`).toBeLessThan(0.5);
    }
  }
});

test('over the Statue of Liberty slot (low tier): on game land the photo\'s land shows and its harbour water does not', async ({ page }, info) => {
  await page.goto('/?test=1');
  await expect(page.locator('.mode-free')).toBeVisible();
  const out = await page.evaluate(async () => {
    const THREE = await import('three');
    const at = (/** @type {string} */ path) => import(path);
    const { buildGroundMaterial } = /** @type {typeof import('../js/view/ground-material.js')} */ (await at('/js/view/ground-material.js'));
    const { loadPatch } = /** @type {typeof import('../js/view/patch-cache.js')} */ (await at('/js/view/patch-cache.js'));
    const { PATCH_SLOTS } = /** @type {typeof import('../js/world/ground-layout.js')} */ (await at('/js/world/ground-layout.js'));
    const { WATER_LEVEL, heightAt } = /** @type {typeof import('../js/world/terrain.js')} */ (await at('/js/world/terrain.js'));
    const index = PATCH_SLOTS.findIndex((s) => s.landmarkId === 'liberty');
    const slot = PATCH_SLOTS[index];
    if (!slot) throw new Error('no liberty slot');
    const layer = await loadPatch('assets/patches/liberty.webp', window);
    if (!layer) throw new Error('the liberty patch did not load');
    // The painted map: one field green (0x6f9447), so whatever is not that colour is the photo.
    const MAP = /** @type {const} */ ([0x6f, 0x94, 0x47]);
    const map = new Uint8Array(1024 * 1024 * 4);
    for (let i = 0; i < map.length; i += 4) map.set(MAP, i);
    const ground = buildGroundMaterial({ size: 1024, metresPerTexel: 24000 / 1024, data: map }, new Uint8Array(256 * 256 * 4), 'low');
    ground.setPatches(PATCH_SLOTS.map((_, i) => (i === index ? layer : null)));
    // The slot's real ground: a 10 m grid at the terrain's heights (drawn axes x, y, -z).
    const geo = new THREE.PlaneGeometry(2000, 2000, 200, 200).rotateX(-Math.PI / 2);
    const pos = geo.attributes['position'];
    if (!pos) throw new Error('no positions');
    for (let i = 0; i < pos.count; i++) {
      const x = slot.x + pos.getX(i);
      const z = slot.z - pos.getZ(i); // north
      pos.setXYZ(i, x, heightAt(x, z), -z);
    }
    const N = 200; // 10 m per pixel
    const canvas = document.createElement('canvas');
    canvas.width = N;
    canvas.height = N;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(N, N, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI)); // Lambert divides by pi: the colour then draws as is
    scene.add(new THREE.Mesh(geo, ground.material));
    const camera = new THREE.OrthographicCamera(-1000, 1000, 1000, -1000, 1, 5000);
    camera.up.set(0, 0, -1); // screen up is north
    camera.position.set(slot.x, 2000, -slot.z);
    camera.lookAt(slot.x, 0, -slot.z);
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    const buf = new Uint8Array(N * N * 4);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    renderer.dispose();
    let land = 0;
    let blue = 0;
    let photo = 0;
    let wet = 0;
    for (let row = 0; row < N; row++) {
      for (let c = 0; c < N; c++) {
        const e = (c + 0.5) * 10 - 1000; // metres east of the slot centre
        const n = (row + 0.5) * 10 - 1000; // readPixels row 0 is the bottom (south) row
        if (Math.max(Math.abs(e), Math.abs(n)) > 840) continue; // the patch's full-weight square only
        if (heightAt(slot.x + e, slot.z + n) < WATER_LEVEL + 4) { wet++; continue; } // game water and its shore: not counted
        const k = (row * N + c) * 4;
        const [r = 0, g = 0, b = 0] = [buf[k], buf[k + 1], buf[k + 2]];
        land++;
        if (b > r) blue++; // blue or turquoise: harbour water (the field green, and every mix of it with photo land, has less blue than red)
        if (Math.abs(r - MAP[0]) + Math.abs(g - MAP[1]) + Math.abs(b - MAP[2]) > 30) photo++;
      }
    }
    return { land, blue, photo, wet };
  });
  info.annotations.push({ type: 'liberty', description: JSON.stringify(out) });
  // The owner's numbers: the slot is about 91% game land, the photo about 90% harbour water.
  expect(out.land).toBeGreaterThan(0.8 * (out.land + out.wet));
  expect(out.blue / out.land, `${out.blue} of ${out.land} game-land pixels show blue or turquoise photo water`).toBeLessThan(0.02);
  expect(out.photo / out.land, `${out.photo} of ${out.land} game-land pixels show the photo`).toBeGreaterThan(0.03);
});
