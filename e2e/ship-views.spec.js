// Ship camera views in a real browser (#108, criterion 2, feature request #78): pick the ship,
// start a mission, and check through the real UI (the view button and the V key) and the
// ?test=1 snapshot, read off the page's real three camera (its matrices after the render) that the ship is in frame in every view: it starts in chase;
// chase, side and top-down show the whole hull, not a speck and not cut off at the edge; the
// cockpit eye sits on the bridge, inside the hull footprint, with part of the hull in the picture. One screenshot per view is attached to the report. Cycling
// the views leaves the HUD, the co-pilot bubble and the flight as they were.
//
// The thresholds below are written out here, in metres and fractions of the picture, and do
// not import the camera offsets or the hull size from the app: a wrong offset must fail.
import { expect, test } from './support/test.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */
/** @typedef {{ x: number; y: number; z: number }} V3 */

test.use({ locale: 'zh-TW' });

/** The hull as the test knows it (80 m × 20 m, keel at -4 m, deck at 6 m, mast top at 25 m, a pointed bow 16 m long; bowLength checked against js/view/ship-mesh.js bowLen): local x right, y up, z ahead. */
const HULL = { halfLength: 40, halfBeam: 10, keel: -4, deck: 6, mast: 25, bowLength: 16 };
/** Slack in metres so the bow's tip (zero width) still counts as hull. */
const TIP_EPSILON = 0.01;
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
 * Whether a spot, `right` of the centreline and `ahead` of the centre (metres), is over the hull's
 * outline: the 80 m × 20 m rectangle, narrowing in a straight line to a point over the last 16 m of the bow.
 * @param {number} right
 * @param {number} ahead
 */
function onHull(right, ahead) {
  if (Math.abs(ahead) > HULL.halfLength) return false;
  if (Math.abs(right) > HULL.halfBeam + TIP_EPSILON) return false;
  if (ahead <= HULL.halfLength - HULL.bowLength) return true;
  return Math.abs(right) <= (HULL.halfBeam * (HULL.halfLength - ahead)) / HULL.bowLength + TIP_EPSILON;
}

/**
 * Points on the hull's deck (6 m above the waterline): a 5 × 9 grid across the beam and along the length, keeping only those over the hull's outline (the bow's corners are water), in the world.
 * @param {V3} pos
 * @param {number} heading
 * @returns {V3[]}
 */
function hullDeckPoints(pos, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  /** @type {V3[]} */
  const out = [];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 8; j++) {
      const right = -HULL.halfBeam + (i * 2 * HULL.halfBeam) / 4;
      const ahead = -HULL.halfLength + (j * 2 * HULL.halfLength) / 8;
      if (!onHull(right, ahead)) continue;
      out.push({ x: pos.x + right * c + ahead * s, y: pos.y + HULL.deck, z: pos.z - right * s + ahead * c });
    }
  }
  return out;
}

/**
 * The corners as the page's real three camera drew them: the projection and world-inverse
 * matrices read off the camera after the render (the ?test=1 snapshot's `rendered`), applied
 * to each corner (three's z is south, so the sim's z is negated). Normalised device
 * coordinates (-1..1 both ways), or null for a corner behind the camera.
 * @param {NonNullable<TestSnapshot['rendered']>} cam
 * @param {V3[]} points
 */
function project(cam, points) {
  /** @param {readonly number[]} m @param {number[]} v */
  const mul = (m, v) => [0, 1, 2, 3].map((row) => [0, 1, 2, 3].reduce((acc, col) => acc + (m[col * 4 + row] ?? 0) * (v[col] ?? 0), 0));
  return points.map((p) => {
    const c = mul(cam.projection, mul(cam.worldInverse, [p.x, p.y, -p.z, 1]));
    const w = c[3] ?? 0;
    if (w <= 0.3) return null;
    return { x: (c[0] ?? 0) / w, y: (c[1] ?? 0) / w };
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
  let shot = 0;

  /** @param {string} view */
  const check = async (view) => {
    const snap = await advance(page, 0); // a draw only
    expect(snap.view, 'the view on screen').toBe(view);
    await expect(page.locator('.view-button')).toHaveAttribute('data-view', view);
    const cam = snap.camera;
    const rendered = snap.rendered;
    expect(rendered, 'the renderer drew a frame').not.toBeNull();
    expect(cam, 'a camera was drawn').not.toBeNull();
    if (!cam || !rendered) return;
    expect(cam.pos.y, `${view}: the camera is above the water`).toBeGreaterThan(1);
    if (view === 'cockpit') {
      // The captain's eye: over the hull's outline (80 m × 20 m with a pointed bow, the test's own literals, in the
      // ship's own frame), up on the bridge, and part of the hull in the picture.
      const s = Math.sin(snap.vehicle.heading);
      const c = Math.cos(snap.vehicle.heading);
      const dx = cam.pos.x - snap.vehicle.pos.x;
      const dz = cam.pos.z - snap.vehicle.pos.z;
      const right = dx * c - dz * s;
      const ahead = dx * s + dz * c;
      expect(onHull(right, ahead), `cockpit: the eye (${right.toFixed(1)} m right, ${ahead.toFixed(1)} m ahead of the centre) is over the hull outline (10 m half-beam, 40 m half-length, 16 m pointed bow)`).toBe(true);
      const up = cam.pos.y - snap.vehicle.pos.y;
      expect(up, `cockpit: the eye is ${up.toFixed(1)} m up, above the ${HULL.deck} m deck`).toBeGreaterThan(HULL.deck);
      expect(up, 'cockpit: the eye is below the mast top').toBeLessThan(HULL.mast);
      const seen = project(rendered, hullDeckPoints(snap.vehicle.pos, snap.vehicle.heading)).filter((p) => p !== null && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1);
      expect(seen.length, 'cockpit: some of the hull (deck points over the outline) is inside the picture').toBeGreaterThan(0);
    } else {
      const pts = project(rendered, hullCorners(snap.vehicle.pos, snap.vehicle.heading));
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
    const png = await page.screenshot({ path: info.outputPath(`${++shot}-ship-${view}.png`) });
    await info.attach(`${shot}-ship-${view}`, { body: png, contentType: 'image/png' });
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
