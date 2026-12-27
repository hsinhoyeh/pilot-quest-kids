// Co-pilot bubble: a tiny fake DOM is enough, because the bubble only creates paragraphs
// and replaces its root's children. i18n is the real stub (text = key).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderCopilot } from '../js/ui/copilot-bubble.js';

function fakeRoot() {
  let replaced = 0;
  const doc = { createElement: () => ({ className: '', textContent: '' }) };
  const root = {
    ownerDocument: doc,
    children: /** @type {Array<{ className: string; textContent: string }>} */ ([]),
    replaceChildren(/** @type {Array<{ className: string; textContent: string }>} */ ...rows) {
      replaced++;
      this.children = rows;
    },
    get replaced() { return replaced; },
  };
  return root;
}

test('bubble: draws each line with its kind as a class', () => {
  const root = fakeRoot();
  renderCopilot(/** @type {any} */ (root), [
    { key: 'cp_praise', kind: 'praise' }, { key: 'cp_pullUp', kind: 'prompt' },
  ]);
  assert.deepEqual(root.children.map((c) => [c.className, c.textContent]), [
    ['copilot-line copilot-praise', 'cp_praise'],
    ['copilot-line copilot-prompt', 'cp_pullUp'],
  ]);
});

test('bubble: an empty batch keeps the last lines, an identical batch does no DOM work', () => {
  const root = fakeRoot();
  const lines = /** @type {const} */ ([{ key: 'cp_gearUp', kind: 'prompt' }]);
  renderCopilot(/** @type {any} */ (root), lines);
  renderCopilot(/** @type {any} */ (root), []);
  renderCopilot(/** @type {any} */ (root), lines);
  assert.equal(root.replaced, 1);
  assert.equal(root.children.length, 1);
  renderCopilot(/** @type {any} */ (root), [{ key: 'cp_gearUp', kind: 'hint' }]);
  assert.equal(root.replaced, 2);
});
