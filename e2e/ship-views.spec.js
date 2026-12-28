// Ship camera views in a real browser (#108, criterion 2, feature request #78): pick the ship,
// start a mission, and check through the real UI (the view button and the V key) and the
// ?test=1 snapshot's camera pose that the ship is in frame in every view: it starts in chase;
// chase, side and top-down show the whole hull, not a speck and not cut off at the edge; the
// cockpit eye sits on the bridge. One screenshot per view is attached to the report. Cycling
// the views leaves the HUD, the co-pilot bubble and the flight as they were.
//
// The thresholds below are written out here, in metres and fractions of the picture, and do
// not import the camera offsets or the hull size from the app: a wrong offset must fail.
import { expect, test } from '@playwright/test';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */
/** @typedef {import('../types/contracts.js').CameraPose} CameraPose */
/** @typedef {{ x: number; y: number; z: number }} V3 */

test.use({ locale: 'zh-TW' });

/** The hull as the test knows it (80 m × 20 m, keel at -4 m, mast top at 25 m): local x right, y up, z ahead. */
const HULL = { halfLength: 40, halfBeam: 10, keel: -4, mast: 25 };
/** The camera's vertical field of view, degrees (the page's three camera). */
const FOV_DEG = 60;
/** The hull's box must stay inside this fraction of the half-picture (not cut off at the edge). */
const EDGE = 0.95;
/** The hull's box must fill at least this fraction of the picture's height or width (not a speck). */
const MIN_FILL = 0.12;
/** The views in the button's order, and where a ship flight starts. */
const FIRST_VIEW = 'chase';
const CYCLE = ['side', 'top-down', 'cockpit', 'chase'];

/**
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

/** @param {V3} a @param {V3} b @returns {V3} */
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
/** @param {V3} a @param {V3} b */
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
/** @param {V3} a @param {V3} b @returns {V3} */
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
/** @param {V3} a @returns {V3} */
const unit = (a) => { const n = Math.hypot(a.x, a.y, a.z); return { x: a.x / n, y: a.y / n, z: a.z / n }; };

/**
 * The eight corners of the hull's box in the world (sim axes: x east, y up, z north; heading
 * clockwise from north), for a ship at `pos` heading `heading`.
 * @param {V3} pos
 * @param {number} heading
 * @returns {V3[]}
 */
function hullCorners(pos, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  /** @type {V3[]} */
  const out = [];
  for (const right of [-HULL.halfBeam, HULL.halfBeam]) {
    for (const ahead of [-HULL.halfLength, HULL.halfLength]) {
      for (const up of [HULL.keel, HULL.mast]) {
        out.push({ x: pos.x + right * c + ahead * s, y: pos.y + up, z: pos.z - right * s + ahead * c });
      }
    }
  }
  return out;
}

/**
 * The corners as the camera sees them: normalised device coordinates (-1..1 both ways) for a
 * pinhole of FOV_DEG over the picture's aspect, or null for a corner behind the camera.
 * @param {CameraPose} cam
 * @param {number} aspect width / height
 * @param {V3[]} points
 */
function project(cam, aspect, points) {
  const f = unit(sub(cam.target, cam.pos));
  const r = unit(cross(cam.up, f)); // sim axes are left-handed (z north), so up × forward is right
  const u = cross(f, r);
  const t = Math.tan((FOV_DEG / 2) * Math.PI / 180);
  return points.map((p) => {
    const d = sub(p, cam.pos);
    const depth = dot(d, f);
    if (depth <= 0.3) return null;
    return { x: dot(d, r) / (depth * t * aspect), y: dot(d, u) / (depth * t) };
  });
}

/** Everything a child sees besides the camera, off the page, and the flight. @param {Page} page @param {TestSnapshot} snap */
async function seen(page, snap) {
  const html = (/** @type {string} */ sel) => page.locator(sel).evaluate((el) => el.outerHTML);
  return {
    vehicle: snap.vehicle, stepId: snap.stepId, phase: snap.phase, mission: snap.mission, seconds: snap.seconds,
    copilot: await html('#copilot'), hud: await html('#hud'), card: await html('#target-card'),
    throttle: await page.locator('#controls [data-control="throttle"]').getAttribute('aria-valuenow'),
  };
}

/**
 * Start screen → the ship card → Mission, all by tapping.
 * @param {Page} page
 * @param {string[]} errors
 */
async function startShip(page, errors) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/?test=1');
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  await page.waitForFunction(() => 'pqk' in window);
}

/**
 * Throttle slider dragged up by hand (the real control), so the ship sails.
 * @param {Page} page
 */
async function throttleUp(page) {
  const track = await page.locator('#controls .throttle-track').boundingBox();
  if (!track) throw new Error('no throttle track');
  const x = track.x + track.width / 2;
  await page.mouse.move(x, track.y + track.height - 2);
  await page.mouse.down();
  await page.mouse.move(x, track.y + track.height * 0.4, { steps: 5 });
  await page.mouse.up();
}

test('ship: starts in chase, and every view has the ship in frame, with a screenshot each', async ({ page }, info) => {
  /** @type {string[]} */
  const errors = [];
  await startShip(page, errors);
  const canvas = await page.locator('#flight canvas').first().boundingBox();
  expect(canvas, 'the canvas is laid out').not.toBeNull();
  const aspect = (canvas?.width ?? 1) / (canvas?.height ?? 1);
  expect(aspect, 'a landscape picture').toBeGreaterThan(1);

  /** @param {string} view */
  const check = async (view) => {
    const snap = await advance(page, 0); // a draw only
    expect(snap.view, 'the view on screen').toBe(view);
    await expect(page.locator('.view-button')).toHaveAttribute('data-view', view);
    const cam = snap.camera;
    expect(cam, 'a camera was drawn').not.toBeNull();
    if (!cam) return;
    expect(cam.pos.y, `${view}: the camera is above the water`).toBeGreaterThan(1);
    const eye = Math.hypot(cam.pos.x - snap.vehicle.pos.x, cam.pos.z - snap.vehicle.pos.z);
    if (view === 'cockpit') {
      // The captain's eye: over the deck, inside the hull's footprint, up on the bridge.
      expect(eye, 'cockpit: the eye is within 40 m of the ship centre').toBeLessThan(40);
      expect(cam.pos.y - snap.vehicle.pos.y, 'cockpit: the eye is above the deck').toBeGreaterThan(5);
    } else {
      const pts = project(cam, aspect, hullCorners(snap.vehicle.pos, snap.vehicle.heading));
      expect(pts.every((p) => p !== null), `${view}: the whole hull is in front of the camera`).toBe(true);
      const xs = pts.map((p) => p?.x ?? 99);
      const ys = pts.map((p) => p?.y ?? 99);
      const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      for (const [name, v] of Object.entries(box)) {
        expect(Math.abs(v), `${view}: hull box ${name} = ${v.toFixed(2)} is inside the picture`).toBeLessThan(EDGE);
      }
      const wFill = (box.x1 - box.x0) / 2;
      const hFill = (box.y1 - box.y0) / 2;
      expect(Math.max(wFill, hFill), `${view}: the hull fills ${Math.max(wFill, hFill).toFixed(3)} of the picture, not a speck`).toBeGreaterThan(MIN_FILL);
    }
    const png = await page.screenshot({ path: info.outputPath(`ship-${view}.png`) });
    await info.attach(`ship-${view}`, { body: png, contentType: 'image/png' });
  };

  // The ship starts in chase (owner decision on #108), before any tap.
  await check(FIRST_VIEW);
  // chase → side → top-down → cockpit → chase: the button for three, the V key for one.
  for (const view of CYCLE) {
    if (view === 'cockpit') {
      await page.keyboard.press('v');
      await advance(page, 2 / 60); // the first step sees the press, the second the key up
    } else {
      await page.locator('.view-button').click();
    }
    await check(view);
  }
  expect(errors).toEqual([]);
});

test('ship: cycling the views leaves the HUD, the bubble and the flight as they are', async ({ context }) => {
  /** @param {boolean} cycling */
  const sail = async (cycling) => {
    const page = await context.newPage();
    /** @type {string[]} */
    const errors = [];
    await startShip(page, errors);
    await throttleUp(page);
    const out = [];
    for (let i = 0; i < 8; i++) {
      if (cycling) await page.locator('.view-button').click();
      const snap = await advance(page, 1);
      out.push({ view: snap.view, seen: await seen(page, snap) });
    }
    await page.close();
    return { out, errors };
  };
  const plain = await sail(false);
  const cycled = await sail(true);
  // Two full turns of the button from chase: side, top-down, cockpit, chase, ...
  expect(cycled.out.map((x) => x.view)).toEqual(['side', 'top-down', 'cockpit', 'chase', 'side', 'top-down', 'cockpit', 'chase']);
  expect(plain.out.every((x) => x.view === 'chase'), 'no tap, no change of view').toBe(true);
  for (let i = 0; i < plain.out.length; i++) {
    expect(cycled.out[i]?.seen, `after ${i + 1} s (${cycled.out[i]?.view})`).toEqual(plain.out[i]?.seen);
  }
  const last = plain.out[plain.out.length - 1]?.seen;
  expect(last?.vehicle.speed, 'the ship sailed').toBeGreaterThan(0.5);
  expect([...plain.errors, ...cycled.errors]).toEqual([]);
});
