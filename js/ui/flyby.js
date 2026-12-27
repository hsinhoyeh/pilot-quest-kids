// flyby.js — the fly-by celebration: the landmark's name and a short fact. DOM.
// Shown when the mission turns for home; it clears itself, so there is nothing to dismiss.

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {Pick<ReturnType<typeof createI18n>, 'set'>} Setter */

/** How long the celebration stays up, in seconds (the loop calls `clearFlyby`). */
export const FLYBY_SHOW_S = 6;

/**
 * @param {HTMLElement} root
 * @param {Landmark} landmark
 * @param {Setter} [i18n] defaults to English
 * @returns {void}
 */
export function showFlyby(root, landmark, i18n = createI18n('en')) {
  const doc = root.ownerDocument;
  const title = doc.createElement('h2');
  title.className = 'flyby-title';
  i18n.set(title, 'flyby_title');
  const name = doc.createElement('strong');
  name.className = 'flyby-name';
  i18n.set(name, landmark.nameKey);
  const fact = doc.createElement('p');
  fact.className = 'flyby-fact';
  i18n.set(fact, landmark.factKey);
  root.replaceChildren(title, name, fact);
  root.hidden = false;
}

/**
 * @param {HTMLElement} root
 * @returns {void}
 */
export function clearFlyby(root) {
  root.replaceChildren();
  root.hidden = true;
}
