// A module resolve hook for tests that run the real composition root (js/app/main.js) in Node:
// 'three' maps to the vendored build (as three-hook.js) and view/scene.js to a recording stub,
// since Node has no WebGL. The stub is the View boundary: it keeps every frame main.js hands it
// on globalThis.__pqkFrames, so a test reads the camera the loop drew.
const VENDORED = new URL('../../vendor/three/three.module.min.js', import.meta.url).href;
const STUB = new URL('./stub-scene.js', import.meta.url).href;

/**
 * @param {string} specifier
 * @param {{ parentURL?: string }} context
 * @param {(s: string, c: { parentURL?: string }) => Promise<{ url: string }>} next
 * @returns {Promise<{ url: string; shortCircuit?: boolean }>}
 */
export async function resolve(specifier, context, next) {
  if (specifier === 'three') return { url: VENDORED, shortCircuit: true };
  if (specifier.endsWith('view/scene.js')) return { url: STUB, shortCircuit: true };
  return next(specifier, context);
}
