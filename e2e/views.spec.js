// Camera views in a real browser (#107, feature request #78): the view button (≥ 48 px, an icon
// and a label, clear of the other controls) and the V key cycle cockpit → chase → side →
// top-down → cockpit; each view draws from a different camera pose; and a mission flown with the
// real controls while switching views matches the same mission with no switching, step by step:
// the flight, the co-pilot bubble, the HUD, the target card, the mission and the throttle. Runs
// on the ?test=1 manual clock, with no console error.
import { expect, test } from './support/test.js';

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

/**
 * A mission flown with the real controls, no test pilot (fix round 1, B3): the throttle slider
 * dragged to full once, then `W` held for a while to pull up. A view change that touched the
 * controls (cut the throttle, say) would change the flight, since nothing puts them back.
 * @param {Page} page
 * @param {string[]} errors
 */
async function startMission(page, errors) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?mode=mission&test=1');
  await page.waitForFunction(() => 'pqk' in window);
  const track = await page.locator('#controls .throttle-track').boundingBox();
  if (!track) throw new Error('no throttle track');
  const x = track.x + track.width / 2;
  await page.mouse.move(x, track.y + track.height - 2);
  await page.mouse.down();
  await page.mouse.move(x, track.y + 1, { steps: 5 });
  await page.mouse.up();
}

/**
 * Everything a child sees besides the camera, read off the page, and the sim.
 * @param {Page} page
 * @param {TestSnapshot} snap
 */
async function seen(page, snap) {
  const text = (/** @type {string} */ sel) => page.locator(sel).evaluate((el) => el.outerHTML);
  return {
    vehicle: snap.vehicle, stepId: snap.stepId, phase: snap.phase, mission: snap.mission, seconds: snap.seconds,
    copilot: await text('#copilot'), hud: await text('#hud'), card: await text('#target-card'),
    throttle: await page.locator('#controls [data-control="throttle"]').getAttribute('aria-valuenow'),
  };
}

/** The mission's script: `W` (pull up) held between these simulated seconds. */
const PULL = { from: 14, to: 17 };

/**
 * Flies the script in `chunk`-second steps for `chunks` chunks; before each chunk `tap(i)` says
 * whether to tap the view button. Returns what the child saw after every chunk, and the camera
 * just before and just after each tap (drawn on the same fixed step).
 * @param {Page} page
 * @param {number} chunks
 * @param {number} chunk
 * @param {(i: number) => boolean} tap
 */
async function flyScript(page, chunks, chunk, tap) {
  const out = [];
  /** @type {Array<{ from: string; to: string; before: import('../types/contracts.js').CameraPose | null; after: import('../types/contracts.js').CameraPose | null }>} */
  const taps = [];
  let t = 0;
  for (let i = 0; i < chunks; i++) {
    const before = await advance(page, 0); // a draw only: no fixed step, both runs alike
    if (tap(i)) {
      await page.locator('.view-button').click();
      const after = await advance(page, 0);
      taps.push({ from: before.view, to: after.view, before: before.camera, after: after.camera });
    }
    if (t >= PULL.from && t < PULL.from + chunk) await page.keyboard.down('w');
    if (t >= PULL.to && t < PULL.to + chunk) await page.keyboard.up('w');
    const snap = await advance(page, chunk); // real fixed steps
    t += chunk;
    out.push({ view: snap.view, seen: await seen(page, snap) });
  }
  return { out, taps };
}

test('tap the view button 4 times: each view has its own camera, the flight runs on as with no taps', async ({ context }) => {
  /** @param {boolean} tapping */
  const fly = async (tapping) => {
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    await startMission(page, errors);
    await advance(page, 6); // rolling down the runway
    // Four taps on one fixed step (draws only): each view's camera, the button's data-view after
    // every tap, and the fourth tap back at the first pose.
    /** @type {import('../types/contracts.js').CameraPose[]} */
    const poses = [];
    /** @type {Array<string | null>} */
    const shown = [];
    if (tapping) {
      for (let i = 0; i < 5; i++) {
        const snap = await advance(page, 0);
        if (snap.camera) poses.push(snap.camera);
        shown.push(await page.locator('.view-button').getAttribute('data-view'));
        if (i < 4) await page.locator('.view-button').click();
      }
    }
    // Taps between short runs of fixed steps (0.25 s each): the step must not depend on the view.
    const run = await flyScript(page, 5, 0.25, (i) => tapping && i < 4);
    if (tapping) await page.screenshot({ path: `test-results/views-${test.info().project.name}.png` });
    await page.close();
    return { ...run, poses, shown, errors };
  };
  const plain = await fly(false);
  const tapped = await fly(true);
  expect(tapped.shown, 'the button shows the view on screen after each tap').toEqual(ORDER);
  expect(tapped.poses).toHaveLength(5);
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      expect(moved(tapped.poses[a] ?? null, tapped.poses[b] ?? null), `${ORDER[a]} and ${ORDER[b]} draw from different places on the same step`).toBeGreaterThan(1);
    }
  }
  expect(moved(tapped.poses[4] ?? null, tapped.poses[0] ?? null), 'four taps return to the first pose').toBeLessThan(1e-6);
  expect(tapped.taps.map((x) => x.to)).toEqual(ORDER.slice(1));
  for (const { from, to, before, after } of tapped.taps) {
    expect(moved(before, after), `${from} and ${to} draw from different places on the same step`).toBeGreaterThan(1);
  }
  for (let i = 0; i < plain.out.length; i++) {
    expect(tapped.out[i]?.seen, `after tap ${i + 1} and its fixed steps: the same as never tapping`).toEqual(plain.out[i]?.seen);
  }
  expect([...plain.errors, ...tapped.errors]).toEqual([]);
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

test('V held down changes the view once; letting go and pressing again changes it once more', async ({ page }) => {
  /** @type {string[]} */
  const errors = [];
  await startFlight(page, errors);
  await advance(page, 1);
  await page.keyboard.down('v');
  expect((await advance(page, 0.5)).view, 'one change for one press, 30 steps with V held').toBe('chase');
  expect((await advance(page, 0.5)).view, 'still held: no more changes').toBe('chase');
  await page.keyboard.up('v');
  expect((await advance(page, 2 / 60)).view, 'letting go changes nothing').toBe('chase');
  await page.keyboard.down('v');
  expect((await advance(page, 0.5)).view, 'the next press changes it once more').toBe('side');
  await page.keyboard.up('v');
  expect(errors).toEqual([]);
});

test('switching views mid-mission: the flight, co-pilot, HUD, target card and mission as never switching', async ({ context }) => {
  /** @param {boolean} switching */
  const fly = async (switching) => {
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    await startMission(page, errors);
    // 13 taps, one per 2 s chunk: every view is on screen for a while, and it ends in chase.
    const run = await flyScript(page, 14, 2, (i) => switching && i < 13);
    await page.close();
    return { ...run, errors };
  };
  const plain = await fly(false);
  const switched = await fly(true);
  expect(switched.out.map((x) => x.view)).toEqual([...Array(14).keys()].map((i) => ORDER[(i < 13 ? i + 1 : 13) % 4]));
  for (let i = 0; i < plain.out.length; i++) {
    expect(switched.out[i]?.seen, `after ${2 * (i + 1)} s (${switched.out[i]?.view})`).toEqual(plain.out[i]?.seen);
  }
  const last = plain.out[plain.out.length - 1]?.seen;
  expect(last?.vehicle.onGround, 'the plane took off').toBe(false);
  expect(new Set(plain.out.map((x) => x.seen.stepId)).size, 'the co-pilot moved through steps').toBeGreaterThan(2);
  expect(last?.card ?? '', 'the target card is up').not.toContain('hidden');
  expect([...plain.errors, ...switched.errors]).toEqual([]);
});
