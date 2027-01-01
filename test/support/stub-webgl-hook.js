// A module resolve hook for tests that run the real composition root and the real View
// (js/view/scene.js) in Node: 'three' maps to the vendored build (as three-hook.js), except that
// scene.js alone gets it with the recording renderer of stub-webgl.js, since Node has no WebGL.
const VENDORED = new URL('../../vendor/three/three.module.min.js', import.meta.url).href;
const STUB = new URL('./stub-webgl.js', import.meta.url).href;

/**
 * @param {string} specifier
 * @param {{ parentURL?: string }} context
 * @param {(s: string, c: { parentURL?: string }) => Promise<{ url: string }>} next
 * @returns {Promise<{ url: string; shortCircuit?: boolean }>}
 */
export async function resolve(specifier, context, next) {
  if (specifier === 'three') {
    return { url: context.parentURL?.endsWith('/js/view/scene.js') ? STUB : VENDORED, shortCircuit: true };
  }
  return next(specifier, context);
}
