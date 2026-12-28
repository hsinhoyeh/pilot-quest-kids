// Harbor world e2e (#69, ship slice 3): the ship flight renders the water, the harbor and the
// cruise ship in both quality tiers in a real browser (software WebGL), with no console error
// (a broken wave shader would log one) and no request to another origin. The ship is switched
// on by the test-only flag ?test=1&ship=1 (the registry keeps it unavailable until #72).
// Frame rate is not measured here: no CI runner is a tablet (verification ticket #2).
import { expect, test } from '@playwright/test';

/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */

for (const tier of ['high', 'low']) {
  test(`ship in the harbor (${tier} tier): renders, sails, no console error, no other origin`, async ({ page, baseURL }, info) => {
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

    await page.goto(`/?test=1&ship=1&tier=${tier}`);
    await page.locator('.vehicle-card[data-vehicle="ship"]').click();
    await page.locator('.mode-free').click();
    await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
    await expect(page.locator('canvas#view')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`harbor-${tier}-1-spawn.png`) });

    // Full ahead for 20 s: the ship leaves the quay, out to sea.
    const snap = await page.evaluate(() => {
      const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
      const start = hook.snapshot().vehicle.pos;
      hook.setPilot(() => ({ throttle: 1, pitch: 0, bank: 0, flaps: false, gear: false }));
      hook.advance(20);
      return { start, now: hook.snapshot() };
    });
    expect(snap.now.vehicle.pos.x).toBeLessThan(snap.start.x - 50); // west, out of the harbor
    await page.screenshot({ path: info.outputPath(`harbor-${tier}-2-sailing.png`) });

    // Hard right, back toward the coast: the quay, the berths and the ship pads' landmarks.
    await page.evaluate(() => {
      const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
      hook.setPilot(() => ({ throttle: 0.6, pitch: 0, bank: 1, flaps: false, gear: false }));
      hook.advance(32);
    });
    await page.screenshot({ path: info.outputPath(`harbor-${tier}-3-coast.png`) });

    expect(errors, errors.join('\n')).toEqual([]);
    expect(foreign, foreign.join('\n')).toEqual([]);
  });
}
