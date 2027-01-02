// patch-cache.js — the landmark photo patches, loaded once per page and kept (#55; map look
// design, the P1 seam). No three. Nothing loads until warm() is called, which the app does only
// after the first screen (the start screen, or the flight on a link that skips it) has been drawn
// (js/app/main.js), so that screen never waits for a patch. The patches load one at a time from the page's own origin; each becomes a 256² RGBA
// layer with row 0 the south edge (the ground map's convention), kept in its patch slot's place
// (PATCH_SLOTS order). A patch that fails to load or decode, or is not 256², stays off: the
// painted map shows there. Listeners hear once, when every patch has settled.

import { PATCH_TEXELS } from '../world/ground-patches.js';
import { PATCH_SLOTS } from '../world/ground-layout.js';

/** @typedef {import('../../types/contracts.js').GroundPatch} GroundPatch */
/** @typedef {readonly (Uint8Array<ArrayBuffer> | null)[]} PatchLayers one entry per PATCH_SLOTS slot, null where no patch is drawn */

/** Bytes in one layer: 256² RGBA. */
export const LAYER_BYTES = PATCH_TEXELS * PATCH_TEXELS * 4;

/**
 * @typedef {object} PatchCache
 * @property {(patches: readonly GroundPatch[], load: (src: string) => Promise<Uint8Array<ArrayBuffer> | null>) => void} warm starts loading `patches` with `load`; later calls do nothing
 * @property {(listener: (layers: PatchLayers) => void) => () => void} subscribe hears the layers once loaded (at once if they are); returns an unsubscribe
 * @property {() => PatchLayers | null} layers the loaded layers, null until every patch has settled
 */

/** @returns {PatchCache} */
export function createPatchCache() {
  let started = false;
  /** @type {PatchLayers | null} */
  let ready = null;
  /** @type {Set<(layers: PatchLayers) => void>} */
  const listeners = new Set();
  return {
    warm(patches, load) {
      if (started) return;
      started = true;
      void (async () => {
        /** @type {(Uint8Array<ArrayBuffer> | null)[]} */
        const out = PATCH_SLOTS.map(() => null);
        for (const p of patches) {
          const i = PATCH_SLOTS.findIndex((s) => s.landmarkId === p.slotId);
          if (i < 0) continue;
          try {
            const bytes = await load(p.src);
            out[i] = bytes && bytes.length === LAYER_BYTES ? bytes : null;
          } catch {
            out[i] = null;
          }
        }
        ready = out;
        for (const l of [...listeners]) l(out);
      })();
    },
    subscribe(listener) {
      listeners.add(listener);
      if (ready) listener(ready);
      return () => { listeners.delete(listener); };
    },
    layers: () => ready,
  };
}

/** The page's one patch cache. */
export const PATCHES = createPatchCache();

/**
 * Decodes a patch image into a 256² RGBA layer, row 0 the south edge (the image's bottom row).
 * Null when it does not decode or is not 256 x 256.
 * @param {Blob} blob
 * @param {Document} doc
 * @returns {Promise<Uint8Array<ArrayBuffer> | null>}
 */
export async function decodePatch(blob, doc) {
  /** @type {ImageBitmap} */
  let bmp;
  try {
    bmp = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const n = PATCH_TEXELS;
  if (bmp.width !== n || bmp.height !== n) { bmp.close(); return null; }
  const canvas = doc.createElement('canvas');
  canvas.width = n;
  canvas.height = n;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) { bmp.close(); return null; }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const top = ctx.getImageData(0, 0, n, n).data; // row 0 is the top (north) edge
  const out = new Uint8Array(LAYER_BYTES);
  const row = n * 4;
  for (let r = 0; r < n; r++) out.set(top.subarray((n - 1 - r) * row, (n - r) * row), r * row);
  return out;
}

/**
 * Loads a patch from the page's origin: fetch, then decodePatch. Null on any failure.
 * @param {string} src a same-origin path (assets/patches/<id>.webp)
 * @param {Window} win
 * @returns {Promise<Uint8Array<ArrayBuffer> | null>}
 */
export async function loadPatch(src, win) {
  const url = new URL(src, win.document.baseURI);
  if (url.origin !== win.location.origin) return null; // never another origin
  const res = await win.fetch(url.href);
  if (!res.ok) return null;
  return decodePatch(await res.blob(), win.document);
}
