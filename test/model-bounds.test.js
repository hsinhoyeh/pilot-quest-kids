// The shared bounds fixture (test/support/model-bounds.js, written as literals) agrees with the
// mesh bounds each model declares for its camera, and covers every model the registry offers.
// The in-frame e2e takes its sizes from the fixture, so this is what ties them to the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_BOUNDS } from './support/model-bounds.js';
import { REGISTRY } from '../js/vehicles/registry.js';

/** Every available model with its declared camera offsets. */
const declared = REGISTRY.flatMap((v) => (v.available ? (v.models ?? []).filter((m) => m.spec.available).map((m) => ({ vehicle: v.id, spec: m.spec })) : []));

test('the fixture lists exactly the available models', () => {
  assert.deepEqual(declared.map((d) => d.spec.id).sort(), Object.keys(MODEL_BOUNDS).sort());
  assert.deepEqual(declared.map((d) => d.spec.id).sort(), ['a350-1000', 'a380', 'airplane', 'b747', 'container', 'ferry', 'prop', 'ship', 'tallship', 'tug']);
});

for (const { vehicle, spec } of declared) {
  test(`${spec.id}: the declared camera bounds are the fixture's box`, () => {
    const f = MODEL_BOUNDS[spec.id];
    assert.ok(f, 'in the fixture');
    assert.equal(f.vehicle, vehicle);
    const { min, max } = spec.camera.bounds;
    assert.deepEqual([min.x, max.x], [...f.right], 'right');
    assert.deepEqual([min.y, max.y], [...f.up], 'up');
    // Every model's nose or bow points along local -z, so ahead is the negated z range.
    const ahead = [-max.z, -min.z];
    assert.deepEqual(ahead, [...f.ahead], 'ahead');
  });
}
