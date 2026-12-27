// Shoreline warm-up (#68, judgment on PR #73): the first distanceToShore call samples the
// whole shoreline (~300 ms cold). The ship samples it at spawn, outside the frame loop, so no
// call inside the loop pays for it. Its own file, so the shoreline cache starts cold here.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP } from '../js/vehicles/ship/index.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD, shoreSampleCount, warmShore } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

test('warm-up: spawning the ship samples the shoreline once, and the first in-loop distanceToShore does not sample', () => {
  assert.equal(shoreSampleCount(), 0, 'cold: nothing sampled at import');
  AIRPLANE.spawn(HOME_RUNWAY_START);
  assert.equal(shoreSampleCount(), 0, 'the airplane never pays for the shoreline');

  let s = SHIP.spawn(HARBOR_SPAWN);
  assert.equal(shoreSampleCount(), 1, 'spawn (ship selection) sampled it, outside the frame loop');

  // The frame loop: fixed steps, and the first distanceToShore call inside it.
  /** @type {number[]} */
  const ms = [];
  for (let i = 0; i < 120; i++) {
    s = SHIP.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: WORLD, dt: DT }).state;
    if (i === 60) {
      const t0 = performance.now();
      const d = WORLD.distanceToShore(s.pos.x, s.pos.z);
      ms.push(performance.now() - t0);
      assert.ok(Number.isFinite(d) && d > 0, `a real distance (${d})`);
      assert.equal(shoreSampleCount(), 1, 'the first in-loop call did not sample');
    }
  }
  assert.equal(shoreSampleCount(), 1, 'nothing in the loop sampled');
  assert.ok((ms[0] ?? Infinity) < 50, `the first in-loop call is fast (${(ms[0] ?? NaN).toFixed(2)} ms; a cold sample is ~300 ms)`);
});

test('warm-up: warmShore is idempotent and a second ship spawn does not sample again', () => {
  warmShore();
  warmShore();
  SHIP.spawn(HARBOR_SPAWN);
  assert.equal(shoreSampleCount(), 1);
});
