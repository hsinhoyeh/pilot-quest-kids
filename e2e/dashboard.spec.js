// The cockpit panel in a real browser (#245, cockpit dashboard design, test section 5, first
// cases): it shows in the cockpit view only, in the HUD's place; switching views moves nothing
// else; it stays inside the bottom quarter and covers no control, the co-pilot bubble sitting
// just above it. Both vehicles, both quality tiers, a screenshot at every step. These cases hold
// whatever the readings say; the instruments' maths is tested in Node.
import { expect, test } from '@playwright/test';

test.use({ locale: 'zh-TW' }); // the longest labels: zhuyin beside every character

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').TestInfo} TestInfo */
/** @typedef {import('../js/app/test-hook.js').TestApi} TestApi */
/** @typedef {import('../js/app/test-hook.js').TestSnapshot} TestSnapshot */
/** @typedef {{ x: number; y: number; width: number; height: number }} Box */

/** Everything on the flight screen besides the panel and the HUD it replaces. */
const OTHERS = ['#target-card', '.view-button', '.sun-button', '#copilot', '#controls .control'];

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
 * A mission with `model`, on the manual clock. Returns the errors seen, filled as they come.
 * @param {Page} page
 * @param {string} model
 * @param {string} tier
 */
async function fly(page, model, tier) {
  /** @type {string[]} */
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/?mode=mission&model=${model}&tier=${tier}&test=1`);
  await page.waitForFunction(() => 'pqk' in window);
  return errors;
}

/** @param {Page} page @param {TestInfo} info @param {string} name */
async function shoot(page, info, name) {
  const body = await page.screenshot({ path: info.outputPath(`${name}.png`) });
  await info.attach(name, { body, contentType: 'image/png' });
}

/** The boxes of everything besides the panel, by selector and order. @param {Page} page */
async function others(page) {
  /** @type {Record<string, Box>} */
  const out = {};
  for (const sel of OTHERS) {
    const all = await page.locator(sel).all();
    expect(all.length, `${sel} is on the page`).toBeGreaterThan(0);
    for (const [i, el] of all.entries()) {
      const box = await el.boundingBox();
      expect(box, `${sel} ${i} is laid out`).not.toBeNull();
      if (box) out[`${sel} ${i}`] = box;
    }
  }
  return out;
}

/**
 * The boxes with the view button's taken from its right edge, where it is anchored: it names the
 * view on screen, so its width follows the word.
 * @param {Record<string, Box>} boxes
 */
function anchored(boxes) {
  const b = boxes['.view-button 0'];
  return b ? { ...boxes, '.view-button 0': { x: b.x + b.width, y: b.y, height: b.height } } : boxes;
}

/** @param {Box} a @param {Box} b */
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The button is tapped until `view` is on screen. @param {Page} page @param {string} view */
async function switchTo(page, view) {
  for (let i = 0; i < 4; i++) {
    if (await page.locator('#flight').getAttribute('data-view') === view) return;
    await page.locator('.view-button').click();
  }
  await expect(page.locator('#flight')).toHaveAttribute('data-view', view);
}

/** The instruments on screen, left to right. @param {Page} page */
const instruments = (page) => page.locator('#dashboard .dash-instrument').evaluateAll((els) => els
  .map((el) => ({ kind: el.getAttribute('data-instrument'), x: el.getBoundingClientRect().x }))
  .sort((a, b) => a.x - b.x).map((e) => e.kind));

const VEHICLES = /** @type {const} */ ([
  { name: 'plane cockpit', model: 'airplane', kinds: ['radar', 'compass', 'altitude', 'speed'] },
  { name: 'ship bridge', model: 'ship', kinds: ['radar', 'compass', 'speed'] },
]);

for (const tier of ['high', 'low']) {
  for (const { name, model, kinds } of VEHICLES) {
    test(`${name}, ${tier} tier: the panel takes the HUD's place, and no other element moves`, async ({ page }, info) => {
      const errors = await fly(page, model, tier);
      await switchTo(page, 'cockpit');
      expect((await advance(page, 0)).dashboard?.shown).toBe(true);
      await expect(page.locator('#dashboard')).toBeVisible();
      await expect(page.locator('#hud')).toBeHidden();
      expect(await instruments(page)).toEqual(kinds);
      await shoot(page, info, `1-${model}-${tier}-cockpit`);
      const before = anchored(await others(page));
      for (const [i, view] of ['chase', 'side', 'top-down', 'cockpit'].entries()) {
        await page.locator('.view-button').click();
        // The tap alone switches them, before any frame is drawn.
        await expect(page.locator('#flight')).toHaveAttribute('data-view', view);
        await expect(page.locator('#dashboard')).toBeVisible({ visible: view === 'cockpit' });
        await expect(page.locator('#hud')).toBeVisible({ visible: view !== 'cockpit' });
        const snap = await advance(page, 0);
        expect(snap.dashboard?.shown).toBe(view === 'cockpit');
        expect(anchored(await others(page)), `${view}: nothing else moved`).toEqual(before);
        if (view === 'chase' || view === 'cockpit') await shoot(page, info, `${i + 2}-${model}-${tier}-${view}-after-tap`);
      }
      expect(errors).toEqual([]);
    });
  }
}

/**
 * The panel against everything else on screen: it covers nothing, and the co-pilot bubble sits
 * just above it and covers no control either.
 * @param {Page} page
 */
async function expectClear(page) {
  const panel = await page.locator('#dashboard').boundingBox();
  const size = page.viewportSize();
  expect(panel).not.toBeNull();
  expect(size).not.toBeNull();
  if (!panel || !size) throw new Error('no panel');
  const rest = await others(page);
  for (const [what, box] of Object.entries(rest)) expect(overlap(panel, box), `the panel covers ${what}`).toBe(false);
  const bubble = /** @type {Box} */ (rest['#copilot 0']);
  const gap = panel.y - (bubble.y + bubble.height);
  expect(gap, 'the bubble is above the panel').toBeGreaterThanOrEqual(0);
  expect(gap, 'and just above it').toBeLessThanOrEqual(24);
  for (const [what, box] of Object.entries(rest)) {
    if (what !== '#copilot 0') expect(overlap(bubble, box), `the bubble covers ${what}`).toBe(false);
  }
  for (const face of await page.locator('#dashboard .dash-face').all()) {
    const b = await face.boundingBox();
    if (!b) throw new Error('an instrument is not laid out');
    expect(Math.abs(b.width - b.height), 'a face is square').toBeLessThan(1);
    expect(b.width, 'big enough to read').toBeGreaterThan(50);
    expect(b.x >= panel.x && b.x + b.width <= panel.x + panel.width && b.y >= panel.y && b.y + b.height <= panel.y + panel.height, 'a face is inside the panel').toBe(true);
  }
  for (const label of await page.locator('#dashboard .dash-label').all()) {
    expect(await label.evaluate((el) => el.clientHeight === 0 || el.scrollWidth <= el.clientWidth), 'a printed name is not cut off (a phone prints none)').toBe(true);
  }
  return { panel, size };
}

for (const { name, model } of VEHICLES) {
  test(`the panel fits: ${name}, this screen and a phone on its side and upright`, async ({ page }, info) => {
    const errors = await fly(page, model, 'low');
    await switchTo(page, 'cockpit');
    const own = page.viewportSize();
    for (const [i, size] of [own, { width: 844, height: 390 }, { width: 390, height: 844 }].entries()) {
      if (!size) throw new Error('no viewport');
      await page.setViewportSize(size);
      await advance(page, 0);
      await shoot(page, info, `${i + 1}-${model}-${size.width}x${size.height}`);
      const fit = await expectClear(page);
      // The in-frame promise is for landscape screens; upright, the panel sits above the pad.
      if (size.width > size.height) expect(fit.panel.y, 'inside the bottom quarter').toBeGreaterThanOrEqual(0.75 * size.height);
    }
    expect(errors).toEqual([]);
  });
}
