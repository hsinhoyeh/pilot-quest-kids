// World model: the home runway (design doc, Test strategy §5). Hills are slice 9.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RUNWAY, heightAt, runwayAt } from '../js/world/terrain.js';

const HALF_L = RUNWAY.length / 2;
const HALF_W = RUNWAY.width / 2;

const RUNWAY_CASES = [
  { name: 'centre', x: 0, z: 0, on: { along: HALF_L, across: 0 } },
  { name: 'start threshold on the centreline', x: 0, z: -HALF_L, on: { along: 0, across: 0 } },
  { name: 'far threshold on the centreline', x: 0, z: HALF_L, on: { along: RUNWAY.length, across: 0 } },
  { name: 'right edge', x: HALF_W, z: 100, on: { along: HALF_L + 100, across: HALF_W } },
  { name: 'left edge', x: -HALF_W, z: -100, on: { along: HALF_L - 100, across: -HALF_W } },
  { name: '1 m right of the edge', x: HALF_W + 1, z: 0, on: null },
  { name: '1 m left of the edge', x: -HALF_W - 1, z: 0, on: null },
  { name: '1 m before the start', x: 0, z: -HALF_L - 1, on: null },
  { name: '1 m past the end', x: 0, z: HALF_L + 1, on: null },
];
for (const c of RUNWAY_CASES) {
  test(`runwayAt: ${c.name} → ${c.on ? 'on' : 'null'}`, () => {
    assert.deepEqual(runwayAt(c.x, c.z), c.on);
  });
}

test('terrain: the runway is flat', () => {
  for (let z = -HALF_L; z <= HALF_L; z += 50) {
    for (const x of [-HALF_W, 0, HALF_W]) assert.ok(Math.abs(heightAt(x, z)) <= 0.1, `(${x}, ${z})`);
  }
});
