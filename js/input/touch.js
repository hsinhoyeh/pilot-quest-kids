// touch.js — records held touch buttons and the throttle slider. DOM adapter.
// STUB (slice 1): attaches no listeners and reports nothing held. Slice 7 implements it.

/**
 * @param {HTMLElement} root the cockpit controls container
 * @returns {{ read(): { readonly buttons: readonly ('up' | 'down' | 'left' | 'right')[]; readonly slider: number | null }; detach(): void }}
 */
export function attachTouch(root) {
  void root;
  return { read: () => ({ buttons: [], slider: null }), detach: () => {} };
}
