// Input adapters (design doc, component 6): the press latch both adapters share, and the
// touch controls (slider, hold buttons, flaps and gear toggles) on a tiny fake DOM. The
// real-browser check (sizes, icons and labels) is e2e/controls.spec.js. i18n is the real
// one, in English (the default).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createLatch } from '../js/input/latch.js';
import { CONTROLS, attachTouch, sliderValue } from '../js/input/touch.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { EN } from '../js/i18n/strings.js';

test('latch: a held press is reported on every read until released', () => {
  const l = createLatch();
  l.press('KeyW', 'w');
  assert.deepEqual(l.read(), ['w']);
  assert.deepEqual(l.read(), ['w']);
  l.release('KeyW');
  assert.deepEqual(l.read(), []);
});

test('latch: a tap that starts and ends between two reads is reported once', () => {
  const l = createLatch();
  l.press(1, 'gear');
  l.release(1);
  assert.deepEqual(l.read(), ['gear']);
  assert.deepEqual(l.read(), []);
});

test('latch: two sources of the same value read once; clear releases everything', () => {
  const l = createLatch();
  l.press(1, 'up');
  l.press(2, 'up');
  l.press(3, 'left');
  assert.deepEqual(l.read().sort(), ['left', 'up']);
  l.release(1);
  assert.deepEqual(l.read().sort(), ['left', 'up'], 'pointer 2 still holds up');
  l.clear();
  assert.deepEqual(l.read(), []);
});

const SLIDER_CASES = [
  { name: 'top is full', y: 100, value: 1 },
  { name: 'bottom is idle', y: 300, value: 0 },
  { name: 'middle is half', y: 200, value: 0.5 },
  { name: 'above the track clamps to full', y: 20, value: 1 },
  { name: 'below the track clamps to idle', y: 900, value: 0 },
];
for (const c of SLIDER_CASES) {
  test(`sliderValue: ${c.name}`, () => {
    assert.equal(sliderValue(c.y, { top: 100, height: 200 }), c.value);
  });
}

test('sliderValue: a zero-height track (not laid out yet) reads idle, not NaN', () => {
  assert.equal(sliderValue(50, { top: 0, height: 0 }), 0);
});

/**
 * A fake element: attributes, children, style, listeners and a fixed bounding box.
 * @param {string} tag
 */
function fakeElement(tag) {
  /** @type {Record<string, ((e: any) => void)[]>} */
  const listeners = {};
  /** @type {Record<string, string>} */
  const attrs = {};
  /** @type {any[]} */
  const children = [];
  const el = {
    tagName: tag.toUpperCase(), className: '', textContent: '', type: '', hidden: false,
    style: /** @type {Record<string, string>} */ ({}),
    attrs, children, listeners,
    captured: /** @type {number[]} */ ([]),
    setAttribute(/** @type {string} */ k, /** @type {string} */ v) { attrs[k] = v; },
    getAttribute(/** @type {string} */ k) { return attrs[k] ?? null; },
    append(/** @type {any[]} */ ...xs) { children.push(...xs); },
    replaceChildren(/** @type {any[]} */ ...xs) { children.splice(0, children.length, ...xs); },
    addEventListener(/** @type {string} */ type, /** @type {(e: any) => void} */ fn) { (listeners[type] ??= []).push(fn); },
    removeEventListener(/** @type {string} */ type, /** @type {(e: any) => void} */ fn) {
      listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
    },
    setPointerCapture(/** @type {number} */ id) { el.captured.push(id); },
    hasPointerCapture(/** @type {number} */ id) { return el.captured.includes(id); },
    releasePointerCapture(/** @type {number} */ id) { el.captured = el.captured.filter((x) => x !== id); },
    getBoundingClientRect() { return { top: 100, height: 200, left: 0, width: 80 }; },
    fire(/** @type {string} */ type, /** @type {Record<string, unknown>} */ props = {}) {
      const e = { type, pointerId: 1, clientY: 0, preventDefault() {}, ...props };
      for (const fn of listeners[type] ?? []) fn(e);
    },
  };
  return el;
}

function fakeRoot() {
  const doc = { createElement: fakeElement };
  const root = fakeElement('div');
  return Object.assign(root, { ownerDocument: doc });
}

/**
 * Every element under `el`, depth first.
 * @param {any} el
 * @returns {any[]}
 */
const all = (el) => [el, ...el.children.flatMap(all)];

/**
 * @param {any} root
 * @param {string} name
 * @returns {any}
 */
function control(root, name) {
  const found = all(root).find((e) => e.attrs['data-control'] === name);
  assert.ok(found, `control ${name} exists`);
  return found;
}

test('touch: draws the throttle slider, four hold buttons and the flaps and gear toggles, each with an icon and a label', () => {
  const root = fakeRoot();
  attachTouch(/** @type {any} */ (root));
  assert.deepEqual(CONTROLS.map((c) => c.id), ['throttle', 'up', 'down', 'left', 'right', 'flaps', 'gear']);
  for (const c of CONTROLS) {
    const el = control(root, c.id);
    const icon = all(el).find((e) => e.className === 'control-icon');
    const label = all(el).find((e) => e.className === 'control-label');
    assert.ok(icon?.textContent, `${c.id} has an icon`);
    assert.equal(icon?.attrs['aria-hidden'], 'true');
    assert.equal(label?.textContent, EN[c.labelKey], `${c.id} label goes through i18n`);
    assert.equal(el.attrs['aria-label'], EN[c.labelKey]);
  }
  assert.equal(control(root, 'throttle').attrs.role, 'slider');
  assert.equal(control(root, 'gear').attrs['aria-pressed'], 'true', 'gear starts down');
  assert.equal(control(root, 'flaps').attrs['aria-pressed'], 'false');
});

test('touch: a held button is reported until released, and a quick tap is reported once', () => {
  const root = fakeRoot();
  const t = attachTouch(/** @type {any} */ (root));
  assert.deepEqual(t.read(), { buttons: [], slider: null });
  control(root, 'up').fire('pointerdown', { pointerId: 7 });
  assert.deepEqual(t.read().buttons, ['up']);
  assert.deepEqual(t.read().buttons, ['up'], 'still held');
  control(root, 'up').fire('pointerup', { pointerId: 7 });
  assert.deepEqual(t.read().buttons, []);
  control(root, 'gear').fire('pointerdown', { pointerId: 8 });
  control(root, 'gear').fire('pointerup', { pointerId: 8 });
  assert.deepEqual(t.read().buttons, ['gear'], 'the tap between reads');
  assert.deepEqual(t.read().buttons, []);
});

test('touch: a cancelled or lost pointer releases its button', () => {
  const root = fakeRoot();
  const t = attachTouch(/** @type {any} */ (root));
  for (const end of ['pointercancel', 'lostpointercapture']) {
    control(root, 'left').fire('pointerdown', { pointerId: 3 });
    t.read();
    control(root, 'left').fire(end, { pointerId: 3 });
    assert.deepEqual(t.read().buttons, [], end);
  }
});

test('touch: the slider reports its position once per change, from the pointer height on the track', () => {
  const root = fakeRoot();
  const t = attachTouch(/** @type {any} */ (root));
  const slider = control(root, 'throttle');
  slider.fire('pointerdown', { pointerId: 4, clientY: 150 });
  assert.deepEqual(t.read(), { buttons: [], slider: 0.75 });
  assert.equal(t.read().slider, null, 'unchanged since the last read');
  slider.fire('pointermove', { pointerId: 4, clientY: 300 });
  assert.equal(t.read().slider, 0);
  slider.fire('pointerup', { pointerId: 4 });
  slider.fire('pointermove', { pointerId: 4, clientY: 100 });
  assert.equal(t.read().slider, null, 'moving after letting go does nothing');
});

test('touch: sync shows the throttle and the toggles, and detach stops listening', () => {
  const root = fakeRoot();
  const t = attachTouch(/** @type {any} */ (root));
  t.sync({ ...NEUTRAL_INPUT, throttle: 0.4, flaps: true, gear: false });
  const slider = control(root, 'throttle');
  assert.equal(slider.attrs['aria-valuenow'], '40');
  const thumb = all(slider).find((e) => e.className === 'throttle-thumb');
  assert.equal(thumb?.style.bottom, '40%');
  assert.equal(control(root, 'flaps').attrs['aria-pressed'], 'true');
  assert.equal(control(root, 'gear').attrs['aria-pressed'], 'false');
  t.detach();
  control(root, 'up').fire('pointerdown', { pointerId: 9 });
  assert.deepEqual(t.read().buttons, []);
});

// ---- only the active vehicle's controls are drawn (#71) -----------------------------------

test('touch: the ship pad shows the throttle and the rudder only, with icon and label', () => {
  const root = fakeRoot();
  attachTouch(/** @type {any} */ (root), undefined, ['throttle', 'rudder']);
  const ids = all(root).map((e) => e.attrs['data-control']).filter(Boolean);
  assert.deepEqual(ids, ['throttle', 'left', 'right']);
  for (const [id, key] of [['left', 'ctl_rudder_left'], ['right', 'ctl_rudder_right']]) {
    const el = control(root, String(id));
    const label = all(el).find((e) => e.className === 'control-label');
    assert.equal(label?.textContent, EN[/** @type {'ctl_rudder_left'} */ (key)]);
    assert.ok(all(el).find((e) => e.className === 'control-icon')?.textContent);
  }
});

test('touch: a ship rudder button is held like a bank button', () => {
  const root = fakeRoot();
  const t = attachTouch(/** @type {any} */ (root), undefined, ['throttle', 'rudder']);
  control(root, 'right').fire('pointerdown', { pointerId: 4 });
  assert.deepEqual(t.read().buttons, ['right']);
  control(root, 'right').fire('pointerup', { pointerId: 4 });
  assert.deepEqual(t.read().buttons, []);
});

test('touch: the default is the airplane pad, unchanged', () => {
  const root = fakeRoot();
  attachTouch(/** @type {any} */ (root));
  const ids = all(root).map((e) => e.attrs['data-control']).filter(Boolean);
  assert.deepEqual(ids.sort(), ['down', 'flaps', 'gear', 'left', 'right', 'throttle', 'up']);
});
