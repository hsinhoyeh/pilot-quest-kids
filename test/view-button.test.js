// Camera views slice B (#107): the view button. One labelled button with an icon and the name of
// the view on screen, in English and in zh-TW (with zhuyin); each tap calls back once; show()
// puts the new view's name on it. A tiny fake DOM is enough (as the sun button's test).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createI18n } from '../js/i18n/i18n.js';
import { annotate } from '../js/i18n/zhuyin.js';
import { attachViewButton } from '../js/ui/view-button.js';

function fakeRoot() {
  /** @type {Array<Record<string, any>>} */
  const appended = [];
  const doc = {
    createElement: (/** @type {string} */ tag) => {
      /** @type {Record<string, (() => void)[]>} */
      const listeners = {};
      /** @type {Record<string, string>} */
      const attrs = {};
      /** @type {Array<Record<string, any>>} */
      const children = [];
      return {
        tagName: tag.toUpperCase(), className: '', textContent: '', innerHTML: '', type: '', lang: '',
        attrs, children,
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { attrs[k] = v; },
        append(/** @type {Record<string, any>[]} */ ...els) { children.push(...els); },
        addEventListener(/** @type {string} */ type, /** @type {() => void} */ fn) { (listeners[type] ??= []).push(fn); },
        fire(/** @type {string} */ type) { for (const fn of listeners[type] ?? []) fn(); },
      };
    },
  };
  return { ownerDocument: doc, appended, append(/** @type {Record<string, any>} */ el) { appended.push(el); } };
}

/** @param {Record<string, any>} btn @param {string} cls */
const part = (btn, cls) => btn['children'].find((/** @type {Record<string, any>} */ c) => c['className'] === cls);

test('view button: one labelled button with an icon and the view on screen (English)', () => {
  const root = fakeRoot();
  attachViewButton(/** @type {any} */ (root), 'cockpit', () => {}, createI18n('en'));
  assert.equal(root.appended.length, 1);
  const btn = /** @type {Record<string, any>} */ (root.appended[0]);
  assert.equal(btn['tagName'], 'BUTTON');
  assert.equal(btn['type'], 'button');
  assert.equal(btn['className'], 'view-button');
  assert.equal(btn['attrs']['aria-label'], 'Change the view');
  assert.equal(btn['attrs']['data-view'], 'cockpit');
  assert.match(part(btn, 'view-icon')?.textContent ?? '', /\p{Extended_Pictographic}/u);
  assert.equal(part(btn, 'view-label')?.textContent, 'Inside');
});

test('view button: show() names each view in English', () => {
  const root = fakeRoot();
  const vb = attachViewButton(/** @type {any} */ (root), 'cockpit', () => {}, createI18n('en'));
  const btn = /** @type {Record<string, any>} */ (root.appended[0]);
  const names = /** @type {const} */ ([['chase', 'Behind'], ['side', 'Side'], ['top-down', 'Above'], ['cockpit', 'Inside']]);
  for (const [view, name] of names) {
    vb.show(view);
    assert.equal(btn['attrs']['data-view'], view);
    assert.equal(part(btn, 'view-label')?.textContent, name, view);
  }
});

test('view button: zh-TW names carry zhuyin', () => {
  const root = fakeRoot();
  const vb = attachViewButton(/** @type {any} */ (root), 'chase', () => {}, createI18n('zh-tw'));
  const btn = /** @type {Record<string, any>} */ (root.appended[0]);
  assert.equal(btn['attrs']['aria-label'], '換視角');
  const label = part(btn, 'view-label');
  // The ruby markup with its tags taken out: each character followed by its reading.
  const text = () => String(label?.innerHTML ?? '').replace(/<[^>]+>/g, '');
  assert.equal(text(), '後ㄏㄡˋ面ㄇㄧㄢˋ');
  vb.show('side');
  assert.equal(text(), '旁ㄆㄤˊ邊ㄅㄧㄢ');
  vb.show('cockpit');
  assert.equal(text(), '裡ㄌㄧˇ面ㄇㄧㄢˋ');
  vb.show('top-down');
  assert.equal(text(), '上ㄕㄤˋ面ㄇㄧㄢˋ');
});

test('view button: each tap calls back once', () => {
  const root = fakeRoot();
  let taps = 0;
  attachViewButton(/** @type {any} */ (root), 'cockpit', () => { taps++; }, createI18n('en'));
  root.appended[0]?.['fire']('click');
  root.appended[0]?.['fire']('click');
  assert.equal(taps, 2);
});

test('zhuyin: 視 of the button name (換視角) reads ㄕˋ, as the dictionary gives it', () => {
  // The button's own name is only its aria-label (plain text, read by a screen reader), so no
  // screen shows 視's reading; the reading is pinned here against the annotator instead.
  const text = annotate('換視角').replace(/<[^>]+>/g, '');
  assert.equal(text, '換ㄏㄨㄢˋ視ㄕˋ角ㄐㄧㄠˇ');
});
