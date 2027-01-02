// The arrow a child sees (#90): the target card's drawn rotation, checked against where the
// mission's arrow really points for the sim state on the page. The scripted pilots compute
// their own arrow, so without this a card drawing the wrong target still passes the flight.
import { expect } from './test.js';

/**
 * Asserts `#target-card .target-arrow` is turned to `missionArrow` of the page's current
 * state, rounded to the card's 2-degree step. Call it right after the clock was advanced.
 * @param {import('@playwright/test').Page} page
 * @param {'airplane' | 'ship'} vehicle the ship's arrow leads to docks, not landmarks
 */
export async function expectDrawnArrow(page, vehicle) {
  const deg = await page.evaluate(async (v) => {
    const missionUrl = '/js/core/mission.js';
    const shipUrl = '/js/vehicles/ship/index.js';
    /** @type {typeof import('../../js/core/mission.js')} */
    const { missionArrow } = await import(missionUrl);
    /** @type {typeof import('../../js/vehicles/ship/index.js')} */
    const { shipArrowTarget } = await import(shipUrl);
    const hook = /** @type {{ pqk: import('../../js/app/test-hook.js').TestApi }} */ (/** @type {unknown} */ (window)).pqk;
    const { mission, vehicle: state } = hook.snapshot();
    const arrow = missionArrow(mission, state, v === 'ship' ? shipArrowTarget : undefined);
    return arrow === null ? null : Math.round(arrow / 2) * 2;
  }, vehicle);
  expect(deg, 'a mission has an arrow').not.toBeNull();
  await expect(page.locator('#target-card .target-arrow'), `the ${vehicle}'s drawn arrow`)
    .toHaveAttribute('style', `transform: rotate(${deg}deg);`);
}
