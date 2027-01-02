// Start screen (PRD S1): vehicle cards (the rocket "coming soon", disabled), Mission and
// Free fly buttons, a language toggle, a way to the passport. A tiny fake DOM, as for the
// other screens; i18n and the registry are the real ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { createI18n } from '../js/i18n/i18n.js';
import { REGISTRY } from '../js/vehicles/registry.js';
import { renderStart, showScreen } from '../js/ui/screens.js';

/** @typedef {{ tag: string; type: string; className: string; textContent: string; innerHTML: string; lang: string; hidden: boolean; disabled: boolean; attrs: Record<string, string>; children: Fake[]; listeners: Record<string, Array<() => void>>; parent?: Fake | undefined; after(n: Fake): void; remove(): void; setAttribute(k: string, v: string): void; getAttribute(k: string): string | null; replaceChildren(...c: Fake[]): void; append(...c: Fake[]): void; addEventListener(t: string, f: () => void): void; click(): void }} Fake */

/** @returns {Fake} */
function el(tag = 'x') {
  /** @type {Fake} */
  const e = {
    tag, type: '', className: '', textContent: '', innerHTML: '', lang: '', hidden: false, disabled: false, attrs: {}, children: [], listeners: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k] ?? null; },
    replaceChildren(...c) { this.children = c; for (const k of c) k.parent = this; },
    append(...c) { this.children.push(...c); for (const k of c) k.parent = this; },
    after(n) { const sib = this.parent?.children; if (!sib || !this.parent) return; sib.splice(sib.indexOf(this) + 1, 0, n); n.parent = this.parent; },
    remove() { const sib = this.parent?.children; if (sib) sib.splice(sib.indexOf(this), 1); this.parent = undefined; },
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

// ---- the model cards (vehicle models, M3) --------------------------------------------------
// A registry fixture with a second available model per vehicle, written here so this slice does
// not depend on the real A350-1000 or ferry. The labels reuse existing string keys.

/**
 * @param {string} id @param {'airplane' | 'ship'} vehicle @param {boolean} available
 * @param {import('../types/contracts.js').StringKey} labelKey
 * @param {import('../types/contracts.js').StringKey | null} [operator] the livery's name key, if the model has one
 * @returns {import('../types/contracts.js').ModelEntry}
 */
function fixtureModel(id, vehicle, available, labelKey, operator = null) {
  const real = REGISTRY.find((e) => e.id === vehicle)?.module;
  return /** @type {any} */ ({
    spec: { id, vehicle, available, labelKey, card: `assets/models/${id}.svg`, feel: {}, livery: operator === null ? null : { nameKey: operator, colors: {} } },
    module: real,
  });
}
/** @type {readonly import('../types/contracts.js').RegistryEntry[]} */
const TWO_MODELS = [
  { id: 'airplane', available: true, module: /** @type {any} */ (REGISTRY[0]?.module), models: [fixtureModel('airplane', 'airplane', true, 'model_airplane'), fixtureModel('jet', 'airplane', true, 'vehicle_airplane', 'vehicle_rocket'), fixtureModel('hidden-jet', 'airplane', false, 'vehicle_rocket')] },
  { id: 'ship', available: true, module: /** @type {any} */ (REGISTRY[1]?.module), models: [fixtureModel('ship', 'ship', true, 'model_ship'), fixtureModel('ferry-x', 'ship', true, 'vehicle_ship')] },
  { id: 'rocket', available: false },
];

/**
 * @param {typeof TWO_MODELS} registry
 * @param {'en' | 'zh-tw'} [lang]
 * @param {Partial<import('../js/ui/screens.js').StartOptions>} [extra]
 */
function setupModels(registry, lang = 'en', extra = {}) {
  const root = makeRoot();
  /** @type {string[]} */
  const log = [];
  renderStart(/** @type {any} */ (root), {
    registry, i18n: createI18n(lang),
    onSelectModel: (vehicle, model) => log.push(`model:${vehicle}:${model}`),
    onStart: (mode, vehicle, model) => log.push(`start:${mode}:${vehicle}:${model}`),
    onLang: () => {}, onPassport: () => {},
    ...extra,
  });
  return { root, log };
}
/** @param {Fake} root */
const modelCards = (root) => byClass(root, 'model-card');

/** Every vehicle with only its default model: the screen of a release with no second model. */
const DEFAULT_ONLY = REGISTRY.map((e) => (e.models ? { ...e, models: e.models.slice(0, 1) } : e));

test('model cards: with only the default models the start screen has no row', () => {
  const { root } = setupModels(DEFAULT_ONLY);
  assert.equal(byClass(root, 'model-cards').length, 0);
  assert.equal(modelCards(root).length, 0);
  assert.deepEqual(root.children.map((c) => c.className), ['start-title', 'vehicle-cards', 'mode-buttons', 'start-extras', 'start-about']);
});

test('model cards: the real registry draws a row for each vehicle: the A350-1000, the A380, the propeller plane and the 747 for the airplane, the ferry, the container ship, the tugboat and the tall ship for the ship', () => {
  const { root } = setup();
  const offered = (/** @type {string} */ id) => (REGISTRY.find((e) => e.id === id)?.models ?? []).filter((m) => m.spec.available).map((m) => m.spec.id);
  assert.deepEqual(offered('airplane'), ['airplane', 'a350-1000', 'a380', 'prop', 'b747']);
  assert.deepEqual(modelCards(root).map((c) => c.attrs['data-model']), ['airplane', 'a350-1000', 'a380', 'prop', 'b747']);
  assert.deepEqual(modelCards(root).map((c) => c.attrs['aria-pressed']), ['true', 'false', 'false', 'false', 'false']);
  byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship')?.click();
  assert.deepEqual(offered('ship'), ['ship', 'ferry', 'container', 'tug', 'tallship']);
  assert.deepEqual(modelCards(root).map((c) => c.attrs['data-model']), ['ship', 'ferry', 'container', 'tug', 'tallship']);
  assert.deepEqual(modelCards(root).map((c) => c.attrs['aria-pressed']), ['true', 'false', 'false', 'false', 'false']);
});

test('model cards: the row follows the vehicle cards and shows the selected vehicle\'s available models in order, the default pressed', () => {
  const { root } = setupModels(TWO_MODELS);
  assert.deepEqual(root.children.map((c) => c.className), ['start-title', 'vehicle-cards', 'model-cards', 'mode-buttons', 'start-extras', 'start-about']);
  const [row] = byClass(root, 'model-cards');
  assert.equal(row?.getAttribute('role'), 'group');
  assert.equal(row?.getAttribute('aria-label'), EN.model_choose);
  const cards = modelCards(root);
  assert.deepEqual(cards.map((c) => c.attrs['data-model']), ['airplane', 'jet'], 'registry order; the unavailable one is absent');
  assert.deepEqual(cards.map((c) => c.attrs['aria-pressed']), ['true', 'false']);
});

test('model cards: each card is a button with a picture (alt empty), a label through i18n and the operator line when it has a livery', () => {
  const { root } = setupModels(TWO_MODELS);
  const [plain, jet] = modelCards(root);
  for (const c of [plain, jet]) {
    assert.equal(c?.tag, 'button');
    assert.equal(c?.type, 'button');
    const imgs = (c?.children ?? []).filter((k) => k.tag === 'img');
    assert.equal(imgs.length, 1);
    assert.equal(/** @type {any} */ (imgs[0]).alt, '');
  }
  assert.equal(/** @type {any} */ ((plain?.children ?? []).find((k) => k.tag === 'img')).src, 'assets/models/airplane.svg');
  assert.equal(byClass(/** @type {Fake} */ (plain), 'model-label')[0]?.textContent, EN.model_airplane);
  assert.equal(byClass(/** @type {Fake} */ (jet), 'model-label')[0]?.textContent, EN.vehicle_airplane);
  assert.equal(byClass(/** @type {Fake} */ (plain), 'model-operator').length, 0, 'no livery, no operator line');
  assert.equal(byClass(/** @type {Fake} */ (jet), 'model-operator')[0]?.textContent, EN.vehicle_rocket);
});

test('model cards: in zh-TW the label carries zhuyin ruby and the row is named in Chinese', () => {
  const { root } = setupModels(TWO_MODELS, 'zh-tw');
  const label = byClass(/** @type {Fake} */ (modelCards(root)[0]), 'model-label')[0];
  assert.match(label?.innerHTML ?? '', /zy-b/);
  assert.equal(byClass(root, 'model-cards')[0]?.getAttribute('aria-label'), ZH_TW.model_choose);
});

test('model cards: tapping a card presses it alone, reports it, and Mission starts with that model', () => {
  const { root, log } = setupModels(TWO_MODELS);
  const [plain, jet] = modelCards(root);
  jet?.click();
  assert.deepEqual([plain?.attrs['aria-pressed'], jet?.attrs['aria-pressed']], ['false', 'true']);
  assert.deepEqual(log, ['model:airplane:jet']);
  byClass(root, 'mode-mission')[0]?.click();
  byClass(root, 'mode-free')[0]?.click();
  assert.deepEqual(log, ['model:airplane:jet', 'start:mission:airplane:jet', 'start:free:airplane:jet']);
});

test('model cards: with no tap the default model starts', () => {
  const { root, log } = setupModels(TWO_MODELS);
  byClass(root, 'mode-free')[0]?.click();
  assert.deepEqual(log, ['start:free:airplane:airplane']);
});

test('model cards: tapping the other vehicle redraws the row with that vehicle\'s models and its own choice', () => {
  const { root, log } = setupModels(TWO_MODELS, 'en', { chosenModels: { ship: /** @type {any} */ ('ferry-x') } });
  assert.deepEqual(modelCards(root).map((c) => c.attrs['data-model']), ['airplane', 'jet']);
  byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship')?.click();
  const cards = modelCards(root);
  assert.deepEqual(cards.map((c) => c.attrs['data-model']), ['ship', 'ferry-x']);
  assert.deepEqual(cards.map((c) => c.attrs['aria-pressed']), ['false', 'true'], 'the ship\'s remembered model is pressed');
  byClass(root, 'mode-mission')[0]?.click();
  assert.deepEqual(log, ['start:mission:ship:ferry-x']);
  byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'airplane')?.click();
  assert.deepEqual(modelCards(root).map((c) => c.attrs['data-model']), ['airplane', 'jet'], 'and back again');
});

test('model cards: a model chosen for one vehicle survives switching away and back within the screen', () => {
  const { root } = setupModels(TWO_MODELS);
  modelCards(root)[1]?.click(); // jet
  byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship')?.click();
  byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'airplane')?.click();
  assert.deepEqual(modelCards(root).map((c) => c.attrs['aria-pressed']), ['false', 'true']);
});

test('model cards: a chosen model that is unknown or unavailable falls back to the default pressed', () => {
  for (const bad of ['bogus', 'hidden-jet', 'ferry-x']) {
    const { root } = setupModels(TWO_MODELS, 'en', { chosenModels: { airplane: /** @type {any} */ (bad) } });
    assert.deepEqual(modelCards(root).map((c) => c.attrs['aria-pressed']), ['true', 'false'], bad);
  }
});

test('model cards: a vehicle with only one available model shows no row; unavailable models are never shown', () => {
  const oneShip = TWO_MODELS.map((e) => (e.id === 'ship' ? { ...e, models: [fixtureModel('ship', 'ship', true, 'model_ship'), fixtureModel('ferry-x', 'ship', false, 'vehicle_ship')] } : e));
  const { root, log } = setupModels(oneShip, 'en', { selected: 'ship' });
  assert.equal(byClass(root, 'model-cards').length, 0);
  assert.equal(modelCards(root).length, 0);
  assert.ok(!JSON.stringify(root.children.map((c) => c.className)).includes('model-cards'));
  byClass(root, 'mode-free')[0]?.click();
  assert.deepEqual(log, ['start:free:ship:ship']);
});

test('model cards: every card carries the model-card class hook (the 48 px size is checked in e2e)', () => {
  const { root } = setupModels(TWO_MODELS);
  assert.equal(modelCards(root).length, 2);
  for (const c of modelCards(root)) assert.equal(c.className, 'model-card');
});

test('model cards: a vehicle with a single choice takes the row out and the next one puts it back, without rebuilding the screen', () => {
  const oneShip = TWO_MODELS.map((e) => (e.id === 'ship' ? { ...e, models: (e.models ?? []).slice(0, 1) } : e));
  const { root } = setupModels(oneShip);
  const others = root.children.filter((c) => c.className !== 'model-cards');
  const plane = byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'airplane');
  const ship = byClass(root, 'vehicle-card').find((c) => c.attrs['data-vehicle'] === 'ship');
  ship?.click();
  assert.deepEqual(root.children.map((c) => c.className), ['start-title', 'vehicle-cards', 'mode-buttons', 'start-extras', 'start-about']);
  plane?.click();
  assert.deepEqual(root.children.map((c) => c.className), ['start-title', 'vehicle-cards', 'model-cards', 'mode-buttons', 'start-extras', 'start-about']);
  assert.ok(others.every((c) => root.children.includes(c)), 'the other children are the same elements');
});

// ---- the ground photos' credits line (#55) --------------------------------------------------
// The credits come from the patch sources (creditLine); with only placeholder patches there is
// none, and the screen shows no credits line at all.

/**
 * @param {'en' | 'zh-tw'} lang
 * @param {string} [credits]
 */
function setupCredits(lang, credits) {
  const root = makeRoot();
  renderStart(/** @type {any} */ (root), {
    registry: REGISTRY, i18n: createI18n(lang), onStart: () => {}, onLang: () => {}, onPassport: () => {},
    ...(credits === undefined ? {} : { credits }),
  });
  return root;
}

test('start: no credits line when there is nothing to credit (no credits given, or an empty line)', () => {
  assert.equal(byClass(setupCredits('en'), 'start-credits').length, 0);
  assert.equal(byClass(setupCredits('en', ''), 'start-credits').length, 0);
});

test('start: the ground photos credits line sits just above the not-affiliated note, in English and zh-TW with zhuyin', () => {
  const credit = 'Contains modified Copernicus Sentinel data 2024';
  const en = setupCredits('en', credit);
  const line = byClass(en, 'start-credits');
  assert.equal(line.length, 1);
  assert.equal(line[0]?.tag, 'p');
  assert.equal(line[0]?.textContent, EN.credits_groundPhotos.replace('{credits}', credit));
  assert.ok(line[0]?.textContent.includes(credit));
  assert.equal(en.children[en.children.length - 2], line[0], 'just above the note');
  assert.equal(en.children[en.children.length - 1], byClass(en, 'start-about')[0], 'the note stays the last thing on the screen');

  const zh = byClass(setupCredits('zh-tw', credit), 'start-credits');
  assert.equal(zh.length, 1);
  const html = zh[0]?.innerHTML ?? '';
  assert.ok(html.includes(credit), 'the credit line itself stays as the provider wrote it');
  const han = [...ZH_TW.credits_groundPhotos].filter((ch) => /\p{Script=Han}/u.test(ch)).length;
  assert.ok(han >= 4);
  assert.equal((html.match(/class="zy-c"/g) ?? []).length, han, 'zhuyin over every Chinese character');
});
