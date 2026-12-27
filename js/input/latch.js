// latch.js — the press record both input adapters share. No DOM, so it is unit tested.
// A press is reported while held, and a press that started and ended between two reads is
// still reported once, so a quick tap or key stroke is never lost between fixed steps.

/**
 * @template {string | number} K the press source (a key code, a pointer id)
 * @template V the value reported (a key, a button)
 * @returns {{ press(source: K, value: V): void; release(source: K): void; clear(): void; read(): V[] }}
 */
export function createLatch() {
  /** @type {Map<K, V>} */
  const held = new Map();
  /** @type {Set<V>} pressed since the last read, released or not */
  const tapped = new Set();
  return {
    press(source, value) {
      held.set(source, value);
      tapped.add(value);
    },
    release(source) {
      held.delete(source);
    },
    clear() {
      held.clear();
      tapped.clear();
    },
    read() {
      const out = [...new Set([...tapped, ...held.values()])];
      tapped.clear();
      return out;
    },
  };
}
