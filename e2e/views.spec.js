// Camera views in a real browser (#107, feature request #78): the view button (≥ 48 px, an icon
// and a label, clear of the other controls) and the V key cycle cockpit → chase → side →
// top-down → cockpit; each view draws from a different camera pose; tapping never changes the
// flight; and a flight with the views switched mid-flight ends exactly where the same flight
// with no switching does. Runs on the ?test=1 manual clock, with no console error.
import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */

const ORDER = ['cockpit', 'chase', 'side', 'top-down', 'cockpit'];

/**
 * Runs `seconds` of the manual clock (0 just draws) and reads the sim back.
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
 * A free flight with a fixed pilot (full throttle, a gentle climb and turn), so two page loads
 * fly the same inputs. Collects console errors and page errors into `errors`.
 * @param {Page} page
 * @param {string[]} errors
 */
async function startFlight(page, errors) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?mode=free&test=1');
  await page.waitForFunction(() => 'pqk' in window);
  await page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.setPilot((s) => ({ throttle: 1, pitch: s.speed > 40 ? 0.35 : 0, bank: s.onGround ? 0 : 0.2, flaps: false, gear: true }));
  });
}

/** @param {import('../types/contracts.js').CameraPose | null} a @param {import('../types/contracts.js').CameraPose | null} b */
const moved = (a, b) => (a && b ? Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z) : 0);

test('the view button: ≥ 48 px, an icon and a label, clear of the other controls', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  await startFlight(page, errors);
  const btn = page.locator('.view-button');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('aria-label', /.+/);
  await expect(btn.locator('.view-icon')).not.toBeEmpty();
  await expect(btn.locator('.view-label')).not.toBeEmpty();
  const box = await btn.boundingBox();
  expect(box, 'laid out').not.toBeNull();
  if (!box) return;
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeGreaterThanOrEqual(48);
  for (const other of ['.sun-button', '#controls .control', '#target-card']) {
    for (const b of await page.locator(other).all()) {
      if (!(await b.isVisible())) continue;
      const o = await b.boundingBox();
      if (!o) continue;
      const overlap = box.x < o.x + o.width && o.x < box.x + box.width && box.y < o.y + o.height && o.y < box.y + box.height;
      expect(overlap, `the view button overlaps ${other}`).toBe(false);
    }
  }
  expect(errors).toEqual([]);
});

test('tap the view button 4 times: the flight is unchanged and each view has its own camera', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  await startFlight(page, errors);
  const before = await advance(page, 20); // airborne
  expect(before.vehicle.onGround, 'airborne after 20 s').toBe(false);
  expect(before.view).toBe('cockpit');
  /** @type {Array<import('../types/contracts.js').CameraPose | null>} */
  const poses = [before.camera];
  const btn = page.locator('.view-button');
  for (let i = 1; i <= 4; i++) {
    await btn.click();
    const snap = await advance(page, 0); // draw the frame, no fixed step
    expect(snap.view, `tap ${i}`).toBe(ORDER[i]);
    await expect(btn).toHaveAttribute('data-view', /** @type {string} */ (ORDER[i]));
    expect(snap.vehicle, `tap ${i}: the flight state is unchanged`).toEqual(before.vehicle);
    expect(snap.stepId).toBe(before.stepId);
    poses.push(snap.camera);
  }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      expect(moved(poses[i] ?? null, poses[j] ?? null), `${ORDER[i]} and ${ORDER[j]} draw from different places`).toBeGreaterThan(1);
    }
  }
  expect(poses[4], 'four taps are back in the cockpit').toEqual(poses[0]);
  await page.screenshot({ path: `test-results/views-${test.info().project.name}.png` });
  expect(errors).toEqual([]);
});

test('the V key cycles the views too', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  await startFlight(page, errors);
  await advance(page, 1);
  for (let i = 1; i <= 4; i++) {
    await page.keyboard.press('v');
    // The keys are read each fixed step: the first sees the press, the second the key let go
    // (as F and G, one flip per press needs a read with the key up in between).
    const snap = await advance(page, 2 / 60);
    expect(snap.view, `press ${i}`).toBe(ORDER[i]);
    await expect(page.locator('.view-button')).toHaveAttribute('data-view', /** @type {string} */ (ORDER[i]));
  }
  expect(errors).toEqual([]);
});

test('switching views mid-flight: the same flight as never switching', async ({ context }) => {
  /** @param {boolean} switching */
  const fly = async (switching) => {
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    await startFlight(page, errors);
    for (let i = 0; i < 12; i++) {
      await advance(page, 2.5);
      if (switching) await page.locator('.view-button').click();
    }
    const snap = await advance(page, 2.5);
    await page.close();
    return { snap, errors };
  };
  const plain = await fly(false);
  const switched = await fly(true);
  expect(switched.snap.view).toBe('cockpit'); // 12 taps: three times round
  expect(switched.snap.vehicle).toEqual(plain.snap.vehicle);
  expect(switched.snap.stepId).toBe(plain.snap.stepId);
  expect(switched.snap.seconds).toBe(plain.snap.seconds);
  expect(plain.snap.vehicle.onGround, 'the flight flew').toBe(false);
  expect([...plain.errors, ...switched.errors]).toEqual([]);
});
