// Start screen e2e (PRD S1). Every step takes a screenshot (test-results/).
import { test, expect } from './support/test.js';

test('free fly starts in one tap and shows no target arrow', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.locator('#start')).toBeVisible();
  await expect(page.locator('#flight')).toBeHidden();
  await page.screenshot({ path: info.outputPath('1-start.png') });

  await page.locator('.mode-free').click(); // the one tap
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#flight')).toBeVisible();
  await expect(page.locator('canvas#view')).toBeVisible();
  await expect(page.locator('#target-card')).toBeHidden(); // free fly has no mission, so no arrow
  await page.screenshot({ path: info.outputPath('2-flight.png') });
});

test('the rocket is disabled "coming soon", the ship is selectable; start buttons are 48 px or bigger', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toBeEnabled();
  await expect(page.locator('.vehicle-card[data-vehicle="rocket"]')).toBeDisabled();
  await expect(page.locator('.vehicle-card[data-vehicle="rocket"] .coming-soon')).toHaveCount(1);
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toBeEnabled();
  for (const button of await page.locator('#start button').all()) {
    const box = await button.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
});

test('language toggle switches the language and is remembered after a reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const html = page.locator('html');
  const before = await html.getAttribute('lang');
  await page.locator('.lang-toggle').click();
  await expect(html).not.toHaveAttribute('lang', before ?? '');
  const after = await html.getAttribute('lang');
  expect(await page.evaluate(() => localStorage.getItem('pqk_save'))).toContain('"lang"');
  await page.reload();
  await expect(html).toHaveAttribute('lang', after ?? '');
});

test('the passport opens from the start screen and comes back', async ({ page }) => {
  await page.goto('/');
  await page.locator('.passport-button').click();
  await expect(page.locator('#passport')).toBeVisible();
  await expect(page.locator('#start')).toBeHidden();
  await page.locator('.back-button').click();
  await expect(page.locator('#start')).toBeVisible();
});

test('?mode=free skips the start screen and goes straight to the flight', async ({ page }) => {
  await page.goto('/?mode=free');
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#flight')).toBeVisible();
});

test('?mode=mission skips the start screen and shows the target card', async ({ page }) => {
  await page.goto('/?mode=mission');
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#target-card')).toBeVisible();
});

// The ship is offered in normal play since #72. ?test=1 only adds the hook, to read the spawn.
test('the ship card starts a ship flight with throttle and rudder only', async ({ page }, info) => {
  await page.goto('/?test=1');
  const ship = page.locator('.vehicle-card[data-vehicle="ship"]');
  await expect(ship).toBeEnabled();
  await expect(ship.locator('.coming-soon')).toHaveCount(0);
  await expect(page.locator('.vehicle-card[data-vehicle="rocket"]')).toBeDisabled();
  await ship.click();
  await expect(ship).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: info.outputPath('ship-1-card.png') });

  // A language toggle redraws the start screen: the chosen vehicle must survive it.
  await page.locator('.lang-toggle').click();
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('.mode-free').click(); // the one tap that starts the flight
  await expect(page.locator('#start')).toBeHidden();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  await expect(page.locator('canvas#view')).toBeVisible();
  const spawn = await page.evaluate(() => /** @type {any} */ (window).pqk.snapshot().vehicle.pos);
  expect(spawn.x).toBeLessThan(0); // the harbor is on the west coast
  // Only the ship's controls: no pitch buttons, no flaps, no gear.
  await expect(page.locator('#controls [data-control="throttle"]')).toBeVisible();
  for (const id of ['up', 'down', 'flaps', 'gear']) await expect(page.locator(`#controls [data-control="${id}"]`)).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('ship-2-flight.png') });
});

test('in normal play, with no flag at all, the ship card is selectable and starts a ship flight', async ({ page }) => {
  await page.goto('/');
  const ship = page.locator('.vehicle-card[data-vehicle="ship"]');
  await expect(ship).toBeEnabled();
  await expect(ship.locator('.coming-soon')).toHaveCount(0);
  await ship.click();
  await page.locator('.mode-mission').click();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  await expect(page.locator('#target-card')).toBeVisible();
});

test('the chosen vehicle is still chosen after a reload, and a fresh visit still defaults to the airplane', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  await page.reload();
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.vehicle-card[data-vehicle="airplane"]')).toHaveAttribute('aria-pressed', 'false');
});

test('the not-affiliated note is on the start screen in both languages, readable and inside the screen', async ({ page }, info) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const about = page.locator('#start .start-about');
  const html = page.locator('html');
  const check = async (/** @type {string} */ lang) => {
    await expect(html).toHaveAttribute('lang', lang);
    await expect(about).toBeVisible();
    const box = await about.boundingBox();
    const vp = page.viewportSize();
    expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(vp?.height ?? 0);
    expect(Number.parseFloat(await about.evaluate((e) => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  };
  await check('en');
  await expect(about).toContainText('not affiliated with an aircraft maker');
  await page.screenshot({ path: info.outputPath('about-en.png') });
  await page.locator('.lang-toggle').click();
  await check('zh-Hant-TW');
  expect((await about.locator('.zy-c').allTextContents()).join('')).toContain('關係'); // the characters, apart from their zhuyin
  expect(await about.locator('.zy').count()).toBeGreaterThan(20); // zhuyin over the characters
  await page.screenshot({ path: info.outputPath('about-zh.png') });
});

// ---- model cards (vehicle models, M3) -----------------------------------------------------

/**
 * Draws the start screen again through the page's own renderStart and css, with a registry in
 * which the airplane and the ship each offer at least two models: the real models where they
 * exist, else a fixture model (so this file does not depend on which real models have shipped).
 * The fixture's operator line is a long sentence on purpose: a stress case for the height.
 * With `single`, that vehicle keeps only its default model, so it has a single choice and no
 * model row (the row comes and goes as the vehicle cards are tapped, #195).
 * @param {import('@playwright/test').Page} page
 * @param {'en' | 'zh-tw'} lang
 * @param {'airplane' | 'ship'} [single]
 */
async function drawTwoModelScreen(page, lang, single) {
  await page.evaluate(async ({ language, only }) => {
    // Variable URLs, so tsc does not resolve them (the page serves them from /js).
    const urls = { screens: '/js/ui/screens.js', i18n: '/js/i18n/i18n.js', registry: '/js/vehicles/registry.js' };
    /** @type {{ renderStart: typeof import('../js/ui/screens.js').renderStart }} */
    const { renderStart } = await import(urls.screens);
    /** @type {{ createI18n: typeof import('../js/i18n/i18n.js').createI18n }} */
    const { createI18n } = await import(urls.i18n);
    /** @type {{ REGISTRY: typeof import('../js/vehicles/registry.js').REGISTRY }} */
    const { REGISTRY } = await import(urls.registry);
    const registry = REGISTRY.map((e) => {
      if (e.id === only) return { ...e, models: (e.models ?? []).slice(0, 1) };
      const real = (e.models ?? []).filter((m) => m.spec.available);
      if (e.id === 'rocket' || real.length >= 2) return e;
      const extra = /** @type {any} */ ({
        spec: { id: `${e.id}-fixture`, vehicle: e.id, available: true, labelKey: 'vehicle_ship', card: `assets/models/${e.id}.svg`, feel: {}, camera: {}, livery: { nameKey: 'about_notAffiliated', colors: {} } },
        module: e.module,
      });
      return { ...e, models: [...(e.models ?? []), extra] };
    });
    const root = /** @type {HTMLElement} */ (document.getElementById('start'));
    renderStart(root, { registry, i18n: createI18n(language), onStart() {}, onLang() {}, onPassport() {} });
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-Hant-TW';
  }, { language: lang, only: single });
}

test('the real start screen draws a model row for the airplane and for the ship (the A350-1000, the ferry, the container ship, the tugboat and the tall ship are models)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#start .vehicle-card')).toHaveCount(3);
  await expect(page.locator('#start .model-cards')).toHaveCount(1);
  await expect(page.locator('#start .model-card[data-model="airplane"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card[data-model="a350-1000"]')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  await expect(page.locator('#start .model-card')).toHaveCount(5);
  await expect(page.locator('#start .model-card[data-model="ship"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card[data-model="ferry"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#start .model-card[data-model="container"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#start .model-card[data-model="tug"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#start .model-card[data-model="tallship"]')).toHaveAttribute('aria-pressed', 'false');
});

test('a tapped model card is remembered under its own key and still pressed after a reload', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('#start .model-card[data-model="a350-1000"]').click();
  await expect(page.locator('#start .model-card[data-model="a350-1000"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('pqk_model_airplane'))).toBe('a350-1000');
  expect(await page.evaluate(() => localStorage.getItem('pqk_save'))).toBeNull();
  await page.reload();
  await expect(page.locator('#start .model-card[data-model="a350-1000"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card[data-model="airplane"]')).toHaveAttribute('aria-pressed', 'false');
});

// A link starts the flight it names but never changes the child's saved vehicle or model.
test('?mode=mission&model=ship starts the ship and writes no remembered vehicle or model', async ({ page }) => {
  await page.goto('/?mode=mission&model=ship');
  await expect(page.locator('#flight[data-model="ship"]')).toBeVisible();
  await expect(page.locator('#flight')).toHaveAttribute('data-vehicle', 'ship');
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => k === 'pqk_vehicle' || k.startsWith('pqk_model_'))).toEqual([]);
});

test('?mode=free&model=a350-1000 starts the A350-1000 and writes no remembered vehicle or model', async ({ page }) => {
  await page.goto('/?mode=free&model=a350-1000');
  await expect(page.locator('#flight[data-model="a350-1000"]')).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => k === 'pqk_vehicle' || k.startsWith('pqk_model_'))).toEqual([]);
});

// The model row comes and goes in a real browser as the vehicle cards are tapped: a vehicle with
// one model draws no row, a vehicle with two or more does (#195; the real registry has five
// airplane models and five ship models).
test('with the ship reduced to one model, tapping Ship removes the model row and tapping Airplane brings it back', async ({ page }) => {
  await page.goto('/');
  await drawTwoModelScreen(page, 'en', 'ship');
  await expect(page.locator('#start .model-card')).toHaveCount(5); // the airplane's five
  await page.locator('.vehicle-card[data-vehicle="ship"]').click();
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#start .model-card')).toHaveCount(0);
  await expect(page.locator('#start .mode-mission')).toBeVisible();
  await page.locator('.vehicle-card[data-vehicle="airplane"]').click();
  await expect(page.locator('#start .model-card')).toHaveCount(5);
  await expect(page.locator('#start .model-card[data-model="airplane"]')).toHaveAttribute('aria-pressed', 'true');
});

// Keyboard and switch users: a vehicle card keeps focus after Enter or Space, and Tab moves on
// to the next control in the page (a model card when the row is there, else Mission).
/** @param {import('@playwright/test').Page} page @param {string} vehicle @param {'Enter' | 'Space'} key */
async function pressVehicle(page, vehicle, key) {
  const card = page.locator(`.vehicle-card[data-vehicle="${vehicle}"]`);
  await card.focus();
  await page.keyboard.press(key);
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-vehicle') ?? document.activeElement?.tagName);
  expect(focused, `focus after ${key} on ${vehicle}`).toBe(vehicle);
  const next = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#start button')].filter((b) => !(/** @type {HTMLButtonElement} */ (b)).disabled);
    const at = buttons.indexOf(/** @type {Element} */ (document.activeElement));
    const b = buttons[at + 1];
    return b ? `${b.className}|${b.getAttribute('data-model') ?? ''}` : null;
  });
  await page.keyboard.press('Tab');
  const tabbed = await page.evaluate(() => `${document.activeElement?.className}|${document.activeElement?.getAttribute('data-model') ?? ''}`);
  expect(tabbed, `Tab after ${key} on ${vehicle}`).toBe(next);
}

test('on the real start screen a vehicle card keeps keyboard focus after Enter and Space, and Tab goes on to the next control', async ({ page }) => {
  await page.goto('/');
  for (const key of /** @type {const} */ (['Enter', 'Space'])) {
    await pressVehicle(page, 'ship', key);
    await pressVehicle(page, 'airplane', key);
  }
});

test('with a model row on both vehicles, Ship then Airplane keep keyboard focus (Enter and Space) as the row changes', async ({ page }) => {
  await page.goto('/');
  await drawTwoModelScreen(page, 'en');
  await expect(page.locator('#start .model-card').first()).toBeVisible();
  for (const key of /** @type {const} */ (['Enter', 'Space'])) {
    await pressVehicle(page, 'ship', key);
    await expect(page.locator('#start .model-card').first()).toHaveAttribute('data-model', /ship/);
    await pressVehicle(page, 'airplane', key);
    await expect(page.locator('#start .model-card').first()).toHaveAttribute('data-model', 'airplane');
  }
});

/** @type {ReadonlyArray<readonly [number, number]>} */
const TABLETS = [[1024, 768], [1180, 820], [1366, 1024]];
for (const [width, height] of TABLETS) {
  for (const lang of /** @type {const} */ (['en', 'zh-tw'])) {
    for (const vehicle of /** @type {const} */ (['airplane', 'ship'])) {
      test(`the ${vehicle} model row fits a ${width}x${height} tablet in ${lang}: nothing cut off, nothing overlapping, cards 48 px or bigger`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await drawTwoModelScreen(page, lang);
        await page.locator(`.vehicle-card[data-vehicle="${vehicle}"]`).click();
        expect(await page.locator('#start .model-card').count()).toBeGreaterThanOrEqual(2);
        await page.screenshot({ path: info.outputPath(`model-row-${vehicle}-${width}x${height}-${lang}.png`) });
        /** @type {{ cls: string; top: number; bottom: number; left: number; right: number }[]} */
        const boxes = await page.locator('#start > *').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { cls: e.className, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }));
        expect(boxes.map((b) => b.cls)).toContain('model-cards');
        for (const b of boxes) {
          expect(b.top, `${b.cls} top`).toBeGreaterThanOrEqual(0);
          expect(b.bottom, `${b.cls} bottom`).toBeLessThanOrEqual(height);
          expect(b.left, `${b.cls} left`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${b.cls} right`).toBeLessThanOrEqual(width);
        }
        for (let i = 1; i < boxes.length; i++) expect(boxes[i]?.top ?? 0, `${boxes[i]?.cls} below ${boxes[i - 1]?.cls}`).toBeGreaterThanOrEqual(boxes[i - 1]?.bottom ?? 0);
        for (const card of await page.locator('#start .model-card').all()) {
          const box = await card.boundingBox();
          expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
        }
      });
    }
  }
}

// ---- phones (#183) -------------------------------------------------------------------------

/** @typedef {{ name: string; top: number; bottom: number; left: number; right: number }} Box */

/** @param {import('@playwright/test').Page} page @param {string} selector @returns {Promise<Box[]>} viewport boxes, page order */
const boxesOf = (page, selector) => page.locator(selector).evaluateAll((els) => els.map((e) => {
  const r = e.getBoundingClientRect();
  return { name: `${e.className} ${e.getAttribute('data-vehicle') ?? e.getAttribute('data-model') ?? ''}`, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
}));

/** @param {Box[]} boxes no two of them share any area (half a pixel of rounding allowed) */
function expectNoOverlap(boxes) {
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(across > 0.5 && down > 0.5, `${a.name} overlaps ${b.name}`).toBe(false);
    }
  });
}

/**
 * Finger swipes, as the browser sees them: unlike setting scrollTop from a script, they do not
 * move a box that the user cannot scroll. Each one drags most of the screen's height; a few in a
 * row reach the end of a screen this size. The finger runs down the left edge, on the background.
 * @param {import('@playwright/test').Page} page
 * @param {'up' | 'down'} way the way the finger moves: up shows what is further down
 */
async function swipe(page, way) {
  const height = page.viewportSize()?.height ?? 0;
  const [from, to] = way === 'up' ? [0.9, 0.1] : [0.1, 0.9];
  const cdp = await page.context().newCDPSession(page);
  const at = (/** @type {number} */ part) => [{ x: 8, y: Math.round(height * (from + (to - from) * part)) }];
  for (let flick = 0; flick < 3; flick++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let step = 1; step <= 20; step++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step / 20) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await cdp.detach();
}

/** @type {ReadonlyArray<readonly [number, number]>} */
const PHONES = [[375, 667], [667, 375]];
for (const [width, height] of PHONES) {
  test.describe(`on a ${width}x${height} phone`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    for (const lang of /** @type {const} */ (['en', 'zh-tw'])) {
      for (const vehicle of /** @type {const} */ (['airplane', 'ship'])) {
        test(`the ${vehicle} start screen in ${lang} scrolls from the title to the not-affiliated note, nothing cut off or overlapping`, async ({ page }, info) => {
          await page.goto('/');
          await page.evaluate((language) => { localStorage.clear(); localStorage.setItem('pqk_save', JSON.stringify({ v: 1, lang: language, stamps: [] })); }, lang);
          await page.reload();
          await expect(page.locator('html')).toHaveAttribute('lang', lang === 'en' ? 'en' : 'zh-Hant-TW');
          await page.locator(`.vehicle-card[data-vehicle="${vehicle}"]`).click();
          await page.locator('#start').evaluate((e) => { e.scrollTop = 0; });

          const parts = await boxesOf(page, '#start > *');
          expect(parts[0]?.top, 'the title starts on the screen').toBeGreaterThanOrEqual(0);
          for (const b of [...parts, ...await boxesOf(page, '#start button')]) {
            expect(b.left, `${b.name} left`).toBeGreaterThanOrEqual(0);
            expect(b.right, `${b.name} right`).toBeLessThanOrEqual(width);
          }
          expectNoOverlap(parts);
          expectNoOverlap(await boxesOf(page, '#start button'));
          await page.screenshot({ path: info.outputPath(`phone-${vehicle}-${lang}-top.png`) });

          await swipe(page, 'up');
          await expect.poll(async () => (await boxesOf(page, '#start .start-about'))[0]?.bottom, { message: 'the end of the note' }).toBeLessThanOrEqual(height);
          await page.screenshot({ path: info.outputPath(`phone-${vehicle}-${lang}-bottom.png`) });

          await swipe(page, 'down');
          await expect.poll(async () => (await boxesOf(page, '#start .start-title'))[0]?.top, { message: 'back to the title' }).toBeGreaterThanOrEqual(0);
        });
      }
    }
  });
}

// ---- the passport on phones (#254) ---------------------------------------------------------

for (const [width, height] of PHONES) {
  test.describe(`the passport on a ${width}x${height} phone`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });
    for (const lang of /** @type {const} */ (['en', 'zh-tw'])) {
      test(`in ${lang}, swiping reaches every stamp and comes back to the back button`, async ({ page }, info) => {
        await page.goto('/');
        await page.evaluate((language) => { localStorage.clear(); localStorage.setItem('pqk_save', JSON.stringify({ v: 1, lang: language, stamps: ['taipei101', 'eiffel', 'fuji'] })); }, lang);
        await page.reload();
        await page.locator('.passport-button').click();
        await expect(page.locator('#passport .stamp-got')).toHaveCount(3);

        const stamps = await boxesOf(page, '#passport .stamp');
        for (const b of stamps) {
          expect(b.left, `${b.name} left`).toBeGreaterThanOrEqual(0);
          expect(b.right, `${b.name} right`).toBeLessThanOrEqual(width);
        }
        expectNoOverlap(stamps);
        expect(stamps.at(-1)?.bottom, 'the last stamp starts below the fold').toBeGreaterThan(height);

        // The scroll moves every stamp by the same amount and no stamp is taller than the screen,
        // so the first one on screen at the top and the last one at the end means all are reachable.
        for (const b of stamps) expect(b.bottom - b.top, `${b.name} height`).toBeLessThanOrEqual(height);
        expect(stamps[0]?.top, 'the first stamp is not above the screen').toBeGreaterThanOrEqual(0);

        await swipe(page, 'up');
        await expect.poll(async () => (await boxesOf(page, '#passport .stamp')).at(-1)?.bottom, { message: 'the end of the last stamp' }).toBeLessThanOrEqual(height);
        await page.screenshot({ path: info.outputPath(`phone-passport-${lang}-bottom.png`) });

        await swipe(page, 'down');
        await expect.poll(async () => (await boxesOf(page, '#passport .back-button'))[0]?.top, { message: 'back to the back button' }).toBeGreaterThanOrEqual(0);
        await page.locator('#passport .back-button').click();
        await expect(page.locator('#start')).toBeVisible();
      });
    }
  });
}
