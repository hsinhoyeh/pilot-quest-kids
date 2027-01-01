// Textured ground e2e (map look design, Test strategy §6; slice G1 #233): in a real browser
// (software WebGL) the terrain draws the painted ground map at the tier's size, with the detail
// texture only in the high tier, in both quality tiers, with no console error (a shader that
// fails to compile logs one) and no request to another origin. readPixels reads real canvas
// bytes, top row first. The known-spot colours and the steady far ground come in later slices (G6, G4).
import { expect, test } from '@playwright/test';

/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */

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

// #269: the column checks above only show that blocks and single pixels agree; a readPixels that
// counted rows from the bottom everywhere would pass them. The browser's own copy of the canvas
// (drawImage into a 2D canvas, whose (0, 0) is the top left by definition) pins the origin.
test('readPixels counts from the top left of the canvas', async ({ page }) => {
  await page.goto('/?test=1&mode=free&tier=low');
  await expect(page.locator('canvas#view')).toBeVisible();
  const out = await page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(1);
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector('canvas#view'));
    const { width, height } = canvas;
    // A block away from every edge and from the middle, so an offset from the wrong side shows.
    const x = Math.floor(width / 8);
    const y = Math.floor(height / 8);
    const w = Math.floor(width / 2);
    const h = Math.floor(height / 2);
    const got = hook.readPixels(x, y, w, h);
    // Same task as readPixels' redraw, so the drawing buffer still holds that frame.
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = /** @type {CanvasRenderingContext2D} */ (copy.getContext('2d'));
    ctx.drawImage(canvas, 0, 0);
    /** Share of bytes more than 2 apart between got and the copy's pixels, row r taken from rowOf(r). */
    const differing = (/** @type {Uint8ClampedArray} */ want, /** @type {(r: number) => number} */ rowOf) => {
      let n = 0;
      for (let r = 0; r < h; r++) {
        for (let i = 0; i < w * 4; i++) {
          if (Math.abs((got[r * w * 4 + i] ?? -99) - (want[rowOf(r) * w * 4 + i] ?? 99)) > 2) n++;
        }
      }
      return n / (w * h * 4);
    };
    const topLeft = ctx.getImageData(x, y, w, h).data;
    const bottomLeft = ctx.getImageData(x, height - y - h, w, h).data;
    return {
      length: got.length, want: w * h * 4,
      fromTop: differing(topLeft, (r) => r),
      fromBottom: differing(bottomLeft, (r) => h - 1 - r),
    };
  });
  expect(out.length).toBe(out.want);
  expect(out.fromTop).toBeLessThan(0.001);
  // The frame is not the same upside down, so the match above tells the two origins apart.
  expect(out.fromBottom).toBeGreaterThan(0.05);
});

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
