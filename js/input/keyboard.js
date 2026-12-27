// keyboard.js — records which keys are held. DOM adapter; the mapping is input-map.js.
// STUB (slice 1): attaches no listeners and reports nothing held. Slice 3 implements it.

/**
 * @param {EventTarget} target
 * @returns {{ read(): readonly string[]; detach(): void }}
 */
export function attachKeyboard(target) {
  void target;
  return { read: () => [], detach: () => {} };
}
