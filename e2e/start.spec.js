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

test('ship and rocket are disabled "coming soon"; start buttons are 48 px or bigger', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.vehicle-card[data-vehicle="ship"]')).toBeDisabled();
  await expect(page.locator('.vehicle-card[data-vehicle="rocket"]')).toBeDisabled();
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
