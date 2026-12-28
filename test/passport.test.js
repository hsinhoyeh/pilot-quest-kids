// Passport screen (PRD S7): one slot per landmark, stamped for every id in the save. A tiny
// fake DOM is enough, as for the other screens; i18n is the real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { createI18n } from '../js/i18n/i18n.js';
import { renderPassport } from '../js/ui/passport.js';
import { LANDMARKS } from '../js/world/landmarks.js';

/** @typedef {{ tag: string; className: string; textContent: string; innerHTML: string; lang: string; src: string; alt: string; hidden: boolean; attrs: Record<string, string>; children: Fake[]; setAttribute(k: string, v: string): void; replaceChildren(...c: Fake[]): void; addEventListener(): void }} Fake */

/** @returns {Fake} */
function el(tag = 'x') {
  /** @type {Fake} */
  const e = {
    tag, className: '', textContent: '', innerHTML: '', lang: '', src: '', alt: '', hidden: false, attrs: {}, children: [],
    setAttribute(k, v) { this.attrs[k] = v; },
    replaceChildren(...c) { this.children = c; },
    addEventListener() {},
  };
  return e;
}
const makeRoot = () => Object.assign(el('root'), { ownerDocument: { createElement: (/** @type {string} */ t) => el(t) } });

/** @param {Fake} node @param {string} cls @returns {Fake[]} */
function byClass(node, cls) {
  return [...(node.className.split(' ').includes(cls) ? [node] : []), ...node.children.flatMap((c) => byClass(c, cls))];
}

const SEEDED = { v: /** @type {const} */ (1), lang: null, stamps: ['eiffel', 'fuji', 'renamed-place'] };

test('passport: a seeded save shows one stamped slot per known stamp and an empty slot for the rest', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), SEEDED);
  const slots = byClass(root, 'stamp');
  assert.equal(slots.length, LANDMARKS.length, 'one slot per landmark');
  const got = slots.filter((s) => s.className.includes('stamp-got')).map((s) => s.attrs['data-landmark']).sort();
  assert.deepEqual(got, ['eiffel', 'fuji']);
  assert.equal(slots.filter((s) => s.className.includes('stamp-empty')).length, LANDMARKS.length - 2);
  assert.deepEqual(byClass(root, 'passport-title').map((t) => t.textContent), [EN.passport_title]);
  assert.equal(byClass(root, 'passport-empty').length, 0, 'no "get a stamp" nudge once there is one');
});

test('passport: stamped slots name the place, empty ones say not visited, every slot has its picture', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), SEEDED);
  for (const slot of byClass(root, 'stamp')) {
    const id = slot.attrs['data-landmark'];
    const lm = LANDMARKS.find((l) => l.id === id);
    assert.ok(lm, `slot for ${id}`);
    const pic = slot.children.find((c) => c.className === 'stamp-picture');
    assert.equal(pic?.src, lm.icon);
    const name = slot.children.find((c) => c.className === 'stamp-name');
    if (slot.className.includes('stamp-got')) assert.equal(name?.textContent, EN[lm.nameKey]);
    else {
      assert.equal(name, undefined, 'an unvisited place is not named');
      assert.equal(slot.children.find((c) => c.className === 'stamp-hint')?.textContent, EN.passport_slot_empty);
    }
  }
});

test('passport: an empty save shows every slot empty and a nudge to go and fly', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), { v: 1, lang: null, stamps: [] });
  assert.equal(byClass(root, 'stamp-got').length, 0);
  assert.equal(byClass(root, 'stamp-empty').length, LANDMARKS.length);
  assert.deepEqual(byClass(root, 'passport-empty').map((t) => t.textContent), [EN.passport_empty]);
  assert.equal(EN.passport_empty, '🗺️ Visit a landmark to get a stamp!');
  assert.doesNotMatch(EN.passport_empty, /fly|sail|plane|ship/i, 'vehicle-neutral');
});

test('passport: only unknown ids still draws the empty passport; nothing is dropped from the save', () => {
  const save = { v: /** @type {const} */ (1), lang: null, stamps: ['gone'] };
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), save);
  assert.equal(byClass(root, 'stamp-got').length, 0);
  assert.deepEqual(save.stamps, ['gone']);
});

test('passport: zh-TW draws names with zhuyin ruby', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), SEEDED, createI18n('zh-tw'));
  const names = byClass(root, 'stamp-name').map((n) => n.innerHTML);
  assert.equal(names.length, 2);
  for (const html of names) assert.match(html, /class="zy-b"/);
  assert.match(byClass(root, 'passport-title')[0]?.innerHTML ?? '', /zy-c/);
  assert.ok(ZH_TW.passport_title.length > 0);
});

test('passport: drawing twice replaces the screen, it does not pile up', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), SEEDED);
  renderPassport(/** @type {any} */ (root), SEEDED);
  assert.equal(byClass(root, 'stamp').length, LANDMARKS.length);
});

test('passport: the stamp just won (slice 12) is marked new; no mark without one', () => {
  const root = makeRoot();
  renderPassport(/** @type {any} */ (root), SEEDED, createI18n('en'), 'fuji');
  const fresh = byClass(root, 'stamp-new');
  assert.deepEqual(fresh.map((s) => s.attrs['data-landmark']), ['fuji']);
  assert.ok(fresh[0]?.className.includes('stamp-got'), 'the new stamp is also a stamped slot');
  const plain = makeRoot();
  renderPassport(/** @type {any} */ (plain), SEEDED, createI18n('en'));
  assert.equal(byClass(plain, 'stamp-new').length, 0);
});
