// touch.js — the cockpit touch controls: a vertical throttle slider (absolute), four hold
// buttons (up, down, left, right) and the flaps and gear toggles (design doc, component 6).
// DOM adapter: it draws the controls and records raw pressed state; input-map.js maps it.
// Pointer events cover touch, pen and mouse alike. Every target is at least 64 px (CSS in
// index.html), above the 48 px minimum; each shows an icon and a label in the language.

import { createI18n } from '../i18n/i18n.js';
import { createLatch } from './latch.js';

/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').ControlKind} ControlKind */
/** @typedef {import('../../types/contracts.js').StringKey} StringKey */
/** @typedef {import('../core/input-map.js').TouchButton} TouchButton */

/**
 * Every control, in drawing order. "Up" means nose up; nothing is inverted for kids.
 * @type {readonly { readonly id: 'throttle' | TouchButton; readonly icon: string; readonly labelKey: StringKey }[]}
 */
export const CONTROLS = [
  { id: 'throttle', icon: '⛽', labelKey: 'ctl_throttle' },
  { id: 'up', icon: '▲', labelKey: 'ctl_up' },
  { id: 'down', icon: '▼', labelKey: 'ctl_down' },
  { id: 'left', icon: '◀', labelKey: 'ctl_left' },
  { id: 'right', icon: '▶', labelKey: 'ctl_right' },
  { id: 'flaps', icon: '🛬', labelKey: 'ctl_flaps' },
  { id: 'gear', icon: '🛞', labelKey: 'ctl_gear' },
];

/**
 * The ship's rudder buttons: the same left and right hold buttons, labelled as a rudder.
 * @type {readonly { readonly id: TouchButton; readonly icon: string; readonly labelKey: StringKey }[]}
 */
const RUDDER = [
  { id: 'left', icon: '◀', labelKey: 'ctl_rudder_left' },
  { id: 'right', icon: '▶', labelKey: 'ctl_rudder_right' },
];

/**
 * The controls a vehicle offers, in drawing order; nothing it does not offer is drawn.
 * @param {readonly ControlKind[]} kinds the vehicle module's `controls`
 * @returns {typeof CONTROLS}
 */
export function controlsFor(kinds) {
  const steer = kinds.includes('rudder') && !kinds.includes('bank') ? RUDDER : null;
  return CONTROLS.filter((c) => {
    if (c.id === 'throttle') return kinds.includes('throttle');
    if (c.id === 'up' || c.id === 'down') return kinds.includes('pitch');
    if (c.id === 'left' || c.id === 'right') return kinds.includes('bank') || steer !== null;
    return kinds.includes(c.id);
  }).map((c) => steer?.find((r) => r.id === c.id) ?? c);
}

/**
 * Throttle for a pointer at `clientY` on a vertical track: full at the top, idle at the bottom.
 * @param {number} clientY
 * @param {{ readonly top: number; readonly height: number }} track
 * @returns {number} 0..1
 */
export function sliderValue(clientY, track) {
  if (!(track.height > 0)) return 0;
  return Math.min(Math.max(1 - (clientY - track.top) / track.height, 0), 1);
}

/**
 * Draws the controls into `root` and records what is held.
 * @param {HTMLElement} root the cockpit controls container
 * @param {Pick<ReturnType<typeof createI18n>, 't' | 'set'>} [i18n] defaults to English
 * @param {readonly ControlKind[]} [kinds] the active vehicle's controls; defaults to the airplane's
 * @returns {{
 *   read(): { readonly buttons: readonly TouchButton[]; readonly slider: number | null };
 *   sync(input: ControlInput): void;
 *   detach(): void;
 * }} `read` reports buttons held (or tapped) and a slider position set since the last read;
 *   `sync` shows the current throttle and toggles, so a bump reset moves the slider back too
 */
export function attachTouch(root, i18n = createI18n('en'), kinds = ['throttle', 'pitch', 'bank', 'flaps', 'gear']) {
  const shown = controlsFor(kinds);
  const doc = root.ownerDocument;
  /** @type {ReturnType<typeof createLatch<number, TouchButton>>} pointer id → button */
  const held = createLatch();
  /** @type {number | null} */
  let slider = null;
  /** @type {number | null} the pointer dragging the slider */
  let dragging = null;
  /** @type {Array<() => void>} */
  const undo = [];

  /**
   * @param {HTMLElement} el
   * @param {string} type
   * @param {(e: PointerEvent) => void} fn
   */
  const on = (el, type, fn) => {
    /** @param {Event} e */
    const listener = (e) => fn(/** @type {PointerEvent} */ (e));
    el.addEventListener(type, listener);
    undo.push(() => el.removeEventListener(type, listener));
  };

  /** @param {(typeof CONTROLS)[number]} c */
  const draw = (c) => {
    const el = doc.createElement(c.id === 'throttle' ? 'div' : 'button');
    el.className = `control control-${c.id}`;
    el.setAttribute('data-control', c.id);
    el.setAttribute('aria-label', i18n.t(c.labelKey));
    const icon = doc.createElement('span');
    icon.className = 'control-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = c.icon;
    const label = doc.createElement('span');
    label.className = 'control-label';
    i18n.set(label, c.labelKey);
    el.append(icon, label);
    return el;
  };

  // Throttle slider: absolute, the thumb follows the finger on the track.
  const throttleSpec = shown.find((c) => c.id === 'throttle');
  const throttle = draw(throttleSpec ?? /** @type {(typeof CONTROLS)[number]} */ (CONTROLS[0]));
  throttle.setAttribute('role', 'slider');
  throttle.setAttribute('aria-orientation', 'vertical');
  throttle.setAttribute('aria-valuemin', '0');
  throttle.setAttribute('aria-valuemax', '100');
  throttle.setAttribute('aria-valuenow', '0');
  const track = doc.createElement('div');
  track.className = 'throttle-track';
  const thumb = doc.createElement('div');
  thumb.className = 'throttle-thumb';
  thumb.style.bottom = '0%';
  track.append(thumb);
  throttle.append(track);
  /** @param {PointerEvent} e */
  const slide = (e) => { slider = sliderValue(e.clientY, track.getBoundingClientRect()); };
  on(throttle, 'pointerdown', (e) => {
    e.preventDefault();
    dragging = e.pointerId;
    throttle.setPointerCapture(e.pointerId);
    slide(e);
  });
  on(throttle, 'pointermove', (e) => { if (e.pointerId === dragging) slide(e); });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    on(throttle, end, (e) => { if (e.pointerId === dragging) dragging = null; });
  }

  // Hold buttons and toggles: held while a pointer is down on them.
  /** @type {Map<TouchButton, HTMLElement>} */
  const buttons = new Map();
  for (const c of shown) {
    if (c.id === 'throttle') continue;
    const id = c.id;
    const el = draw(c);
    el.setAttribute('type', 'button');
    if (id === 'flaps' || id === 'gear') el.setAttribute('aria-pressed', String(id === 'gear'));
    on(el, 'pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      held.press(e.pointerId, id);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) on(el, end, (e) => held.release(e.pointerId));
    buttons.set(id, el);
  }

  const pad = doc.createElement('div');
  pad.className = 'control-pad';
  const toggles = doc.createElement('div');
  toggles.className = 'control-toggles';
  for (const id of /** @type {const} */ (['up', 'left', 'right', 'down'])) {
    const el = buttons.get(id);
    if (el) pad.append(el);
  }
  for (const id of /** @type {const} */ (['flaps', 'gear'])) {
    const el = buttons.get(id);
    if (el) toggles.append(el);
  }
  root.append(...(throttleSpec ? [throttle] : []), pad, toggles);

  /** @type {string} last drawn state, so an unchanged input costs no DOM work */
  let drawn = '';
  return {
    read() {
      const out = { buttons: held.read(), slider };
      slider = null;
      return out;
    },
    sync(input) {
      const pct = Math.round(input.throttle * 100);
      const now = `${pct}|${input.flaps}|${input.gear}`;
      if (now === drawn) return;
      drawn = now;
      throttle.setAttribute('aria-valuenow', String(pct));
      thumb.style.bottom = `${pct}%`;
      buttons.get('flaps')?.setAttribute('aria-pressed', String(input.flaps));
      buttons.get('gear')?.setAttribute('aria-pressed', String(input.gear));
    },
    detach() {
      for (const fn of undo.splice(0)) fn();
      held.clear();
      slider = null;
      dragging = null;
    },
  };
}
