// passport.js — the stamp passport screen: one slot per landmark, stamped when the save has
// its id. No counts, no scores: an empty slot is just a place not visited yet. DOM.

import { createI18n } from '../i18n/i18n.js';
import { LANDMARKS } from '../world/landmarks.js';

/** @typedef {import('../../types/contracts.js').SaveV1} SaveV1 */
/** @typedef {Pick<ReturnType<typeof createI18n>, 'set'>} Setter */

/**
 * Stamp ids this build does not know (a renamed landmark) stay in the save but have no slot.
 * @param {HTMLElement} root
 * @param {SaveV1} save
 * @param {Setter} [i18n] defaults to English
 * @param {string | null} [fresh] the stamp just won at the end of a mission, marked new
 * @returns {void}
 */
export function renderPassport(root, save, i18n = createI18n('en'), fresh = null) {
  const doc = root.ownerDocument;
  const stamped = LANDMARKS.filter((l) => save.stamps.includes(l.id));

  const title = doc.createElement('h2');
  title.className = 'passport-title';
  i18n.set(title, 'passport_title');

  const slots = LANDMARKS.map((landmark) => {
    const got = stamped.includes(landmark);
    const slot = doc.createElement('li');
    slot.className = `stamp ${got ? 'stamp-got' : 'stamp-empty'}${got && landmark.id === fresh ? ' stamp-new' : ''}`;
    slot.setAttribute('data-landmark', landmark.id);

    const picture = doc.createElement('img');
    picture.className = 'stamp-picture';
    picture.src = landmark.icon;
    picture.alt = '';
    // The picture is a bonus: a missing file leaves the name working.
    picture.addEventListener('error', () => { picture.hidden = true; });

    const label = doc.createElement(got ? 'strong' : 'span');
    label.className = got ? 'stamp-name' : 'stamp-hint';
    i18n.set(label, got ? landmark.nameKey : 'passport_slot_empty');
    slot.replaceChildren(picture, label);
    return slot;
  });
  const grid = doc.createElement('ul');
  grid.className = 'passport-grid';
  grid.replaceChildren(...slots);

  /** @type {HTMLElement[]} */
  const parts = [title];
  if (stamped.length === 0) {
    const nudge = doc.createElement('p');
    nudge.className = 'passport-empty';
    i18n.set(nudge, 'passport_empty');
    parts.push(nudge);
  }
  parts.push(grid);
  root.replaceChildren(...parts);
}
