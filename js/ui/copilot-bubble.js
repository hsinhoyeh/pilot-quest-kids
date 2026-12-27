// copilot-bubble.js — shows the co-pilot's current line. DOM.
// The engine emits a batch of lines on an event and on a once-a-second refresh; an empty
// batch means "nothing new", so the bubble keeps showing the last batch. Praise is drawn
// above the prompt, a hint below it. Text goes through i18n so zh-TW gets its zhuyin.

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').CopilotLine} CopilotLine */

/** Last batch drawn into each bubble, so an unchanged batch costs no DOM work. */
const drawn = new WeakMap();

/**
 * @param {HTMLElement} root
 * @param {readonly CopilotLine[]} lines
 * @param {Pick<ReturnType<typeof createI18n>, 'set' | 'lang'>} [i18n] defaults to English
 * @returns {void}
 */
export function renderCopilot(root, lines, i18n = createI18n('en')) {
  if (lines.length === 0) return;
  const signature = `${i18n.lang}|${JSON.stringify(lines)}`; // the language is part of what was drawn
  if (drawn.get(root) === signature) return;
  drawn.set(root, signature);

  const doc = root.ownerDocument;
  const rows = lines.map((line) => {
    const row = doc.createElement('p');
    row.className = `copilot-line copilot-${line.kind}`;
    i18n.set(row, line.key, line.vars);
    return row;
  });
  root.replaceChildren(...rows);
}
