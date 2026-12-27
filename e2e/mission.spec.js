// Happy-path mission e2e (design doc, Test strategy §9; PRD S1–S7): start screen → airplane →
// mission → touch takeoff → cruise → fly-by → landing → stamp on the passport after a reload.
// Real taps on the start screen (zh-TW default) and real touch controls for the takeoff, with
// the manual clock of the ?test=1 hook moved forward. Cruise and landing hand over to the
// golden pilot (test/support/golden-pilot.js, the same one the Node mission test flies)
// through setPilot. Every step takes a screenshot (test-results/), the /qa-e2e-test shape.
import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */

// A Taiwanese tablet: the language picked on a first visit is zh-TW (with zhuyin).
test.use({ locale: 'zh-TW' });

/**
 * Runs `seconds` of the manual clock and reads the sim back.
 * @param {Page} page
 * @param {number} seconds
 * @returns {Promise<TestSnapshot>}
 */
function advance(page, seconds) {
  return page.evaluate((s) => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.advance(s);
    return hook.snapshot();
  }, seconds);
}

/**
 * Advances in `chunk`-second slices until `done` holds, at most `maxS` simulated seconds.
 * @param {Page} page
 * @param {(snap: TestSnapshot) => boolean} done
 * @param {number} maxS
 * @param {number} [chunk]
 * @returns {Promise<TestSnapshot>}
 */
async function advanceUntil(page, done, maxS, chunk = 0.5) {
  let snap = await advance(page, 0);
  for (let t = 0; t < maxS && !done(snap); t += chunk) snap = await advance(page, chunk);
  expect(done(snap), `reached within ${maxS} s (at ${snap.seconds.toFixed(1)} s, step ${snap.stepId})`).toBe(true);
  return snap;
}

/**
 * The centre of an element, for pointer presses.
 * @param {Page} page
 * @param {string} selector
 */
async function centre(page, selector) {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${selector} is laid out`).not.toBeNull();
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
}

test('happy path mission: start → airplane → mission → touch takeoff → cruise → fly-by → landing → stamp on passport after reload', async ({ page }, info) => {
  test.setTimeout(360_000); // ~1 min locally; CI runners render SwiftShader slower
  let shot = 0;
  /** @param {string} name */
  const screenshot = (name) => page.screenshot({ path: info.outputPath(`${++shot}-${name}.png`) });

  // 1. Start screen, zh-TW by default.
  await page.goto('/?test=1');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant-TW');
  await screenshot('start');

  // 2. Airplane, then Mission: one tap each.
  await page.locator('.vehicle-card[data-vehicle="airplane"]').click();
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toBeVisible();
  await expect(page.locator('#target-card')).toBeVisible();
  let snap = await advance(page, 0);
  expect(snap.stepId).toBe('throttleUp');
  expect(snap.mission?.target).toBe('taipei101');
  await screenshot('mission-on-runway');

  // 3. Takeoff with the real touch controls: throttle slider to the top...
  const track = await page.locator('#controls .throttle-track').boundingBox();
  expect(track).not.toBeNull();
  const x = (track?.x ?? 0) + (track?.width ?? 0) / 2;
  await page.mouse.move(x, (track?.y ?? 0) + (track?.height ?? 0) - 2);
  await page.mouse.down();
  await page.mouse.move(x, (track?.y ?? 0) + 1, { steps: 5 });
  await page.mouse.up();
  await advance(page, 0.1); // the slider shows the input the loop mapped, on the next draw
  await expect(page.locator('#controls [data-control="throttle"]')).toHaveAttribute('aria-valuenow', /^(9\d|100)$/);
  snap = await advanceUntil(page, (s) => s.stepId === 'pullUp', 30);
  await screenshot('takeoff-roll-speed-green');

  // ...hold the up button until the plane climbs...
  const up = await centre(page, '#controls [data-control="up"]');
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  snap = await advanceUntil(page, (s) => !s.vehicle.onGround && s.vehicle.pos.y > 40, 20);
  await page.mouse.up();
  expect(snap.stepId).toBe('gearUp');
  await screenshot('takeoff-climbing');

  // ...and tap the gear toggle: the takeoff steps are done.
  // A tap: press, a tenth of a second on the manual clock (the loop reads presses per step), release.
  const gear = await centre(page, '#controls [data-control="gear"]');
  await page.mouse.move(gear.x, gear.y);
  await page.mouse.down();
  await advance(page, 0.1);
  await page.mouse.up();
  await advance(page, 0.1);
  await expect(page.locator('#controls [data-control="gear"]')).toHaveAttribute('aria-pressed', 'false');
  snap = await advanceUntil(page, (s) => s.phase !== 'takeoff', 20);
  expect(snap.vehicle.onGround).toBe(false);
  await screenshot('takeoff-done-gear-up');

  // 4. Cruise: the golden pilot takes the stick and flies to the landmark on the card.
  await page.evaluate(async () => {
    const url = '/test/support/golden-pilot.js';
    /** @type {{ missionPilot: (seed: number) => import('../js/app/test-hook.js').TestPilot }} */
    const golden = await import(url);
    /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk.setPilot(golden.missionPilot(1));
  });
  snap = await advanceUntil(page, (s) => s.mission?.flownBy === true, 300, 2);
  await screenshot('cruise-fly-by');

  // 5. Fly-by: the celebration names the landmark and tells its fact.
  await expect(page.locator('#flyby')).toBeVisible();
  await expect(page.locator('#flyby .flyby-name')).toContainText('101');
  await expect(page.locator('#flyby .flyby-fact')).not.toBeEmpty();
  expect(snap.mission?.heading).toBe('home');

  // 6. Landing: home, a soft touchdown on the runway, and the stamp awarded once stopped.
  snap = await advanceUntil(page, (s) => s.mission?.awarded !== null && s.vehicle.onGround, 420, 2);
  expect(snap.mission?.awarded).toBe('taipei101');
  await screenshot('landing-touchdown');

  // 7. Stopped: the passport shows the new stamp.
  snap = await advanceUntil(page, (s) => s.vehicle.onGround && s.vehicle.speed <= 5, 90, 1);
  expect(page.url()).toContain('test=1');
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#flight')).toBeHidden();
  await expect(page.locator('#passport .stamp-new[data-landmark="taipei101"]')).toBeVisible();
  await screenshot('stamp-on-passport');

  // 8. After a reload the stamp is still on the passport (real localStorage).
  await page.goto('/');
  await expect(page.locator('#start')).toBeVisible();
  await page.locator('.passport-button').click();
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#passport .stamp-got[data-landmark="taipei101"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pqk_save'))).toContain('taipei101');
  await screenshot('passport-after-reload');
});
