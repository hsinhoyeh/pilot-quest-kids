// The view hides the glide-path hoops whenever the shown vehicle is not in the approach corridor
// (#164, from the #162 judgment). The real js/app/main.js and the real js/view/scene.js run on the
// fake page with the ?test=1 manual clock; only the WebGL renderer is stubbed
// (test/support/stub-webgl.js), so what is read is the visibility of the hoops in the scene drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/stub-webgl-hook.js', import.meta.url);

const { runMain } = await import('./support/fake-page.js');
const { missionPilot } = await import('./support/golden-pilot.js');
const { inApproachCorridor } = await import('../js/world/approach.js');

/** The hoops' visibility, one entry per draw since the last runMain. */
const drawn = () => /** @type {{ __pqkHoops: (boolean | undefined)[] }} */ (/** @type {unknown} */ (globalThis)).__pqkHoops;

/** runMain with a fresh record of the draws. */
async function run(/** @type {string} */ search) {
  Object.assign(globalThis, { __pqkHoops: [] });
  return runMain(search);
}

test('the airplane mission: the hoops are drawn in the approach corridor and hidden everywhere else', async () => {
  const { hook } = await run('?mode=mission&test=1');
  hook.setPilot(/** @type {any} */ (missionPilot(1)));
  assert.deepEqual(drawn(), [false], 'the first draw, on the home runway');
  /** @type {boolean[]} the runs of hidden and shown, in order */
  const runs = [false];
  // 440 s, the takeoff to the stamp and the end of the script, drawn every half second.
  for (let i = 0; i < 880; i++) {
    hook.advance(0.5);
    const want = inApproachCorridor(hook.snapshot().vehicle);
    assert.equal(drawn().at(-1), want, `after ${(i + 1) / 2} s: hoops shown`);
    if (want !== runs.at(-1)) runs.push(want);
  }
  assert.equal(drawn().length, 881, 'every advance drew the scene');
  assert.equal(hook.snapshot().stepId, 'end', 'the script ran to its end');
  assert.deepEqual(runs.slice(-2), [true, false], 'shown on the approach, then hidden again after it');
});

test('the ship: the hoops are never drawn', async () => {
  const { hook } = await run('?mode=free&test=1&model=ship');
  assert.equal(hook.snapshot().modelId, 'ship');
  for (let i = 0; i < 10; i++) hook.advance(0.5);
  assert.deepEqual(drawn(), new Array(11).fill(false));
});
