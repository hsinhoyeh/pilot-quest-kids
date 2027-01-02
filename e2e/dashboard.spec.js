// The cockpit panel in a real browser (cockpit dashboard design, test section 5). It shows in
// the cockpit view only, in the HUD's place; switching views moves nothing else; it stays inside
// the bottom quarter and covers no control, the co-pilot bubble sitting just above it (#245).
// What it shows follows the flight (#247): the radar agrees with the target card's arrow, the
// dials read the speed and height, an unchanged state redraws nothing, and on final the runway
// is above the panel. A screenshot at every step. The instruments' maths is tested in Node.
// Every case flies the low tier: only ground.spec.js may ask for the high one (#267), and the
// panel is DOM over the canvas, the same in both.
import { expect, test } from './support/test.js';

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
 */
async function fly(page, model) {
  /** @type {string[]} */
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const own = new URL(test.info().project.use.baseURL ?? '').origin;
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.protocol.startsWith('http') && url.origin !== own) errors.push(`request to ${url.origin}`);
  });
  await page.goto(`/?mode=mission&model=${model}&test=1`);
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

for (const { name, model, kinds } of VEHICLES) {
  test(`${name}, low tier: the panel takes the HUD's place, and no other element moves`, async ({ page }, info) => {
    const errors = await fly(page, model);
    await switchTo(page, 'cockpit');
    expect((await advance(page, 0)).dashboard?.shown).toBe(true);
    await expect(page.locator('#dashboard')).toBeVisible();
    await expect(page.locator('#hud')).toBeHidden();
    expect(await instruments(page)).toEqual(kinds);
    await shoot(page, info, `1-${model}-cockpit`);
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
      if (view === 'chase' || view === 'cockpit') await shoot(page, info, `${i + 2}-${model}-${view}-after-tap`);
    }
    expect(errors).toEqual([]);
  });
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
    const errors = await fly(page, model);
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

test('every ship model has the same panel: radar, compass and speed, no altimeter', async ({ page }, info) => {
  for (const model of ['ship', 'ferry', 'container', 'tug', 'tallship']) {
    const errors = await fly(page, model);
    await switchTo(page, 'cockpit');
    const snap = await advance(page, 0);
    expect(snap.modelId).toBe(model);
    expect(await instruments(page), model).toEqual(['radar', 'compass', 'speed']);
    await shoot(page, info, `${model}-bridge`);
    expect(errors, model).toEqual([]);
  }
});

test('zh-TW: every instrument is named with zhuyin, the compass point too', async ({ page }, info) => {
  const errors = await fly(page, 'airplane');
  await advance(page, 0);
  const names = page.locator('#dashboard .dash-label .dash-name');
  await expect(names).toHaveCount(4);
  for (const el of [...await names.all(), page.locator('#dashboard .dash-point')]) {
    expect(await el.locator('.zy').count(), 'zhuyin beside the characters').toBeGreaterThan(0);
  }
  // The runway points north.
  await expect(page.locator('[data-instrument="compass"] .dash-face')).toHaveAttribute('aria-label', '指南針：北，0°');
  await shoot(page, info, 'zh-tw');
  expect(errors).toEqual([]);
});

/** The HUD bar's zone and what the dial says at the same moment. @param {Page} page */
async function speedDial(page) {
  const face = page.locator('[data-instrument="speed"] .dash-face');
  const hud = await page.locator('#hud .gauge-speed').getAttribute('class');
  return {
    hudZone: /gauge-(green|yellow|red)/.exec(hud ?? '')?.[1],
    zone: await face.getAttribute('data-zone'),
    value: Number(await face.getAttribute('aria-valuenow')),
    text: await face.getAttribute('aria-valuetext'),
  };
}

const ZONE_ZH = { green: '綠色', yellow: '黃色', red: '紅色' };

for (const { model, step, full } of /** @type {const} */ ([
  { model: 'airplane', step: 5, full: 60 }, // 216 km/h is past the 40 m/s rotate speed
  { model: 'ship', step: 1, full: 30 },
])) {
  test(`the ${model}'s dials read the flight, and an unchanged state redraws nothing`, async ({ page }, info) => {
    const errors = await fly(page, model);
    await switchTo(page, 'cockpit');

    /** @param {TestSnapshot} snap @param {'red' | 'green'} zone */
    const reads = async (snap, zone) => {
      const dial = await speedDial(page);
      expect(dial.value, 'km/h, to the dial\'s step').toBe(Math.round((snap.vehicle.speed * 3.6) / step) * step);
      expect(dial.zone, 'the HUD\'s zone').toBe(dial.hudZone);
      expect(dial.zone).toBe(zone);
      expect(dial.text).toBe(`${dial.value} 公里/小時，${ZONE_ZH[zone]}`);
      if (model === 'airplane') {
        await expect(page.locator('[data-instrument="altitude"] .dash-face'))
          .toHaveAttribute('aria-valuenow', String(Math.round(snap.vehicle.pos.y / 10) * 10));
      }
    };

    // Standing on the runway the plane is short of flying speed; a ship at rest is in the green.
    const still = await advance(page, 0);
    expect(still.vehicle.speed).toBe(0);
    await reads(still, model === 'airplane' ? 'red' : 'green');
    await shoot(page, info, `1-${model}-still`);

    const again = await advance(page, 0);
    expect(again.dashboard?.redraws, 'nothing changed, nothing redrawn').toEqual(still.dashboard?.redraws);
    expect(still.dashboard?.redraws.speed, 'and the count is a real one').toBeGreaterThan(0);

    await page.evaluate(() => {
      const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
      hook.setPilot(() => ({ throttle: 1, pitch: 0, bank: 0, flaps: false, gear: true }));
    });
    let snap = await advance(page, 3);
    for (let t = 3; t < full && model === 'airplane' && snap.vehicle.speed < 40; t += 1) snap = await advance(page, 1);
    expect(snap.vehicle.speed).toBeGreaterThan(model === 'airplane' ? 40 : 1);
    await reads(snap, 'green');
    expect(snap.dashboard?.redraws.speed).toBeGreaterThan(still.dashboard?.redraws.speed ?? 0);
    await shoot(page, info, `2-${model}-under-way`);
    expect(errors).toEqual([]);
  });
}

/** @param {number} deg @returns {number} the same angle in -180..180 */
const wrapDeg = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/**
 * Where the radar draws `mark`, as degrees clockwise from the nose, read off the SVG.
 * @param {Page} page
 * @param {string} mark
 */
async function drawnBearing(page, mark) {
  const el = page.locator(`#dashboard .dash-mark[data-mark="${mark}"]`);
  await expect(el).toHaveAttribute('data-highlighted', 'true');
  // Not toBeVisible(): a bar is a line, and a line lying level or upright has a box of no size.
  await expect(el).toHaveAttribute('visibility', 'visible');
  await expect(page.locator('#dashboard .dash-mark[data-highlighted="true"][visibility="visible"]'), 'one highlight').toHaveCount(1);
  const at = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(await el.getAttribute('transform') ?? '');
  expect(at, `${mark} is placed`).not.toBeNull();
  return (Math.atan2(Number(at?.[1]), -Number(at?.[2])) * 180) / Math.PI;
}

/** The target card arrow's drawn rotation, in degrees. @param {Page} page */
async function arrowDeg(page) {
  const style = await page.locator('#target-card .target-arrow').getAttribute('style');
  return Number(/rotate\(([-\d.]+)deg\)/.exec(style ?? '')?.[1] ?? NaN);
}

test('the radar agrees with the flight, and on final the runway is above the panel', async ({ page }, info) => {
  test.setTimeout(360_000); // a whole mission; CI runners render SwiftShader slower
  const errors = await fly(page, 'airplane');
  await switchTo(page, 'cockpit');
  await page.evaluate(async () => {
    const url = '/test/support/golden-pilot.js';
    const golden = await import(url);
    /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk.setPilot(golden.missionPilot(1));
  });
  const places = await page.evaluate(async () => {
    const missionUrl = '/js/core/mission.js';
    const terrainUrl = '/js/world/terrain.js';
    const approachUrl = '/js/world/approach.js';
    /** @type {typeof import('../js/core/mission.js')} */
    const { landmarkById } = await import(missionUrl);
    /** @type {typeof import('../js/world/terrain.js')} */
    const { RUNWAY, WORLD } = await import(terrainUrl);
    /** @type {typeof import('../js/world/approach.js')} */
    const { APPROACH } = await import(approachUrl);
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    const target = hook.snapshot().mission?.target;
    const aimZ = -RUNWAY.length / 2 + APPROACH.aimAlong;
    return { target: target ?? '', at: target && landmarkById(target)?.pos, aim: { x: 0, y: WORLD.heightAt(0, aimZ), z: aimZ } };
  });
  const { target, at, aim } = places;
  expect(at, 'the mission names a landmark').toBeDefined();
  if (!at) return;

  // Each `advance` draws one frame, which is what costs time on CI (#348): long steps, and
  // short ones only where the moment matters.
  // Out to the landmark: the drawn mark and the card's arrow point the same way (the card turns
  // in 2° steps), until so near that the radar's own 1/128 steps are coarser than that.
  let snap = await advance(page, 0);
  let compared = 0;
  const bearings = new Set();
  for (let t = 0; t < 600 && snap.mission?.heading === 'landmark'; t += 10) {
    const away = Math.hypot(at.x - snap.vehicle.pos.x, at.z - snap.vehicle.pos.z);
    if (away > 2000) {
      const arrow = await arrowDeg(page);
      expect(Math.abs(wrapDeg((await drawnBearing(page, target)) - arrow)), `arrow at ${arrow}°, ${away.toFixed(0)} m out`).toBeLessThanOrEqual(2);
      bearings.add(Math.round(arrow / 20));
      if (compared++ === 0) await shoot(page, info, '1-radar-target-highlighted');
    }
    snap = await advance(page, 10);
  }
  expect(compared, 'compared on the way out').toBeGreaterThan(3);
  expect(bearings.size, 'in more than one direction').toBeGreaterThan(1);

  // After the fly-by the runway is highlighted, where home really is. (The card's arrow leads to
  // the approach corridor instead, design decision 3.)
  expect(snap.mission?.heading).toBe('home');
  snap = await advance(page, 5);
  const { pos, heading } = snap.vehicle;
  const home = (Math.atan2(-pos.x, -pos.z) - heading) * 180 / Math.PI;
  expect(Math.abs(wrapDeg((await drawnBearing(page, 'home')) - home))).toBeLessThanOrEqual(2);
  await shoot(page, info, '2-radar-home-highlighted');

  // On final, 1 km before the aim point, in the real camera and the real layout.
  const toAim = () => aim.z - snap.vehicle.pos.z;
  for (let t = 0; t < 900 && !(snap.phase === 'landing' && toAim() <= 1000);) {
    const step = snap.phase === 'landing' && toAim() < 1600 ? 1 : 10;
    snap = await advance(page, step);
    t += step;
  }
  expect(snap.phase).toBe('landing');
  expect(toAim()).toBeLessThanOrEqual(1000);
  expect(toAim(), 'still short of the aim point').toBeGreaterThan(800);
  const { rendered } = snap;
  expect(rendered, 'the renderer drew a frame').not.toBeNull();
  if (!rendered) return;
  /** @param {readonly number[]} m column-major @param {readonly number[]} v */
  const mul = (m, v) => [0, 1, 2, 3].map((r) => v.reduce((sum, x, c) => sum + (m[c * 4 + r] ?? 0) * x, 0));
  const [x = 0, y = 0, , w = 0] = mul(rendered.projection, mul(rendered.worldInverse, [aim.x, aim.y, -aim.z, 1]));
  const size = page.viewportSize();
  const panel = await page.locator('#dashboard').boundingBox();
  if (!size || !panel) throw new Error('no panel');
  expect(w, 'ahead of the eye').toBeGreaterThan(0);
  expect(Math.abs(x / w), 'on the screen').toBeLessThanOrEqual(1);
  const py = ((1 - y / w) / 2) * size.height;
  expect(py, 'on the screen').toBeGreaterThan(0);
  expect(py, 'above the panel').toBeLessThan(panel.y);
  await shoot(page, info, '3-runway-above-panel-on-final');
  expect(errors).toEqual([]);
});

test('the bridge radar highlights the target dock where it is', async ({ page }, info) => {
  const errors = await fly(page, 'ship');
  await switchTo(page, 'cockpit');
  await page.evaluate(() => {
    const hook = /** @type {{ pqk: TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    hook.setPilot(() => ({ throttle: 1, pitch: 0, bank: 1, flaps: false, gear: false }));
  });
  for (const [i, seconds] of [0, 8, 8].entries()) {
    const snap = await advance(page, seconds);
    const target = snap.mission?.target ?? '';
    const dock = await page.evaluate(async (id) => {
      const url = '/js/world/ship-pads.js';
      /** @type {typeof import('../js/world/ship-pads.js')} */
      const { SHIP_PADS } = await import(url);
      return SHIP_PADS.find((p) => p.landmarkId === id)?.dockPos;
    }, target);
    expect(dock, 'the target has a dock').toBeDefined();
    if (!dock) return;
    const { pos, heading } = snap.vehicle;
    const truth = ((Math.atan2(dock.x - pos.x, dock.z - pos.z) - heading) * 180) / Math.PI;
    // 3°: a dock pinned to the rim or near the centre sits on the radar's 1/128 steps.
    expect(Math.abs(wrapDeg((await drawnBearing(page, `dock:${target}`)) - truth))).toBeLessThanOrEqual(3);
    await expect(page.locator('#dashboard .dash-mark[data-mark="harbor"]')).toHaveAttribute('visibility', 'visible');
    await expect(page.locator('#dashboard .dash-coast'), 'the coastline is drawn').toHaveAttribute('d', /^M/);
    await shoot(page, info, `${i + 1}-dock-highlighted`);
  }
  expect(errors).toEqual([]);
});
