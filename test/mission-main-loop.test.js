// The stamp, through the real composition root (#170, from the #166 judgment): js/app/main.js
// runs here on a fake page (test/support/fake-page.js) with the ?test=1 manual clock and the
// golden pilot, past the award to the end of the flight. mission.test.js pins that stepMission
// never re-arms an awarded mission; this pins that main.js itself does not rebuild or re-arm
// it between the touchdown and the stop, or after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import { SAVE_KEY } from '../js/core/save.js';
import { LANDING_TUNING } from '../js/vehicles/airplane/guidance.js';

register('./support/stub-scene-hook.js', import.meta.url);

const { runMain } = await import('./support/fake-page.js');
const { missionPilot } = await import('./support/golden-pilot.js');

/** The page's localStorage, so the test sees each save main.js writes. */
const stored = new Map();
/** @type {string[]} */
const saves = [];
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (/** @type {string} */ k) => stored.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => {
      stored.set(k, v);
      if (k === SAVE_KEY) saves.push(v);
    },
  },
});

const CHUNK_S = 0.5;

test('the real loop: after the stamp the mission is neither rebuilt nor re-armed, through the stop and beyond', async () => {
  const { hook } = await runMain('?mode=mission&test=1');
  hook.setPilot(/** @type {any} */ (missionPilot(1)));
  const target = hook.snapshot().mission?.target;
  assert.ok(target, 'a mission with a target');
  const done = { target, flownBy: true, heading: 'home', awarded: target };

  // The award is seen in the save, not in the mission, which is what is under test.
  for (let t = 0; t < 600 && saves.length === 0; t += CHUNK_S) hook.advance(CHUNK_S);
  assert.equal(saves.length, 1, 'the stamp was saved');
  assert.deepEqual(JSON.parse(/** @type {string} */ (saves[0])).stamps, [target]);
  const atAward = hook.snapshot();
  assert.deepEqual(atAward.mission, done, 'at the award');
  assert.ok(atAward.vehicle.speed > LANDING_TUNING.stopSpeed, 'still rolling, so the loop has steps left to run');

  // The rollout, the stop, and a minute after it.
  let stoppedAt = null;
  for (let t = 0; t < 120; t += CHUNK_S) {
    hook.advance(CHUNK_S);
    const s = hook.snapshot();
    assert.deepEqual(s.mission, done, `${t + CHUNK_S} s after the award`);
    if (stoppedAt === null && s.vehicle.speed <= LANDING_TUNING.stopSpeed) stoppedAt = t;
  }
  assert.ok(stoppedAt !== null && stoppedAt < 60, 'the plane stopped well inside the window');
  assert.equal(saves.length, 1, 'one save for the whole flight');
});
