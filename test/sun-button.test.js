// Sun icon (PRD S4): a tap jumps the day clock to the next preset. A tiny fake DOM is
// enough: the button is one element with a label and a click listener. i18n is the
// real English one.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN } from '../js/i18n/strings.js';
import { attachSunButton } from '../js/ui/sun-button.js';

function fakeRoot() {
  /** @type {Array<Record<string, any>>} */
  const appended = [];
  const doc = {
    createElement: (/** @type {string} */ tag) => {
      /** @type {Record<string, (() => void)[]>} */
      const listeners = {};
      /** @type {Record<string, string>} */
      const attrs = {};
      return {
        tagName: tag.toUpperCase(), className: '', textContent: '', type: '',
        attrs,
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { attrs[k] = v; },
        addEventListener(/** @type {string} */ type, /** @type {() => void} */ fn) { (listeners[type] ??= []).push(fn); },
        fire(/** @type {string} */ type) { for (const fn of listeners[type] ?? []) fn(); },
      };
    },
  };
  return { ownerDocument: doc, appended, append(/** @type {Record<string, any>} */ el) { appended.push(el); } };
}

test('sun button: one labelled button with a sun icon', () => {
  const root = fakeRoot();
  attachSunButton(/** @type {any} */ (root), () => {});
  assert.equal(root.appended.length, 1);
  const btn = root.appended[0];
  assert.equal(btn?.tagName, 'BUTTON');
  assert.equal(btn?.type, 'button');
  assert.equal(btn?.className, 'sun-button');
  assert.equal(btn?.attrs['aria-label'], EN.sun_button);
  assert.equal(btn?.textContent, '☀️');
});

test('sun button: each tap calls back once', () => {
  const root = fakeRoot();
  let taps = 0;
  attachSunButton(/** @type {any} */ (root), () => { taps++; });
  root.appended[0]?.fire('click');
  root.appended[0]?.fire('click');
  assert.equal(taps, 2);
});
