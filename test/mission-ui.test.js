// Target card and fly-by celebration: a tiny fake DOM is enough, as for the co-pilot bubble.
// i18n is the real English one.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN, ZH_TW } from '../js/i18n/strings.js';

import { clearFlyby, showFlyby } from '../js/ui/flyby.js';
import { renderTargetCard } from '../js/ui/target-card.js';
import { LANDMARKS } from '../js/world/landmarks.js';

const LM = LANDMARKS[0];
assert.ok(LM);

function el() {
  const e = {
    className: '', textContent: '', src: '', alt: '', hidden: false,
    style: { transform: '' },
    attrs: /** @type {Record<string, string>} */ ({}),
    setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
    addEventListener(/** @type {string} */ _t, /** @type {() => void} */ fn) { this.onerror = fn; },
    onerror: /** @type {(() => void) | null} */ (null),
  };
  return e;
}
function fakeRoot() {
  let replaced = 0;
  const root = {
    hidden: false,
    ownerDocument: { createElement: () => el() },
    children: /** @type {ReturnType<typeof el>[]} */ ([]),
    replaceChildren(/** @type {ReturnType<typeof el>[]} */ ...rows) { replaced++; this.children = rows; },
    get replaced() { return replaced; },
  };
  return root;
}
const asRoot = (/** @type {unknown} */ r) => /** @type {any} */ (r);

test('target card: picture, name and arrow for a mission', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), LM, 30, false);
  assert.equal(root.hidden, false);
  const byClass = Object.fromEntries(root.children.map((c) => [c.className, c]));
  assert.equal(byClass['target-picture']?.src, LM.icon);
  assert.equal(byClass['target-name']?.textContent, EN[LM.nameKey]);
  assert.equal(byClass['target-label']?.textContent, EN.mission_flyTo);
  assert.equal(byClass['target-arrow']?.style.transform, 'rotate(30deg)');
});

test('target card: the arrow turns without redrawing, and home swaps the label', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), LM, 30, false);
  renderTargetCard(asRoot(root), LM, -90, false);
  assert.equal(root.replaced, 1, 'same target: only the arrow moves');
  assert.equal(root.children.find((c) => c.className === 'target-arrow')?.style.transform, 'rotate(-90deg)');
  renderTargetCard(asRoot(root), LM, 0, true);
  assert.equal(root.replaced, 2);
  assert.equal(root.children.find((c) => c.className === 'target-label')?.textContent, EN.mission_flyHome);
});

test('target card: a ship mission says Sail to, in English and zh-TW, never Fly to', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), LM, 30, false, undefined, 'ship');
  const label = root.children.find((c) => c.className === 'target-label');
  assert.equal(label?.textContent, '🎯 Sail to');
  assert.equal(ZH_TW.mission_sailTo, '🎯 開船去');
  assert.doesNotMatch(String(label?.textContent), /fly/i);
  assert.doesNotMatch(ZH_TW.mission_sailTo ?? '', /飛/);
  // the airplane's card still says Fly to
  const plane = fakeRoot();
  renderTargetCard(asRoot(plane), LM, 30, false, undefined, 'airplane');
  assert.equal(plane.children.find((c) => c.className === 'target-label')?.textContent, '🎯 Fly to');
});

test('target card: switching vehicle on the same root redraws the label', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), LM, 30, false, undefined, 'airplane');
  renderTargetCard(asRoot(root), LM, 30, false, undefined, 'ship');
  assert.equal(root.children.find((c) => c.className === 'target-label')?.textContent, '🎯 Sail to');
});

test('target card: a missing picture hides itself and leaves the rest', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), LM, 0, false);
  const pic = root.children.find((c) => c.className === 'target-picture');
  pic?.onerror?.();
  assert.equal(pic?.hidden, true);
});

test('target card: free fly shows nothing', () => {
  const root = fakeRoot();
  renderTargetCard(asRoot(root), null, null, false);
  assert.equal(root.hidden, true);
  assert.equal(root.children.length, 0);
});

test('fly-by celebration: name and fact, then clears', () => {
  const root = fakeRoot();
  showFlyby(asRoot(root), LM);
  assert.equal(root.hidden, false);
  assert.deepEqual(root.children.map((c) => c.textContent), [EN.flyby_title, EN[LM.nameKey], EN[LM.factKey]]);
  clearFlyby(asRoot(root));
  assert.equal(root.hidden, true);
  assert.equal(root.children.length, 0);
});
