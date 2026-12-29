// screens.js — the start screen and screen switching. DOM.
// The page holds one element per screen, marked `data-screen="start|flight|passport"`;
// showScreen shows one and hides the rest. renderStart fills the start screen (PRD S1).

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {Pick<ReturnType<typeof createI18n>, 'set'>} Setter */
/** @typedef {'mission' | 'free'} Mode */
/**
 * @typedef {object} StartOptions
 * @property {readonly RegistryEntry[]} registry every vehicle; the unavailable ones show "coming soon"
 * @property {VehicleId} [selected] the vehicle selected on first draw; defaults to the first available one
 * @property {Setter} [i18n] defaults to English
 * @property {(vehicle: VehicleId) => void} [onSelect] a vehicle card was tapped; lets the caller keep the choice across a redraw
 * @property {(mode: Mode, vehicle: VehicleId) => void} onStart one tap on a mode button
 * @property {() => void} onLang the language toggle was tapped
 * @property {() => void} onPassport the passport button was tapped
 */

/**
 * @param {HTMLElement} root
 * @param {'start' | 'flight' | 'passport'} screen
 * @returns {void}
 */
export function showScreen(root, screen) {
  for (const el of root.querySelectorAll('[data-screen]')) {
    /** @type {HTMLElement} */ (el).hidden = el.getAttribute('data-screen') !== screen;
  }
}

/**
 * Builds the start screen into `root`: vehicle cards, the two mode buttons, the language
 * toggle, the passport button and, at the foot, the not-affiliated note.
 * The first available vehicle is the selected one.
 * @param {HTMLElement} root
 * @param {StartOptions} opts
 * @returns {void}
 */
export function renderStart(root, opts) {
  const doc = root.ownerDocument;
  const i18n = opts.i18n ?? createI18n('en');
  /** @type {VehicleId | undefined} */
  let selected = opts.selected !== undefined && opts.registry.some((r) => r.id === opts.selected && r.available)
    ? opts.selected
    : opts.registry.find((r) => r.available)?.id;

  /**
   * @param {string} className
   * @param {Parameters<Setter['set']>[1]} key
   * @param {() => void} onTap
   * @returns {HTMLButtonElement}
   */
  const button = (className, key, onTap) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = className;
    i18n.set(b, key);
    b.addEventListener('click', onTap);
    return b;
  };

  const title = doc.createElement('h1');
  title.className = 'start-title';
  i18n.set(title, 'appTitle');

  /** @type {HTMLButtonElement[]} */
  const cards = opts.registry.map((entry) => {
    const card = button('vehicle-card', `vehicle_${entry.id}`, () => {
      if (!entry.available) return;
      selected = entry.id;
      opts.onSelect?.(entry.id);
      for (const c of cards) c.setAttribute('aria-pressed', String(c.getAttribute('data-vehicle') === selected));
    });
    card.setAttribute('data-vehicle', entry.id);
    card.setAttribute('aria-pressed', String(entry.id === selected));
    if (!entry.available) {
      card.disabled = true;
      const soon = doc.createElement('small');
      soon.className = 'coming-soon';
      i18n.set(soon, 'comingSoon');
      card.append(soon);
    }
    return card;
  });
  const vehicles = doc.createElement('div');
  vehicles.className = 'vehicle-cards';
  vehicles.replaceChildren(...cards);

  const modes = doc.createElement('div');
  modes.className = 'mode-buttons';
  /** @type {readonly [Mode, string][]} */
  const MODES = [['mission', 'mode-mission'], ['free', 'mode-free']];
  modes.replaceChildren(...MODES.map(([mode, cls]) => button(`mode-button ${cls}`, `mode_${mode}`, () => {
    if (selected !== undefined) opts.onStart(mode, selected);
  })));

  const extras = doc.createElement('div');
  extras.className = 'start-extras';
  extras.replaceChildren(
    button('lang-toggle', 'lang_toggle', opts.onLang),
    button('passport-button', 'nav_passport', opts.onPassport),
  );

  const about = doc.createElement('p');
  about.className = 'start-about';
  i18n.set(about, 'about_notAffiliated');

  root.replaceChildren(title, vehicles, modes, extras, about);
}
