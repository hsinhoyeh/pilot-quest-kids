// Start screen e2e (PRD S1). Every step takes a screenshot (test-results/).
import { test, expect } from '@playwright/test';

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

test('with only the default models the real start screen has no model row', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#start .vehicle-card')).toHaveCount(3);
  await expect(page.locator('#start .model-cards')).toHaveCount(0);
  await expect(page.locator('#start .model-card')).toHaveCount(0);
});

// The real A350-1000 and ferry are not in this slice, so the row is drawn with a two-model
// fixture registry through the page's own renderStart and the page's own css.
// The fixture operator line is a long sentence on purpose: a stress case for the height.
/** @type {ReadonlyArray<readonly [number, number]>} */
const TABLETS = [[1024, 768], [1180, 820], [1366, 1024]];
for (const [width, height] of TABLETS) {
  for (const lang of /** @type {const} */ (['en', 'zh-tw'])) {
    test(`the model row fits a ${width}x${height} tablet in ${lang}: nothing cut off, nothing overlapping, cards 48 px or bigger`, async ({ page }, info) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.evaluate(async (language) => {
        // Variable URLs, so tsc does not resolve them (the page serves them from /js).
        const urls = { screens: '/js/ui/screens.js', i18n: '/js/i18n/i18n.js', registry: '/js/vehicles/registry.js' };
        /** @type {{ renderStart: typeof import('../js/ui/screens.js').renderStart }} */
        const { renderStart } = await import(urls.screens);
        /** @type {{ createI18n: typeof import('../js/i18n/i18n.js').createI18n }} */
        const { createI18n } = await import(urls.i18n);
        /** @type {{ REGISTRY: typeof import('../js/vehicles/registry.js').REGISTRY }} */
        const { REGISTRY } = await import(urls.registry);
        /** @param {string} id @param {string} labelKey @param {string | null} operator */
        const extra = (id, labelKey, operator) => /** @type {any} */ ({
          spec: { id, vehicle: 'airplane', available: true, labelKey, card: 'assets/models/airplane.svg', feel: {}, camera: {}, livery: operator === null ? null : { nameKey: operator, colors: {} } },
          module: REGISTRY[0]?.module,
        });
        const registry = REGISTRY.map((e) => (e.id === 'airplane' ? { ...e, models: [...(e.models ?? []), extra('jet', 'vehicle_airplane', 'about_notAffiliated')] } : e));
        const root = /** @type {HTMLElement} */ (document.getElementById('start'));
        renderStart(root, { registry, i18n: createI18n(language), onStart() {}, onLang() {}, onPassport() {} });
        document.documentElement.lang = language === 'en' ? 'en' : 'zh-Hant-TW';
      }, lang);
      await expect(page.locator('#start .model-card')).toHaveCount(2);
      await page.screenshot({ path: info.outputPath(`model-row-${width}x${height}-${lang}.png`) });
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
