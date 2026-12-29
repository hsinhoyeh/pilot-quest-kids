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
