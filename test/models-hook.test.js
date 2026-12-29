// Vehicle models, the test hook (docs/architecture/vehicle-models.md, component 4, M0): through
// the real composition root (js/app/main.js on test/support/fake-page.js, WebGL stubbed), the
// flying model is visible to an e2e both in the sim (`snapshot().modelId`) and on the page
// (`#flight[data-model]`). Today `?mode=` always starts the default airplane.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/stub-scene-hook.js', import.meta.url);

const { runMain } = await import('./support/fake-page.js');

for (const mode of ['mission', 'free']) {
  test(`?mode=${mode}: the default airplane flies, and the snapshot and #flight[data-model] both say "airplane"`, async () => {
    const { page, hook } = await runMain(`?mode=${mode}&test=1`);
    assert.equal(hook.snapshot().modelId, 'airplane');
    assert.equal(page.el('flight').getAttribute('data-model'), 'airplane');
    assert.equal(page.el('flight').getAttribute('data-vehicle'), 'airplane', 'the vehicle attribute is unchanged');
    hook.advance(1);
    assert.equal(hook.snapshot().modelId, 'airplane', 'still the same model after flying');
  });
}
