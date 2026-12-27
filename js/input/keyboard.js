// keyboard.js — records which keys are held. DOM adapter; the mapping is input-map.js.

import { createLatch } from './latch.js';

/** Keys whose default action (scrolling) would fight the game. */
const SWALLOW = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', ' ']);

/**
 * Tracks held keys by physical code, reporting each one's KeyboardEvent.key, so
 * releasing Shift before '=' cannot leave '+' stuck down. A key tapped between two reads
 * is reported once (so a quick F or G still flips its toggle). Losing focus releases all.
 * @param {EventTarget} target
 * @returns {{ read(): readonly string[]; detach(): void }}
 */
export function attachKeyboard(target) {
  /** @type {ReturnType<typeof createLatch<string, string>>} code → key */
  const held = createLatch();
  /** @param {Event} e */
  const down = (e) => {
    if (!(e instanceof KeyboardEvent) || e.ctrlKey || e.metaKey || e.altKey) return;
    held.press(e.code, e.key);
    if (SWALLOW.has(e.key)) e.preventDefault();
  };
  /** @param {Event} e */
  const up = (e) => {
    if (e instanceof KeyboardEvent) held.release(e.code);
  };
  const clear = () => held.clear();
  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  target.addEventListener('blur', clear);
  return {
    read: () => held.read(),
    detach: () => {
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      target.removeEventListener('blur', clear);
      held.clear();
    },
  };
}
