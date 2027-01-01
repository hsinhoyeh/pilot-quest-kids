// Textured ground e2e (map look design, Test strategy §6; slice G1 #233): in a real browser
// (software WebGL) the terrain draws the painted ground map at the tier's size, with the detail
// texture only in the high tier, in both quality tiers, with no console error (a shader that
// fails to compile logs one) and no request to another origin. readPixels reads real canvas
// bytes, top row first. Slice G4 (#236) adds the steady far ground and G5 (#237) the close-up
// detail check below; the known-spot colours come in G6.
import { expect, test } from '@playwright/test';
import { RUNWAY, WORLD } from '../js/world/terrain.js';

/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */

/**
 * Collects console errors and requests to another origin.
 * @param {import('@playwright/test').Page} page
 * @param {string | undefined} baseURL
 */
function watch(page, baseURL) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const foreign = [];
  const origin = new URL(baseURL ?? 'http://127.0.0.1:8123').origin;
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin) foreign.push(r.url());
  });
  return { errors, foreign };
}

const WANT = /** @type {const} */ ({ high: { mapSize: 2048, detail: true }, low: { mapSize: 1024, detail: false } });

for (const tier of /** @type {const} */ (['high', 'low'])) {
  test(`the ground has a map (${tier} tier): a ?mode= link paints it at flight start`, async ({ page, baseURL }, info) => {
    const seen = watch(page, baseURL);
    await page.goto(`/?test=1&mode=free&tier=${tier}`);
    await expect(page.locator('canvas#view')).toBeVisible();
    const out = await page.evaluate(() => {
      const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
      hook.advance(1);
      // A one-pixel column down the middle of the drawing buffer, and its top and bottom pixels
      // read on their own: the column comes back top row first.
      const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas#view'));
      const x = Math.floor(canvas.width / 2);
      const h = canvas.height;
      return {
        ground: hook.snapshot().ground, pixels: hook.readPixels(0, 0, 5, 5),
        column: hook.readPixels(x, 0, 1, h), top: hook.readPixels(x, 0, 1, 1), bottom: hook.readPixels(x, h - 1, 1, 1), h,
      };
    });
    await page.screenshot({ path: info.outputPath(`ground-${tier}-1-flight-start.png`) });
    expect(out.ground).not.toBeNull();
    expect(out.ground?.mapSize).toBe(WANT[tier].mapSize);
    expect(out.ground?.detail).toBe(WANT[tier].detail);
    expect(out.ground?.anisotropy).toBeGreaterThanOrEqual(1);
    expect(out.ground?.anisotropy).toBeLessThanOrEqual(tier === 'high' ? 8 : 4);
    // A 5 × 5 block is 100 bytes; the canvas is opaque, so every alpha byte is 255 (a read
    // of nothing, or of a cleared buffer, gives no bytes or zeros).
    expect(out.pixels.length).toBe(100);
    for (let i = 3; i < 100; i += 4) expect(out.pixels[i]).toBe(255);
    expect(out.column.length).toBe(out.h * 4);
    expect(out.top).not.toEqual(out.bottom); // sky above, the plane and the ground below
    expect(out.column.slice(0, 4)).toEqual(out.top);
    expect(out.column.slice(-4)).toEqual(out.bottom);
    expect(seen.errors, seen.errors.join('\n')).toEqual([]);
    expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
  });
}

test('the ground has a map when the flight starts from the start screen (the prewarm path)',async ({ page, baseURL }, info) => {
  const seen = watch(page, baseURL);
  await page.goto('/?test=1&tier=high');
  await expect(page.locator('.mode-free')).toBeVisible();
  await page.screenshot({ path: info.outputPath('ground-start-1-start-screen.png') });
  await page.locator('.mode-free').click();
  await expect(page.locator('canvas#view')).toBeVisible();
  const ground = await page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(1);
    return hook.snapshot().ground;
  });
  await page.screenshot({ path: info.outputPath('ground-start-2-flight.png') });
  expect(ground?.mapSize).toBe(2048);
  expect(ground?.detail).toBe(true);
  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});

// ---- steady far ground (map look design, Test strategy §6; slice G4 #236) -------------------
// Two frames one fixed step apart (1/60 s: under 1 m of travel at 58 m/s, a fraction of a pixel
// 1.5 km away), read straight off the canvas. A pixel "flips" when its luma (0.299 R + 0.587 G
// + 0.114 B) changes by more than 48 of 255. The plane flies itself (golden-pilot.js's steer and
// holdAltitude), then the frames are read level and straight with the wings level, so the view
// does not turn between them. The oracles are the design's literals: 1.5 km, 48/255, at most 1 %.
// Two regions: at cruise, every pixel in the rows between the ground 1.5 km ahead and the
// horizon (the coast is in them); on the final approach, the runway's screen box (the strip, its
// marks and the outline, plus 2 px).
// What it guards, on CI's software GPU (SwiftShader): at cruise, the colour agreement between
// the water and the seabed at the coast (with the water tinted over the map again, the desktop
// cruise case goes over 1 %); on the approach, a smoke check that the runway stays steady. It
// cannot see decal depth fights or texture sparkle there: SwiftShader's depth buffer and
// rasteriser are not the tablet's and barely fight, and the soft painted map changes too little
// between neighbouring texels. The polygon offsets and the water wiring are proved by the view
// tests (test/ground-view.test.js); the flicker itself is checked on the tablet (the release
// verification ticket's row).

const FLIP_LUMA = 48;
const MAX_FLIP_SHARE = 0.01;

/**
 * One leg of the flight: hold `alt` and fly `heading`, or toward the point `toward` (sim x, z),
 * until the plane is north (`above`) or south of `untilZ`.
 * @typedef {{ alt: number; heading: number; toward: readonly [number, number] | null; untilZ: number; above: boolean }} Leg
 */

/**
 * Takes off (cockpit view) and flies `legs`, then `settle` more seconds on the last leg.
 * @param {import('@playwright/test').Page} page
 * @param {readonly Leg[]} legs
 * @param {number} settle simulated seconds
 * @returns {Promise<{ snap: TestSnapshot; W: number; H: number }>}
 */
async function fly(page, legs, settle) {
  return page.evaluate(async ({ legs, settle }) => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    const url = '/test/support/golden-pilot.js';
    /** @type {{ takeoffPilot: (s: import('../types/contracts.js').PlaneState, stepId: string) => import('../types/contracts.js').ControlInput; steer: (s: import('../types/contracts.js').PlaneState, heading: number) => number; holdAltitude: (s: import('../types/contracts.js').PlaneState, alt: number) => number }} */
    const gp = await import(url);
    let k = 0;
    const leg = () => /** @type {Leg} */ (legs[Math.min(k, legs.length - 1)]);
    hook.setPilot((v) => {
      const s = /** @type {import('../types/contracts.js').PlaneState} */ (v);
      if (s.onGround || s.pos.y < 40) return gp.takeoffPilot(s, 'gearUp');
      const l = leg();
      const heading = l.toward === null ? l.heading : Math.atan2(l.toward[0] - s.pos.x, l.toward[1] - s.pos.z);
      return { throttle: 0.65 + 0.008 * (58 - s.speed), pitch: gp.holdAltitude(s, l.alt), bank: gp.steer(s, heading), flaps: false, gear: false };
    });
    for (let t = 0; t < 900 && k < legs.length; t += 2) {
      hook.advance(2);
      const z = hook.snapshot().vehicle.pos.z;
      if (leg().above ? z >= leg().untilZ : z <= leg().untilZ) k++;
    }
    k = legs.length - 1;
    for (let t = 0; t < settle; t++) hook.advance(1);
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas#view'));
    return { snap: hook.snapshot(), W: canvas.width, H: canvas.height };
  }, { legs, settle });
}

/**
 * The canvas pixel of a point in sim axes (x east, y up, z north), through the matrices the
 * page's camera drew with.
 * @param {NonNullable<TestSnapshot['rendered']>} cam
 * @param {number} W
 * @param {number} H
 * @param {{ x: number; y: number; z: number }} p
 */
function toPixel(cam, W, H, p) {
  /** @type {(m: readonly number[], v: readonly number[]) => number[]} column-major 4 × 4 times a vector */
  const mul = (m, v) => [0, 1, 2, 3].map((i) => [0, 1, 2, 3].reduce((sum, j) => sum + (m[4 * j + i] ?? 0) * (v[j] ?? 0), 0));
  const [cx = 0, cy = 0, , cw = 1] = mul(cam.projection, mul(cam.worldInverse, [p.x, p.y, -p.z, 1]));
  return { px: ((cx / cw + 1) / 2) * W, py: ((1 - cy / cw) / 2) * H };
}

/**
 * The region the case reads, as a canvas box (x0..x1, y0..y1, top row 0, end exclusive).
 * @param {'far-rows' | 'runway'} region
 * @param {TestSnapshot} snap
 * @param {number} W
 * @param {number} H
 */
function regionBox(region, snap, W, H) {
  const cam = snap.rendered;
  const pose = snap.camera;
  if (!cam || !pose) throw new Error('no frame drawn');
  if (region === 'far-rows') {
    const fx = pose.target.x - pose.pos.x;
    const fz = pose.target.z - pose.pos.z;
    const fl = Math.hypot(fx, fz);
    const [dx, dz] = [fx / fl, fz / fl];
    const gx = pose.pos.x + dx * 1500;
    const gz = pose.pos.z + dz * 1500;
    const near = toPixel(cam, W, H, { x: gx, y: WORLD.heightAt(gx, gz), z: gz }); // the ground 1.5 km ahead
    const horizon = toPixel(cam, W, H, { x: pose.pos.x + dx * 29000, y: pose.pos.y, z: pose.pos.z + dz * 29000 }); // level with the eye, far ahead
    return { x0: 0, x1: W, y0: Math.max(0, Math.ceil(horizon.py)), y1: Math.min(H, Math.floor(near.py)) };
  }
  const hw = RUNWAY.width / 2 + 1.5;
  const hl = RUNWAY.length / 2 + 1.5;
  const pts = [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([x = 0, z = 0]) => toPixel(cam, W, H, { x, y: 0.12, z }));
  return {
    x0: Math.max(0, Math.floor(Math.min(...pts.map((p) => p.px))) - 2), x1: Math.min(W, Math.ceil(Math.max(...pts.map((p) => p.px))) + 2),
    y0: Math.max(0, Math.floor(Math.min(...pts.map((p) => p.py))) - 2), y1: Math.min(H, Math.ceil(Math.max(...pts.map((p) => p.py))) + 2),
  };
}

/**
 * Reads `box` twice, one fixed step apart, and counts the pixels whose luma changes by more than FLIP_LUMA.
 * @param {import('@playwright/test').Page} page
 * @param {{ x0: number; x1: number; y0: number; y1: number }} box
 */
async function countFlips(page, box) {
  return page.evaluate(({ box, flipLuma }) => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    const w = box.x1 - box.x0;
    const h = box.y1 - box.y0;
    const t0 = hook.snapshot().seconds;
    const a = hook.readPixels(box.x0, box.y0, w, h);
    hook.advance(1 / 60);
    const b = hook.readPixels(box.x0, box.y0, w, h);
    const after = hook.snapshot();
    /** @type {(px: number[], i: number) => number} */
    const luma = (px, i) => 0.299 * (px[i] ?? 0) + 0.587 * (px[i + 1] ?? 0) + 0.114 * (px[i + 2] ?? 0);
    let flips = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(luma(a, i) - luma(b, i)) > flipLuma) flips++;
    return { flips, n: a.length / 4, steps: Math.round((after.seconds - t0) * 60), bank: after.vehicle.bank, view: after.view };
  }, { box, flipLuma: FLIP_LUMA });
}

const CASES = /** @type {const} */ ([
  {
    name: 'cruise at 500 m toward the north coast, ground 1.5 km and more ahead',
    region: 'far-rows',
    legs: [{ alt: 500, heading: 0, toward: null, untilZ: 7000, above: true }],
    settle: 6,
    /** @param {TestSnapshot} snap */
    where: (snap) => {
      expect(Math.abs(snap.vehicle.pos.y - 500)).toBeLessThan(30);
      expect(10580 - snap.vehicle.pos.z).toBeGreaterThan(1500); // the coast, 10.58 km north on x = 0, is in the far rows
    },
  },
  {
    name: 'final approach, the runway centre about 3 km ahead',
    region: 'runway',
    legs: [
      { alt: 250, heading: 0, toward: null, untilZ: 6500, above: true },
      { alt: 170, heading: 0, toward: [0, 0], untilZ: 3150, above: false },
    ],
    settle: 0,
    /** @param {TestSnapshot} snap */
    where: (snap) => {
      const d = Math.hypot(snap.vehicle.pos.x, snap.vehicle.pos.z); // to the runway's centre
      expect(d).toBeGreaterThan(3000 - 200);
      expect(d).toBeLessThan(3000 + 300);
    },
  },
]);

for (const tier of /** @type {const} */ (['high', 'low'])) {
  for (const c of CASES) {
    test(`steady far ground (${tier} tier), ${c.name}: at most 1 % of pixels flip between frames 1/60 s apart`, async ({ page, baseURL }, info) => {
      test.setTimeout(120_000);
      const seen = watch(page, baseURL);
      await page.goto(`/?test=1&mode=free&tier=${tier}`);
      await expect(page.locator('canvas#view')).toBeVisible();
      const { snap, W, H } = await fly(page, c.legs, c.settle);
      c.where(snap);
      const box = regionBox(c.region, snap, W, H);
      const out = await countFlips(page, box);
      await page.screenshot({ path: info.outputPath(`steady-${tier}-${c.region}.png`) });
      const share = out.n === 0 ? 0 : out.flips / out.n;
      // The share, for the PR record (the design asks for it on the red-first run).
      console.log(`[steady far ground] ${info.project.name} ${tier} ${c.region}: ${out.flips}/${out.n} = ${(100 * share).toFixed(3)} % in ${JSON.stringify(box)}`);
      expect(out.view).toBe('cockpit');
      expect(out.steps).toBe(1);
      expect(Math.abs(out.bank)).toBeLessThan(0.05);
      expect(out.n).toBeGreaterThan(100);
      expect(share).toBeLessThanOrEqual(MAX_FLIP_SHARE);
      expect(seen.errors, seen.errors.join('\n')).toEqual([]);
    });
  }
}

// Map look G5 (#237): close-up detail. The plane stands on the runway at flight start; the ground
// beside it is within the detail's 450 m fade, so the high tier shows finer variation there than
// the low tier (which has the same ground without the detail texture).
/**
 * Mean absolute luma step between horizontal neighbours over a strip of grass beside the runway
 * (the strip the flight-start view shows left of the runway edge).
 * @param {import('@playwright/test').Page} page
 * @param {string} tier
 * @returns {Promise<number>}
 */
async function nearGroundGrain(page, tier) {
  await page.goto(`/?test=1&mode=free&tier=${tier}`);
  await expect(page.locator('canvas#view')).toBeVisible();
  return page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(0.5);
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas#view'));
    // The grass left of the runway edge: the strip between 51 % and 55 % of the height, the left tenth.
    const w = Math.floor(canvas.width / 10);
    const y0 = Math.floor(canvas.height * 0.51);
    const h = Math.floor(canvas.height * 0.04);
    const px = hook.readPixels(0, y0, w, h);
    let sum = 0;
    let n = 0;
    for (let r = 0; r < h; r++) {
      for (let c = 0; c < w - 1; c++) {
        const i = (r * w + c) * 4;
        const luma = (/** @type {number} */ k) => 0.2126 * (px[k] ?? 0) + 0.7152 * (px[k + 1] ?? 0) + 0.0722 * (px[k + 2] ?? 0);
        sum += Math.abs(luma(i) - luma(i + 4));
        n++;
      }
    }
    return sum / n;
  });
}

test('close-up detail: the ground beside the runway has more fine variation in the high tier than in the low tier', async ({ page, baseURL }, info) => {
  const seen = watch(page, baseURL);
  const high = await nearGroundGrain(page, 'high');
  await page.screenshot({ path: info.outputPath('ground-detail-1-high.png') });
  const low = await nearGroundGrain(page, 'low');
  await page.screenshot({ path: info.outputPath('ground-detail-2-low.png') });
  info.annotations.push({ type: 'grain', description: `high ${high.toFixed(3)}, low ${low.toFixed(3)} (mean luma step, 0..255)` });
  expect(high).toBeGreaterThan(low * 1.5);
  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});
