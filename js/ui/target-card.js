// target-card.js — the mission's target card: picture, name and a direction arrow. DOM.
// Free fly has no mission, so it shows nothing: the card is emptied and hidden.

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {Pick<ReturnType<typeof createI18n>, 'set'>} Setter */

/** Last card drawn into each root, so an unchanged card costs no DOM work. */
const drawn = new WeakMap();

/** The arrow is redrawn only when it turns by at least this many degrees. */
const ARROW_STEP = 2;

/**
 * @param {HTMLElement} root
 * @param {Landmark | null} landmark the current target, or null in free fly
 * @param {number | null} arrow bearing to it in degrees, or null in free fly
 * @param {boolean} home true once the fly-by is done and the target is the runway
 * @param {Setter} [i18n] defaults to English
 * @param {import('../../types/contracts.js').VehicleId} [vehicle] the ship's card says "Sail to"; defaults to the airplane
 * @returns {void}
 */
export function renderTargetCard(root, landmark, arrow, home, i18n = createI18n('en'), vehicle = 'airplane') {
  const doc = root.ownerDocument;
  if (landmark === null || arrow === null) {
    if (drawn.get(root) !== 'free') {
      drawn.set(root, 'free');
      root.replaceChildren();
      root.hidden = true;
    }
    return;
  }
  const rounded = Math.round(arrow / ARROW_STEP) * ARROW_STEP;
  const signature = `${landmark.id}|${home}|${vehicle}`;
  const state = drawn.get(root);
  if (state && typeof state === 'object' && state.signature === signature) {
    if (state.rounded !== rounded) {
      state.rounded = rounded;
      state.arrowEl.style.transform = `rotate(${rounded}deg)`;
    }
    return;
  }

  root.hidden = false;
  const picture = doc.createElement('img');
  picture.className = 'target-picture';
  picture.src = landmark.icon;
  picture.alt = '';
  // The picture is a bonus: a missing file leaves the name and the arrow working.
  picture.addEventListener('error', () => { picture.hidden = true; });

  const label = doc.createElement('span');
  label.className = 'target-label';
  i18n.set(label, home ? 'mission_flyHome' : vehicle === 'ship' ? 'mission_sailTo' : 'mission_flyTo');

  const name = doc.createElement('strong');
  name.className = 'target-name';
  if (!home) i18n.set(name, landmark.nameKey);

  const arrowEl = doc.createElement('span');
  arrowEl.className = 'target-arrow';
  arrowEl.setAttribute('role', 'img');
  i18n.set(arrowEl, 'mission_arrow');
  arrowEl.textContent = '\u2191';
  arrowEl.style.transform = `rotate(${rounded}deg)`;

  root.replaceChildren(picture, label, name, arrowEl);
  drawn.set(root, { signature, rounded, arrowEl });
}
