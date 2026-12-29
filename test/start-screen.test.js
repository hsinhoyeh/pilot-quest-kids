// Start screen (PRD S1): vehicle cards (the rocket "coming soon", disabled), Mission and
// Free fly buttons, a language toggle, a way to the passport. A tiny fake DOM, as for the
// other screens; i18n and the registry are the real ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { createI18n } from '../js/i18n/i18n.js';
import { REGISTRY } from '../js/vehicles/registry.js';
import { renderStart, showScreen } from '../js/ui/screens.js';

/** @typedef {{ tag: string; type: string; className: string; textContent: string; innerHTML: string; lang: string; hidden: boolean; disabled: boolean; attrs: Record<string, string>; children: Fake[]; listeners: Record<string, Array<() => void>>; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null; replaceChildren(...c: Fake[]): void; append(...c: Fake[]): void; addEventListener(t: string, f: () => void): void; click(): void }} Fake */

/** @returns {Fake} */
function el(tag = 'x') {
  /** @type {Fake} */
  const e = {
    tag, type: '', className: '', textContent: '', innerHTML: '', lang: '', hidden: false, disabled: false, attrs: {}, children: [], listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] ?? null; },
    replaceChildren(...c) { this.children = c; },
    append(...c) { this.children.push(...c); },
    addEventListener(t, f) { (this.listeners[t] ??= []).push(f); },
    click() { if (!this.disabled) for (const f of this.listeners['click'] ?? []) f(); },
  };
  return e;
}
const makeRoot = () => Object.assign(el('root'), { ownerDocument: { createElement: (/** @type {string} */ t) => el(t) } });

/** @param {Fake} node @param {string} cls @returns {Fake[]} */
function byClass(node, cls) {
  return [...(node.className.split(' ').includes(cls) ? [node] : []), ...node.children.flatMap((c) => byClass(c, cls))];
}

function setup(lang = /** @type {'en' | 'zh-tw'} */ ('en')) {
  const root = makeRoot();
  /** @type {string[]} */
  const log = [];
  renderStart(/** @type {any} */ (root), {
    registry: REGISTRY, i18n: createI18n(lang),
    onStart: (mode, vehicle) => log.push(`start:${mode}:${vehicle}`),
    onLang: () => log.push('lang'),
    onPassport: () => log.push('passport'),
  });
  return { root, log };
}

test('start: one card per registry vehicle; an unavailable one (the rocket) is disabled and says coming soon', () => {
  const { root } = setup();
  const cards = byClass(root, 'vehicle-card');
  assert.deepEqual(cards.map((c) => c.attrs['data-vehicle']), REGISTRY.map((r) => r.id));
  for (const card of cards) {
    const entry = REGISTRY.find((r) => r.id === card.attrs['data-vehicle']);
    assert.equal(card.disabled, !entry?.available, `${entry?.id} disabled iff unavailable`);
    const soon = byClass(card, 'coming-soon');
    assert.equal(soon.length, entry?.available ? 0 : 1);
    if (!entry?.available) assert.equal(soon[0]?.textContent, EN.comingSoon);
  }
  const plane = cards.find((c) => c.attrs['data-vehicle'] === 'airplane');
  assert.equal(plane?.attrs['aria-pressed'], 'true', 'the airplane is the selected vehicle');
  const enabled = cards.filter((c) => !c.disabled).map((c) => c.attrs['data-vehicle']);
  assert.deepEqual(enabled, ['airplane', 'ship'], 'airplane and ship selectable (#72), the rocket not');
});

test('start: one tap on Mission or Free fly starts that mode with the airplane', () => {
  const { root, log } = setup();
  const [mission] = byClass(root, 'mode-mission');
  const [free] = byClass(root, 'mode-free');
  assert.equal(mission?.textContent, EN.mode_mission);
  assert.equal(free?.textContent, EN.mode_free);
  free?.click();
  assert.deepEqual(log, ['start:free:airplane']);
  mission?.click();
  assert.deepEqual(log, ['start:free:airplane', 'start:mission:airplane']);
});

test('start: a disabled vehicle card never starts anything', () => {
  const { root, log } = setup();
  for (const card of byClass(root, 'vehicle-card')) card.click();
  assert.deepEqual(log, []);
});

test('start: the language toggle names the other language; the passport button opens the passport', () => {
  const en = setup('en');
  assert.equal(byClass(en.root, 'lang-toggle')[0]?.textContent, EN.lang_toggle);
  byClass(en.root, 'lang-toggle')[0]?.click();
  byClass(en.root, 'passport-button')[0]?.click();
  assert.deepEqual(en.log, ['lang', 'passport']);
  assert.equal(byClass(en.root, 'passport-button')[0]?.textContent, EN.nav_passport);
  const zh = setup('zh-tw');
  assert.match(byClass(zh.root, 'mode-free')[0]?.innerHTML ?? '', /zy-b/, 'zh-TW carries zhuyin');
  assert.equal(ZH_TW.lang_toggle.includes('English'), true);
});

test('start: every button is a real button with a label (touch size comes from the css)', () => {
  const { root } = setup();
  const buttons = ['vehicle-card', 'mode-mission', 'mode-free', 'lang-toggle', 'passport-button'].flatMap((c) => byClass(root, c));
  assert.ok(buttons.length >= 7);
  for (const b of buttons) {
    assert.equal(b.tag, 'button');
    assert.equal(b.type, 'button');
  }
});

test('showScreen: shows exactly the named screen', () => {
  const screens = ['start', 'flight', 'passport'].map((name) => Object.assign(el('div'), { attrs: { 'data-screen': name } }));
  const root = Object.assign(el('body'), { querySelectorAll: () => screens });
  showScreen(/** @type {any} */ (root), 'flight');
  assert.deepEqual(screens.map((s) => s.hidden), [true, false, true]);
  showScreen(/** @type {any} */ (root), 'start');
  assert.deepEqual(screens.map((s) => s.hidden), [false, true, true]);
});

// ---- the ship card (#71): selectable only when the registry says available ----------------

/** The registry with the ship switched on: the real one since #72. */
const SHIP_ON = REGISTRY;
/** A registry with the ship switched off, to keep proving the card follows `available`. */
const SHIP_OFF = REGISTRY.map((r) => (r.id === 'ship' ? { ...r, available: false } : r));

/** @param {typeof REGISTRY} registry */
function setupWith(registry) {
  const root = makeRoot();
  /** @type {string[]} */
  const log = [];
  renderStart(/** @type {any} */ (root), {
    registry, i18n: createI18n('en'),
    onStart: (mode, vehicle) => log.push(`start:${mode}:${vehicle}`),
    onLang: () => {}, onPassport: () => {},
  });
  return { root, log };
}

test('start: the real registry offers the ship (#72) and still not the rocket', () => {
  assert.equal(REGISTRY.find((r) => r.id === 'ship')?.available, true);
  assert.equal(REGISTRY.find((r) => r.id === 'rocket')?.available, false);
});

test('start: with the real registry the ship card is enabled, has no coming-soon, and selects on tap', () => {
  const { root, log } = setupWith(SHIP_ON);
  const cards = byClass(root, 'vehicle-card');
  const ship = cards.find((c) => c.attrs['data-vehicle'] === 'ship');
  const plane = cards.find((c) => c.attrs['data-vehicle'] === 'airplane');
  const rocket = cards.find((c) => c.attrs['data-vehicle'] === 'rocket');
  assert.equal(ship?.disabled, false);
  assert.equal(byClass(/** @type {Fake} */ (ship), 'coming-soon').length, 0);
  assert.equal(plane?.attrs['aria-pressed'], 'true');
  ship?.click();
  assert.equal(ship?.attrs['aria-pressed'], 'true');
  assert.equal(plane?.attrs['aria-pressed'], 'false');
  byClass(root, 'mode-free')[0]?.click();
  byClass(root, 'mode-mission')[0]?.click();
  assert.deepEqual(log, ['start:free:ship', 'start:mission:ship']);
  assert.equal(rocket?.disabled, true, 'the rocket stays disabled');
  rocket?.click();
  assert.deepEqual(log, ['start:free:ship', 'start:mission:ship']);
});

test('start: with the ship unavailable (a registry fixture) its card is disabled and coming soon', () => {
  const { root } = setupWith(SHIP_OFF);
  const ship = byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship');
  assert.equal(ship?.disabled, true);
  assert.equal(byClass(/** @type {Fake} */ (ship), 'coming-soon')[0]?.textContent, EN.comingSoon);
});

test('start: an initially selected vehicle passed in is the pressed card on first draw', () => {
  const root = makeRoot();
  renderStart(/** @type {any} */ (root), {
    registry: SHIP_ON, selected: 'ship', onStart: () => {}, onLang: () => {}, onPassport: () => {},
  });
  const ship = byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship');
  assert.equal(ship?.attrs['aria-pressed'], 'true');
});

test('start: a card tap reports the vehicle through onSelect, so the caller can keep it across a redraw', () => {
  const root = makeRoot();
  /** @type {string[]} */
  const picked = [];
  renderStart(/** @type {any} */ (root), {
    registry: SHIP_ON, onSelect: (v) => picked.push(v), onStart: () => {}, onLang: () => {}, onPassport: () => {},
  });
  const cards = byClass(root, 'vehicle-card');
  cards.find((c) => c.attrs['data-vehicle'] === 'ship')?.click();
  cards.find((c) => c.attrs['data-vehicle'] === 'rocket')?.click(); // disabled: not reported
  assert.deepEqual(picked, ['ship']);
});

test('start: the foot of the screen shows the not-affiliated note, in English and in zh-TW with zhuyin ruby', () => {
  const en = setup('en').root;
  const about = byClass(en, 'start-about');
  assert.equal(about.length, 1);
  assert.equal(about[0]?.tag, 'p', 'a paragraph, not a button');
  assert.equal(about[0]?.textContent, EN.about_notAffiliated);
  assert.equal(en.children[en.children.length - 1], about[0], 'the last thing on the screen');

  const zh = byClass(setup('zh-tw').root, 'start-about');
  assert.equal(zh.length, 1);
  const html = zh[0]?.innerHTML ?? '';
  const han = [...ZH_TW.about_notAffiliated].filter((ch) => /\p{Script=Han}/u.test(ch)).length;
  assert.ok(han > 20);
  assert.equal((html.match(/class="zy-c"/g) ?? []).length, han, 'zhuyin over every Chinese character');
});
