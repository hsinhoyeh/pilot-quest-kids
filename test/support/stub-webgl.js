// Three.js as js/view/scene.js sees it under stub-webgl-hook.js: the vendored build with the
// WebGL renderer replaced. Each draw records on globalThis.__pqkHoops whether the glide-path
// hoops in the scene it was handed are visible.
export * from 'three';

export class WebGLRenderer {
  capabilities = { getMaxAnisotropy: () => 1 };
  setPixelRatio() {}
  setSize() {}
  dispose() {}
  /** @param {import('three').Scene} scene */
  render(scene) {
    const g = /** @type {{ __pqkHoops?: (boolean | undefined)[] }} */ (globalThis);
    (g.__pqkHoops ??= []).push(scene.getObjectByName('glide-path')?.visible);
  }
}
