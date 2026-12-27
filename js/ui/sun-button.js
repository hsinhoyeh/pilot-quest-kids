// sun-button.js — the sun icon (PRD S4): a tap jumps the day clock to the next preset
// (morning, noon, sunset). DOM. The clock itself is pure (world/sun.js); main.js owns it.

import { createI18n } from '../i18n/i18n.js';

/**
 * Adds the sun button to `root`.
 * @param {HTMLElement} root
 * @param {() => void} onTap
 * @param {Pick<ReturnType<typeof createI18n>, 't'>} [i18n] defaults to English
 * @returns {HTMLButtonElement}
 */
export function attachSunButton(root, onTap, i18n = createI18n('en')) {
  const btn = root.ownerDocument.createElement('button');
  btn.type = 'button';
  btn.className = 'sun-button';
  btn.textContent = '☀️';
  btn.setAttribute('aria-label', i18n.t('sun_button'));
  btn.addEventListener('click', onTap);
  root.append(btn);
  return btn;
}
