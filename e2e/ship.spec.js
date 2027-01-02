// Happy-path ship e2e (#72, ship slice 6): start screen → ship → mission → cast off with the
// real throttle slider → sail from the harbor → dock at the target's ship pad → stamp on the
// passport, and still there after a reload. The manual clock of the ?test=1 hook is moved
// forward; after the cast-off the scripted child (test/support/ship-child.js, the same one the
// Node golden test sails with) takes the helm through setPilot, reading only the co-pilot's
// step and the HUD arrow. Every step takes a screenshot (test-results/), the /qa-e2e-test
// shape. The co-pilot bubble (each step's zh-TW prompt) and the HUD speed gauge are asserted
// on the page, not only the snapshot (#59: the bubble and the HUD wiring), and the run has no
// console error and no request to another origin.
import { expectDrawnArrow } from './support/drawn-arrow.js';
import { expect, test } from './support/test.js';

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
 * Asserts the co-pilot bubble shows the zh-TW prompt for `key`. The prompt carries zhuyin
 * ruby, so the expected text is built in the page with the app's own i18n on a spare element.
 * @param {Page} page
 * @param {string} key a co-pilot StringKey, e.g. cp_ship_castOff
 */
async function expectPrompt(page, key) {
  const expected = await page.evaluate(async (k) => {
    const url = '/js/i18n/i18n.js';
    /** @type {{ createI18n: (lang: 'zh-tw') => { set: (el: HTMLElement, key: string) => void } }} */
    const i18n = await import(url);
    const el = document.createElement('p');
    i18n.createI18n('zh-tw').set(el, k);
    return el.textContent ?? '';
  }, key);
  expect(expected, `${key} has a zh-TW string`).not.toBe(key);
  await expect(page.locator('#copilot .copilot-prompt'), `bubble shows ${key}`).toHaveText(expected);
}

test('happy path ship: start → ship → mission → cast off → sail from the harbor → dock → stamp on passport after reload', async ({ page, baseURL }, info) => {
  test.setTimeout(360_000); // CI runners render SwiftShader slowly
  let shot = 0;
  /** @param {string} name */
  const screenshot = (name) => page.screenshot({ path: info.outputPath(`${++shot}-${name}.png`) });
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

  // 1. Start screen, zh-TW by default. The real registry offers the ship (#72): no override.
  await page.goto('/?test=1');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant-TW');
  await screenshot('start');

  // 2. The ship, then Mission: one tap each.
  const card = page.locator('.vehicle-card[data-vehicle="ship"]');
  await expect(card).toBeEnabled();
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await screenshot('ship-picked');
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  await expect(page.locator('#target-card')).toBeVisible();
  // The ship's card says "Sail to" (#91), not "Fly to"; the zh-TW label carries zhuyin ruby.
  await expect(page.locator('#target-card .target-label')).toContainText('開');
  await expect(page.locator('#target-card .target-label')).toContainText('船');
  await expect(page.locator('#target-card .target-label')).not.toContainText('飛');
  let snap = await advance(page, 0);
  expect(snap.stepId).toBe('castOff');
  expect(snap.mission?.target).toBe('sydney'); // the first ship landmark without a stamp
  await expectPrompt(page, 'cp_ship_castOff');
  const speedGauge = page.locator('#hud .gauge-speed');
  await expect(speedGauge).toHaveAttribute('role', 'meter');
  await expect(speedGauge).toHaveAttribute('aria-valuenow', '0');
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/); // a harbor speed
  await screenshot('mission-in-harbor');

  // 3. Cast off with the real throttle slider: push it up a little (about half way).
  const track = await page.locator('#controls .throttle-track').boundingBox();
  expect(track).not.toBeNull();
  const x = (track?.x ?? 0) + (track?.width ?? 0) / 2;
  const bottom = (track?.y ?? 0) + (track?.height ?? 0) - 2;
  await page.mouse.move(x, bottom);
  await page.mouse.down();
  await page.mouse.move(x, bottom - (track?.height ?? 0) * 0.5, { steps: 5 });
  await page.mouse.up();
  snap = await advanceUntil(page, (s) => s.stepId === 'leaveHarbor', 5, 0.1);
  await expectPrompt(page, 'cp_ship_leaveHarbor'); // castOff → leaveHarbor pins the per-step update
  snap = await advanceUntil(page, (s) => s.vehicle.speed > 2, 30);
  expect(Number(await speedGauge.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(2);
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/);
  await screenshot('sailing-out-of-harbor');

  // 4. The scripted child takes the helm: the prompts and the HUD arrow only.
  await page.evaluate(async () => {
    const childUrl = '/test/support/ship-child.js';
    const missionUrl = '/js/core/mission.js';
    const shipUrl = '/js/vehicles/ship/index.js';
    /** @type {typeof import('../test/support/ship-child.js')} */
    const { scriptedChild } = await import(childUrl);
    /** @type {typeof import('../js/core/mission.js')} */
    const { missionArrow } = await import(missionUrl);
    /** @type {typeof import('../js/vehicles/ship/index.js')} */
    const { shipArrowTarget } = await import(shipUrl);
    const child = scriptedChild(1);
    /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk.setPilot(
      (s, stepId, mission) => child(stepId, missionArrow(mission, s, shipArrowTarget)),
    );
  });
  snap = await advanceUntil(page, (s) => s.phase === 'cruise', 120, 1);
  await expectPrompt(page, snap.stepId === 'turnToTarget' ? 'cp_ship_turnToTarget' : 'cp_ship_sailToTarget');
  snap = await advanceUntil(page, (s) => s.stepId === 'sailToTarget', 60, 0.5);
  await expectPrompt(page, 'cp_ship_sailToTarget');
  await expectDrawnArrow(page, 'ship'); // the card leads to the dock, not the landmark (#90)
  await screenshot('sail-to-dock');

  // 5. On the dock's approach the docking steps start: slow down to the green zone.
  snap = await advanceUntil(page, (s) => s.phase === 'landing', 420, 1);
  expect(snap.stepId).toBe('slowDown');
  await expectPrompt(page, 'cp_ship_slowDown');
  await screenshot('dock-slow-down');
  snap = await advanceUntil(page, (s) => s.stepId === 'dock', 180, 0.5);
  await expectPrompt(page, 'cp_ship_dock');
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/); // a soft dock's speed
  await expectDrawnArrow(page, 'ship');
  await screenshot('dock-gliding-in');

  // 6. A soft dock at Sydney's pad: the stamp is awarded.
  snap = await advanceUntil(page, (s) => s.mission?.awarded !== null, 180, 0.5);
  expect(snap.mission?.awarded).toBe('sydney');
  await screenshot('docked');

  // 7. Stopped in the berth: the flight ends on the passport, with the new stamp.
  await advanceUntil(page, (s) => s.vehicle.speed <= 0.5, 120, 0.5);
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#flight')).toBeHidden();
  await expect(page.locator('#passport .stamp-new[data-landmark="sydney"]')).toBeVisible();
  await screenshot('stamp-on-passport');

  // 7b. Back on the passport reloads the page; the ship stays the chosen vehicle (#92).
  await page.locator('#passport .back-button').click();
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'false');
  await screenshot('back-keeps-ship');

  // 8. After a reload the stamp is still on the passport (real localStorage), saved once.
  await page.goto('/');
  await expect(page.locator('#start')).toBeVisible();
  await page.locator('.passport-button').click();
  await expect(page.locator('#passport .stamp-got[data-landmark="sydney"]')).toBeVisible();
  const saved = JSON.parse((await page.evaluate(() => localStorage.getItem('pqk_save'))) ?? '{}');
  expect(saved.stamps).toEqual(['sydney']);
  await screenshot('passport-after-reload');

  expect(errors, errors.join('\n')).toEqual([]);
  expect(foreign, foreign.join('\n')).toEqual([]);
});
