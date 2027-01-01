// Vehicle models e2e (vehicle models design §8, slice M5, #147): a child taps a real
// non-default model card and flies it to a stamp, with the real controls and the scripted
// pilots the other mission specs use. Airplane then A350-1000: takeoff with the touch controls,
// the golden pilot (test/support/golden-pilot.js) through cruise, fly-by and landing. Ship then
// ferry: cast off with the throttle slider, the scripted child (test/support/ship-child.js) to
// the dock. The HUD, the co-pilot bubble (each step's zh-TW prompt) and the target card are
// asserted as in mission.spec.js and ship.spec.js. `#flight[data-model]` and the snapshot's
// modelId say which model flies, and the remembered choice (pqk_model_* keys) survives a
// reload. A screenshot is taken at every step (test-results/ and attached to the report).
//
// The in-frame tests read the page's real three camera (the snapshot's `rendered` matrices, as
// ship-views.spec.js does) and use the literal sizes of test/support/model-bounds.js, not the
// app's own numbers: a wrong camera offset must fail. Every model (the little plane, the
// A350-1000, the A380, the propeller plane, the 747, the cruise ship, the ferry, the container ship, the tugboat and the tall ship) is checked in every view. That the drawn mesh fits its declared bounds is held in Node
// (test/camera-pose.test.js, "the declared mesh bounds contain the mesh the view draws", and the
// ferry hull tests), not here.
import { expect, test } from '@playwright/test';
import { MODEL_BOUNDS } from '../test/support/model-bounds.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */
/** @typedef {{ x: number; y: number; z: number }} V3 */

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

/**
 * Asserts the element at `selector` shows the zh-TW string for `key`. The string carries zhuyin
 * ruby, so the expected text is built in the page with the app's own i18n on a spare element.
 * @param {Page} page
 * @param {string} selector
 * @param {string} key a StringKey
 */
async function expectString(page, selector, key) {
  const expected = await page.evaluate(async (k) => {
    const url = '/js/i18n/i18n.js';
    /** @type {{ createI18n: (lang: 'zh-tw') => { set: (el: HTMLElement, key: string) => void } }} */
    const i18n = await import(url);
    const el = document.createElement('p');
    i18n.createI18n('zh-tw').set(el, k);
    return el.textContent ?? '';
  }, key);
  expect(expected, `${key} has a zh-TW string`).not.toBe(key);
  await expect(page.locator(selector), `${selector} shows ${key}`).toHaveText(expected);
}

/**
 * Asserts the co-pilot bubble shows the zh-TW prompt for `key`.
 * @param {Page} page
 * @param {string} key a co-pilot StringKey, e.g. cp_throttleUp
 */
const expectPrompt = (page, key) => expectString(page, '#copilot .copilot-prompt', key);

/**
 * Collects console errors, page errors and requests to another origin.
 * @param {Page} page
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

/**
 * The model pressed on the start screen (the one card of the model row with aria-pressed).
 * @param {Page} page
 */
const pressedModel = (page) => page.locator('#start .model-card[aria-pressed="true"]').getAttribute('data-model');

/** The saved model of each vehicle, off the real localStorage. @param {Page} page */
const savedModels = (page) => page.evaluate(() => ({
  airplane: localStorage.getItem('pqk_model_airplane'),
  ship: localStorage.getItem('pqk_model_ship'),
  vehicle: localStorage.getItem('pqk_vehicle'),
}));

test('pick the A350-1000, fly the mission to a stamp: takeoff, fly-by, landing; the choice survives a reload', async ({ page, baseURL }, info) => {
  test.setTimeout(480_000); // CI runners render SwiftShader slowly
  let shot = 0;
  /** @param {string} name */
  const screenshot = async (name) => {
    const png = await page.screenshot({ path: info.outputPath(`${++shot}-a350-${name}.png`) });
    await info.attach(`${shot}-a350-${name}`, { body: png, contentType: 'image/png' });
  };
  const seen = watch(page, baseURL);

  // 1. Start screen: nothing remembered, so the default airplane's card is the pressed one.
  await page.goto('/?test=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#start')).toBeVisible();
  expect(await pressedModel(page)).toBe('airplane');
  await screenshot('start');

  // 2. The A350-1000's card, then Mission: one tap each.
  await page.locator('.vehicle-card[data-vehicle="airplane"]').click();
  await page.locator('#start .model-card[data-model="a350-1000"]').click();
  await expect(page.locator('#start .model-card[data-model="a350-1000"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card[data-model="airplane"]')).toHaveAttribute('aria-pressed', 'false');
  await screenshot('model-picked');
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toBeVisible();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'airplane');
  await expect(page.locator('#flight')).toHaveAttribute('data-model', 'a350-1000');
  await expect(page.locator('#target-card')).toBeVisible();
  await expectString(page, '#target-card .target-name', 'lm_taipei101_name');
  let snap = await advance(page, 0);
  expect(snap.modelId).toBe('a350-1000');
  expect(snap.stepId).toBe('throttleUp');
  expect(snap.mission?.target).toBe('taipei101');
  await expectPrompt(page, 'cp_throttleUp');
  const speedGauge = page.locator('#hud .gauge-speed');
  const altitudeGauge = page.locator('#hud .gauge-altitude');
  await expect(speedGauge).toHaveAttribute('role', 'meter');
  await expect(altitudeGauge).toHaveAttribute('role', 'meter');
  await expect(speedGauge).toHaveClass(/\bgauge-red\b/); // standing still: not yet flying speed
  await screenshot('mission-on-runway');

  // 3. Takeoff with the real touch controls: throttle slider to the top...
  const track = await page.locator('#controls .throttle-track').boundingBox();
  expect(track).not.toBeNull();
  const x = (track?.x ?? 0) + (track?.width ?? 0) / 2;
  await page.mouse.move(x, (track?.y ?? 0) + (track?.height ?? 0) - 2);
  await page.mouse.down();
  await page.mouse.move(x, (track?.y ?? 0) + 1, { steps: 5 });
  await page.mouse.up();
  await advance(page, 0.1);
  await expect(page.locator('#controls [data-control="throttle"]')).toHaveAttribute('aria-valuenow', /^(9\d|100)$/);
  snap = await advanceUntil(page, (s) => s.stepId === 'pullUp', 40);
  await expectPrompt(page, 'cp_pullUp');
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/); // at rotate speed
  await screenshot('takeoff-roll-speed-green');

  // ...hold the up button until the plane climbs...
  const up = await centre(page, '#controls [data-control="up"]');
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  snap = await advanceUntil(page, (s) => !s.vehicle.onGround && s.vehicle.pos.y > 40, 30);
  await page.mouse.up();
  expect(snap.stepId).toBe('gearUp');
  await expectPrompt(page, 'cp_gearUp');
  expect(Number(await altitudeGauge.getAttribute('aria-valuenow')), 'the altitude reading follows the climb').toBeGreaterThanOrEqual(40);
  await screenshot('takeoff-climbing');

  // ...and tap the gear toggle: the takeoff steps are done.
  const gear = await centre(page, '#controls [data-control="gear"]');
  await page.mouse.move(gear.x, gear.y);
  await page.mouse.down();
  await advance(page, 0.1);
  await page.mouse.up();
  await advance(page, 0.1);
  await expect(page.locator('#controls [data-control="gear"]')).toHaveAttribute('aria-pressed', 'false');
  snap = await advanceUntil(page, (s) => s.phase !== 'takeoff', 30);
  expect(snap.vehicle.onGround).toBe(false);
  expect(snap.stepId).toBe('turnToTarget');
  await expectPrompt(page, 'cp_turnToTarget');
  await screenshot('takeoff-done-gear-up');

  // 4. Cruise: the golden pilot takes the stick and flies to the landmark on the card.
  await page.evaluate(async () => {
    const url = '/test/support/golden-pilot.js';
    /** @type {{ missionPilot: (seed: number) => import('../js/app/test-hook.js').TestPilot }} */
    const golden = await import(url);
    /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk.setPilot(golden.missionPilot(1));
  });
  snap = await advanceUntil(page, (s) => s.stepId !== 'turnToTarget', 80);
  expect(snap.stepId).toBe('flyToTarget');
  await expectPrompt(page, 'cp_flyToTarget');
  await screenshot('cruise-fly-to-target');
  snap = await advanceUntil(page, (s) => s.stepId !== 'flyToTarget', 400, 1);
  expect(snap.stepId).toBe('flyby');
  await expectPrompt(page, 'cp_flyby');
  snap = await advanceUntil(page, (s) => s.mission?.flownBy === true, 80);
  await screenshot('cruise-fly-by');

  // 5. Fly-by: the celebration names the landmark and tells its fact.
  await expect(page.locator('#flyby')).toBeVisible();
  await expect(page.locator('#flyby .flyby-name')).toContainText('101');
  await expect(page.locator('#flyby .flyby-fact')).not.toBeEmpty();
  expect(snap.mission?.heading).toBe('home');
  snap = await advanceUntil(page, (s) => s.stepId === 'headHome', 2, 0.1);
  await expectPrompt(page, 'cp_headHome');
  await screenshot('cruise-head-home');

  // 6. Landing: the approach corridor, a soft touchdown, the stamp awarded.
  snap = await advanceUntil(page, (s) => s.phase !== 'cruise', 400, 1);
  expect(snap.stepId).toBe('slowDown');
  await expectPrompt(page, 'cp_slowDown');
  await screenshot('landing-slow-down');
  snap = await advanceUntil(page, (s) => s.mission?.awarded !== null && s.vehicle.onGround, 500, 2);
  expect(snap.mission?.awarded).toBe('taipei101');
  expect(snap.modelId, 'still the A350-1000 at the touchdown').toBe('a350-1000');
  await screenshot('landing-touchdown');

  // 7. Stopped: the passport shows the new stamp.
  await advanceUntil(page, (s) => s.vehicle.onGround && s.vehicle.speed <= 5, 120, 1);
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#flight')).toBeHidden();
  await expect(page.locator('#passport .stamp-new[data-landmark="taipei101"]')).toBeVisible();
  await screenshot('stamp-on-passport');

  // 8. After a reload the stamp is on the passport and the A350-1000 is still the chosen model.
  expect((await savedModels(page)).airplane).toBe('a350-1000');
  await page.goto('/');
  await expect(page.locator('#start')).toBeVisible();
  expect(await pressedModel(page)).toBe('a350-1000');
  await expect(page.locator('#start .model-card[data-model="airplane"]')).toHaveAttribute('aria-pressed', 'false');
  await screenshot('start-after-reload');
  await page.locator('.passport-button').click();
  await expect(page.locator('#passport .stamp-got[data-landmark="taipei101"]')).toBeVisible();
  await screenshot('passport-after-reload');

  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});

test('pick the ship and the ferry, sail to a dock for a stamp; the ferry is remembered, and the airplane keeps its own model', async ({ page, baseURL }, info) => {
  test.setTimeout(480_000);
  let shot = 0;
  /** @param {string} name */
  const screenshot = async (name) => {
    const png = await page.screenshot({ path: info.outputPath(`${++shot}-ferry-${name}.png`) });
    await info.attach(`${shot}-ferry-${name}`, { body: png, contentType: 'image/png' });
  };
  const seen = watch(page, baseURL);

  // 1. Start screen with nothing remembered: the airplane and its default model.
  await page.goto('/?test=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('#start')).toBeVisible();
  expect(await pressedModel(page)).toBe('airplane');
  await screenshot('start');

  // 2. The ship card brings its own model row; the cruise ship is pressed, then the ferry.
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  await expect(page.locator('#start .model-card')).toHaveCount(5); // the cruise ship, the ferry, the container ship, the tugboat and the tall ship
  expect(await pressedModel(page)).toBe('ship');
  await page.locator('#start .model-card[data-model="ferry"]').click();
  await expect(page.locator('#start .model-card[data-model="ferry"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card[data-model="ship"]')).toHaveAttribute('aria-pressed', 'false');
  await screenshot('ferry-picked');
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  await expect(page.locator('#flight')).toHaveAttribute('data-model', 'ferry');
  await expect(page.locator('#target-card')).toBeVisible();
  await expect(page.locator('#target-card .target-label')).toContainText('開');
  await expect(page.locator('#target-card .target-label')).toContainText('船');
  await expect(page.locator('#target-card .target-label')).not.toContainText('飛');
  await expectString(page, '#target-card .target-name', 'lm_sydney_name');
  let snap = await advance(page, 0);
  expect(snap.modelId).toBe('ferry');
  expect(snap.stepId).toBe('castOff');
  expect(snap.mission?.target).toBe('sydney');
  await expectPrompt(page, 'cp_ship_castOff');
  const speedGauge = page.locator('#hud .gauge-speed');
  await expect(speedGauge).toHaveAttribute('role', 'meter');
  await expect(speedGauge).toHaveAttribute('aria-valuenow', '0');
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/); // a harbor speed
  await screenshot('mission-in-harbor');

  // 3. Cast off with the real throttle slider.
  const track = await page.locator('#controls .throttle-track').boundingBox();
  expect(track).not.toBeNull();
  const x = (track?.x ?? 0) + (track?.width ?? 0) / 2;
  const bottom = (track?.y ?? 0) + (track?.height ?? 0) - 2;
  await page.mouse.move(x, bottom);
  await page.mouse.down();
  await page.mouse.move(x, bottom - (track?.height ?? 0) * 0.5, { steps: 5 });
  await page.mouse.up();
  snap = await advanceUntil(page, (s) => s.stepId === 'leaveHarbor', 5, 0.1);
  await expectPrompt(page, 'cp_ship_leaveHarbor');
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
  await screenshot('sail-to-dock');

  // 5. The docking steps: slow down, then glide in.
  snap = await advanceUntil(page, (s) => s.phase === 'landing', 420, 1);
  expect(snap.stepId).toBe('slowDown');
  await expectPrompt(page, 'cp_ship_slowDown');
  await screenshot('dock-slow-down');
  snap = await advanceUntil(page, (s) => s.stepId === 'dock', 180, 0.5);
  await expectPrompt(page, 'cp_ship_dock');
  await expect(speedGauge).toHaveClass(/\bgauge-green\b/);
  await screenshot('dock-gliding-in');

  // 6. A soft dock at Sydney's pad: the stamp is awarded, the ferry still the model.
  snap = await advanceUntil(page, (s) => s.mission?.awarded !== null, 180, 0.5);
  expect(snap.mission?.awarded).toBe('sydney');
  expect(snap.modelId, 'still the ferry when docked').toBe('ferry');
  await screenshot('docked');

  // 7. Stopped in the berth: the passport shows the stamp.
  await advanceUntil(page, (s) => s.vehicle.speed <= 0.5, 120, 0.5);
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#flight')).toBeHidden();
  await expect(page.locator('#passport .stamp-new[data-landmark="sydney"]')).toBeVisible();
  await screenshot('stamp-on-passport');

  // 8. Reload: the ship and the ferry are remembered; the airplane keeps its own (default) model.
  expect(await savedModels(page)).toEqual({ airplane: null, ship: 'ferry', vehicle: 'ship' });
  await page.goto('/');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await pressedModel(page)).toBe('ferry');
  await screenshot('start-after-reload-ferry');
  await page.locator('.vehicle-card[data-vehicle="airplane"]').click();
  expect(await pressedModel(page), 'the airplane shows its own remembered model, not the ferry').toBe('airplane');
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  expect(await pressedModel(page), 'and the ship still shows the ferry').toBe('ferry');
  await screenshot('switch-back-to-ship');

  expect(seen.errors, seen.errors.join('\n')).toEqual([]);
  expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
});

test('model cards are 48 px or bigger, with a picture and a label; zhuyin ruby in zh-TW', async ({ page }, info) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  /** @type {Record<string, string[]>} */
  const expected = { airplane: ['airplane', 'a350-1000', 'a380', 'prop', 'b747'], ship: ['ship', 'ferry', 'container', 'tug', 'tallship'] };
  for (const vehicle of ['airplane', 'ship']) {
    await page.locator(`.vehicle-card[data-vehicle="${vehicle}"]`).click();
    const cards = page.locator('#start .model-card');
    await expect(cards).toHaveCount(expected[vehicle]?.length ?? 0);
    expect(await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-model')))).toEqual(expected[vehicle]);
    for (const card of await cards.all()) {
      const box = await card.boundingBox();
      expect(box?.width ?? 0, `${vehicle} card width`).toBeGreaterThanOrEqual(48);
      expect(box?.height ?? 0, `${vehicle} card height`).toBeGreaterThanOrEqual(48);
      const picture = card.locator('img');
      await expect(picture).toHaveCount(1);
      const loaded = await picture.evaluate((img) => /** @type {HTMLImageElement} */ (img).complete && /** @type {HTMLImageElement} */ (img).naturalWidth > 0);
      expect(loaded, `${vehicle}: the card's picture loaded`).toBe(true);
      expect((await card.locator('.model-label').innerText()).trim().length, 'a label').toBeGreaterThan(0);
      // Zhuyin ruby in zh-TW: over the label of every card whose label has Chinese characters
      // (all but the A350-1000, the A380 and the 747, whose labels are plain names), and over the
      // operator line of the cards that have one (the A350-1000's 雲朵兔航空, the A380's 月亮鯨航空,
      // the propeller plane's 蒲公英航空, the 747's 布丁河馬航空, the ferry's 泡泡渡輪, the
      // container ship's 蠟筆龜貨運, the tugboat's 南瓜拖船 and the tall ship's 鬆餅水獺帆船).
      const id = await card.getAttribute('data-model');
      if (id !== 'a350-1000' && id !== 'a380' && id !== 'b747') expect(await card.locator('.model-label .zy').count(), `${id}: zhuyin ruby over the label`).toBeGreaterThan(0);
      if (id === 'a350-1000' || id === 'a380' || id === 'prop' || id === 'b747' || id === 'ferry' || id === 'container' || id === 'tug' || id === 'tallship') expect(await card.locator('.model-operator .zy').count(), `${id}: zhuyin ruby over the operator line`).toBeGreaterThan(0);
    }
    const png = await page.screenshot({ path: info.outputPath(`cards-${vehicle}.png`) });
    await info.attach(`cards-${vehicle}`, { body: png, contentType: 'image/png' });
  }
});

// ---- every view keeps the model's whole mesh in frame (the real three camera) --------------

/** Slack in metres so a pointed tip (zero width) still counts as on the hull. */
const TIP_EPSILON = 0.01;
/** The mesh's box must stay inside this fraction of the half-picture (not cut off at the edge). */
const EDGE = 0.95;
/** The mesh's box must fill at least this fraction of the picture's height or width (not a speck). */
const MIN_FILL = 0.12;

/** The sizes and views of every model: literals in test/support/model-bounds.js. */
const MODELS = MODEL_BOUNDS;

/**
 * The eight corners of the model's box in the world (sim axes: x east, y up, z north; heading
 * clockwise from north).
 * @param {import('../test/support/model-bounds.js').ModelBounds} m
 * @param {V3} pos
 * @param {number} heading
 * @returns {V3[]}
 */
function corners(m, pos, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  /** @type {V3[]} */
  const out = [];
  for (const right of m.right) {
    for (const ahead of m.ahead) {
      for (const up of m.up) {
        out.push({ x: pos.x + right * c + ahead * s, y: pos.y + up, z: pos.z - right * s + ahead * c });
      }
    }
  }
  return out;
}

/**
 * The corners as the page's real three camera drew them (the snapshot's `rendered` matrices;
 * three's z is south, so the sim's z is negated): normalised device coordinates, or null for a
 * point behind the camera.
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

/**
 * Whether a spot, `right` of the centreline and `ahead` of the centre, is over a ship's outline:
 * the rectangle of the model's box, narrowing in a straight line to a point over the last `bow`
 * metres at the front.
 * @param {import('../test/support/model-bounds.js').ModelBounds} m
 * @param {number} right
 * @param {number} ahead
 */
function onHull(m, right, ahead) {
  const halfBeam = m.right[1];
  const front = m.ahead[1];
  if (ahead < m.ahead[0] || ahead > front || Math.abs(right) > halfBeam + TIP_EPSILON) return false;
  const bow = m.bow ?? 0;
  if (bow === 0 || ahead <= front - bow) return true;
  return Math.abs(right) <= (halfBeam * (front - ahead)) / bow + TIP_EPSILON;
}

for (const [id, m] of Object.entries(MODELS)) {
  test(`${id}: every view has the whole model in frame, with a screenshot each`, async ({ page }, info) => {
    /** @type {string[]} */
    const errors = [];
    page.on('console', (e) => { if (e.type() === 'error') errors.push(e.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`/?test=1&mode=mission&model=${id}`);
    await expect(page.locator('#flight')).toHaveAttribute('data-model', id);
    await page.waitForFunction(() => 'pqk' in window);
    let shot = 0;

    /** @param {string} view */
    const check = async (view) => {
      const snap = await advance(page, 0); // a draw only
      expect(snap.modelId).toBe(id);
      expect(snap.view, 'the view on screen').toBe(view);
      await expect(page.locator('.view-button')).toHaveAttribute('data-view', view);
      const cam = snap.camera;
      const rendered = snap.rendered;
      expect(rendered, 'the renderer drew a frame').not.toBeNull();
      expect(cam, 'a camera was drawn').not.toBeNull();
      if (!cam || !rendered) return;
      const s = Math.sin(snap.vehicle.heading);
      const c = Math.cos(snap.vehicle.heading);
      const dx = cam.pos.x - snap.vehicle.pos.x;
      const dz = cam.pos.z - snap.vehicle.pos.z;
      const right = dx * c - dz * s;
      const ahead = dx * s + dz * c;
      const up = cam.pos.y - snap.vehicle.pos.y;
      if (view === 'cockpit') {
        // The eye is inside the model's box (and, for a ship, over the hull outline), and
        // part of the model is in the picture.
        expect(right, `cockpit: the eye is ${right.toFixed(1)} m off the centreline`).toBeGreaterThan(m.right[0]);
        expect(right, `cockpit: the eye is ${right.toFixed(1)} m off the centreline`).toBeLessThan(m.right[1]);
        expect(ahead, `cockpit: the eye is ${ahead.toFixed(1)} m along the model`).toBeGreaterThan(m.ahead[0]);
        expect(ahead, `cockpit: the eye is ${ahead.toFixed(1)} m along the model`).toBeLessThan(m.ahead[1]);
        expect(up, `cockpit: the eye is ${up.toFixed(1)} m up`).toBeGreaterThan(m.up[0]);
        expect(up, `cockpit: the eye is ${up.toFixed(1)} m up`).toBeLessThan(m.up[1]);
        if (m.bow !== null) expect(onHull(m, right, ahead), `cockpit: the eye (${right.toFixed(1)} right, ${ahead.toFixed(1)} ahead) is over the hull's outline`).toBe(true);
        // The middle of the model's front edge (the nose, the bow) is in front of the eye and in the picture.
        const sn = Math.sin(snap.vehicle.heading);
        const cs = Math.cos(snap.vehicle.heading);
        const front = { x: snap.vehicle.pos.x + m.ahead[1] * sn, y: snap.vehicle.pos.y + (m.up[0] + m.up[1]) / 2, z: snap.vehicle.pos.z + m.ahead[1] * cs };
        const [p] = project(rendered, [front]);
        expect(p, 'cockpit: the front of the model is in front of the eye').not.toBeNull();
        expect(Math.abs(p?.x ?? 9), 'cockpit: the front of the model is inside the picture sideways').toBeLessThanOrEqual(1);
        expect(Math.abs(p?.y ?? 9), `cockpit: the front of the model is inside the picture (y = ${p?.y.toFixed(2)})`).toBeLessThanOrEqual(1);
      } else {
        const pts = project(rendered, corners(m, snap.vehicle.pos, snap.vehicle.heading));
        expect(pts.every((p) => p !== null), `${view}: the whole model is in front of the camera`).toBe(true);
        const xs = pts.map((p) => p?.x ?? 99);
        const ys = pts.map((p) => p?.y ?? 99);
        const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
        for (const [name, v] of Object.entries(box)) {
          expect(Math.abs(v), `${view}: box ${name} = ${v.toFixed(2)} is inside the picture`).toBeLessThan(EDGE);
        }
        const fill = Math.max((box.x1 - box.x0) / 2, (box.y1 - box.y0) / 2);
        expect(fill, `${view}: the model fills ${fill.toFixed(3)} of the picture, not a speck`).toBeGreaterThan(MIN_FILL);
      }
      const png = await page.screenshot({ path: info.outputPath(`${++shot}-${id}-${view}.png`) });
      await info.attach(`${shot}-${id}-${view}`, { body: png, contentType: 'image/png' });
    };

    await check(m.first);
    for (const view of m.cycle) {
      await page.locator('.view-button').click();
      await check(view);
    }
    expect(errors).toEqual([]);
  });
}

for (const [id, m] of Object.entries(MODELS)) {
  for (const tier of ['high', 'low']) {
    test(`${id} (${tier} tier): flies a few seconds with no console error and no request to another origin`, async ({ page, baseURL }) => {
      const seen = watch(page, baseURL);
      await page.goto(`/?test=1&mode=mission&model=${id}&tier=${tier}`);
      await expect(page.locator('#flight')).toHaveAttribute('data-model', id);
      await page.waitForFunction(() => 'pqk' in window);
      const snap = await advance(page, 3);
      expect(snap.modelId).toBe(id);
      expect(snap.rendered, 'the renderer drew a frame').not.toBeNull();
      expect(seen.errors, seen.errors.join('\n')).toEqual([]);
      expect(seen.foreign, seen.foreign.join('\n')).toEqual([]);
    });
  }
}
