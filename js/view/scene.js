// scene.js — the View: the only code (with the rest of js/view) allowed to import three.
// STUB (slice 1): a View that draws nothing. Slice 3 builds the scene.

/** @typedef {import('../../types/view.js').View} View */

/** @returns {View} */
export function createView() {
  return {
    init(canvas, world, modelId) { void canvas; void world; void modelId; },
    render(frame, alpha) { void frame; void alpha; },
    setTier(t) { void t; },
    dispose() {},
  };
}
