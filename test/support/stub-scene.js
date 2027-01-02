// The recording View used by stub-scene-hook.js in place of js/view/scene.js.

/** @returns {import('../../types/view.js').View} */
export function createView() {
  return {
    init() {},
    render(frame) {
      const g = /** @type {{ __pqkFrames?: unknown[] }} */ (globalThis);
      (g.__pqkFrames ??= []).push(frame);
    },
    renderedCamera: () => null,
    readPixels: () => [],
    ground: () => null,
    patches: () => null,
    setTier() {},
    dispose() {},
  };
}
