// The start screen's ground prewarm wiring (#268; map look design, decision 1), through the real
// composition root: js/app/main.js runs on a fake page with no ?mode= flag, and its window's
// setTimeout is a fake scheduler. The e2e 'prewarm path' cannot pin this, as the map is painted
// at flight start anyway. Its own file: the ground cache keeps one painted map per process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/stub-scene-hook.js', import.meta.url);

const { FakeElement, FakePage } = await import('./support/fake-page.js');
const { main } = await import('../js/app/main.js');
const { warmGround } = await import('../js/view/ground-cache.js');

test('main: the start screen warms the ground map in scheduled tasks, all the way to the painted map', () => {
  const page = new FakePage('');
  for (const id of ['start', 'passport']) page.byId.set(id, new FakeElement('div', page));
  /** @type {(() => void)[]} */
  const queue = [];
  Object.assign(page.win, { setTimeout: (/** @type {() => void} */ fn) => { queue.push(fn); } });

  main(/** @type {any} */ (page.doc));
  assert.equal(queue.length, 1, 'the start screen scheduled the first warm task');

  let tasks = 0;
  for (let task = queue.shift(); task; task = queue.shift()) { task(); tasks++; }
  assert.ok(tasks > 2048 / 64, `the paint is spread over tasks (${tasks} ran)`);

  // Those tasks painted the app's own world: warming it again has nothing left to do.
  warmGround((fn) => { queue.push(fn); });
  assert.equal(queue.length, 0, 'the map of WORLD is painted');
});
