// Cockpit controls in a real browser (design doc, Test strategy §9, slice 7): every touch
// target is at least 48 px with an icon and a label, and the controls drive the input that
// the loop feeds the plane (the slider and the gear toggle show the mapped input back).
import { expect, test } from './support/test.js';

const IDS = ['throttle', 'up', 'down', 'left', 'right', 'flaps', 'gear'];

test('touch targets ≥ 48 px and every control has an icon and a label', async ({ page }) => {
  await page.goto('/?mode=free');
  const controls = page.locator('#controls .control');
  await expect(controls).toHaveCount(IDS.length);
  for (const id of IDS) {
    const el = page.locator(`#controls [data-control="${id}"]`);
    await expect(el).toBeVisible();
    const box = await el.boundingBox();
    expect(box, `${id} is laid out`).not.toBeNull();
    expect(box?.width ?? 0, `${id} width`).toBeGreaterThanOrEqual(48);
    expect(box?.height ?? 0, `${id} height`).toBeGreaterThanOrEqual(48);
    await expect(el.locator('.control-icon')).not.toBeEmpty();
    await expect(el.locator('.control-label')).not.toBeEmpty();
    await expect(el).toHaveAttribute('aria-label', /.+/);
  }
  // No two controls overlap, so a finger always lands on the one it aims at.
  const boxes = await Promise.all(IDS.map((id) => page.locator(`#controls [data-control="${id}"]`).boundingBox()));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (!a || !b) continue;
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect(overlap, `${IDS[i]} and ${IDS[j]} overlap`).toBe(false);
    }
  }
});

test('the throttle slider and the gear toggle drive the input the plane gets', async ({ page }) => {
  await page.goto('/?mode=free');
  const slider = page.locator('#controls [data-control="throttle"]');
  await expect(slider).toHaveAttribute('aria-valuenow', '0');
  const track = await page.locator('#controls .throttle-track').boundingBox();
  expect(track).not.toBeNull();
  if (!track) return;
  const x = track.x + track.width / 2;
  await page.mouse.move(x, track.y + track.height - 2);
  await page.mouse.down();
  await page.mouse.move(x, track.y + 1, { steps: 5 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute('aria-valuenow', /^(9\d|100)$/);

  const gear = page.locator('#controls [data-control="gear"]');
  await expect(gear).toHaveAttribute('aria-pressed', 'true');
  await gear.click();
  await expect(gear).toHaveAttribute('aria-pressed', 'false');
  await gear.click();
  await expect(gear).toHaveAttribute('aria-pressed', 'true');
});
