// A module resolve hook that maps the bare specifier 'three' to the vendored build, the
// same mapping index.html's import map does in the browser. Node has no import maps, and
// the view tests must run the real Three.js (design doc, Test strategy §9: no mock).
const VENDORED = new URL('../../vendor/three/three.module.min.js', import.meta.url).href;

/**
 * @param {string} specifier
 * @param {{ parentURL?: string }} context
 * @param {(s: string, c: { parentURL?: string }) => Promise<{ url: string }>} next
 * @returns {Promise<{ url: string; shortCircuit?: boolean }>}
 */
export async function resolve(specifier, context, next) {
  if (specifier === 'three') return { url: VENDORED, shortCircuit: true };
  return next(specifier, context);
}
