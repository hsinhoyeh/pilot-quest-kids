// view-button.js — the view button (#107, feature request #78): a tap moves the camera to the
// next view (cockpit, chase, side, top-down). DOM. It shows an icon and the name of the view on
// screen; the view itself is the composition root's (main.js), and the button is always there,
// takeoff and landing prompts included (owner decision on #105).

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../../types/contracts.js').StringKey} StringKey */

/** @type {Readonly<Record<CameraView, StringKey>>} */
const NAME = Object.freeze({ cockpit: 'view_cockpit', chase: 'view_chase', side: 'view_side', 'top-down': 'view_topDown' });

/**
 * Adds the view button to `root`.
 * @param {HTMLElement} root
 * @param {CameraView} view the view on screen now
 * @param {() => void} onTap
 * @param {Pick<ReturnType<typeof createI18n>, 't' | 'set'>} [i18n] defaults to English
 * @returns {{ readonly el: HTMLButtonElement; show(view: CameraView): void }}
 */
export function attachViewButton(root, view, onTap, i18n = createI18n('en')) {
  const doc = root.ownerDocument;
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'view-button';
  btn.setAttribute('aria-label', i18n.t('view_button'));
  const icon = doc.createElement('span');
  icon.className = 'view-icon';
  icon.textContent = '🎥';
  const label = doc.createElement('span');
  label.className = 'view-label';
  btn.append(icon, label);
  btn.addEventListener('click', onTap);
  /** @param {CameraView} v */
  const show = (v) => {
    btn.setAttribute('data-view', v);
    i18n.set(label, NAME[v]);
  };
  show(view);
  root.append(btn);
  return { el: btn, show };
}
