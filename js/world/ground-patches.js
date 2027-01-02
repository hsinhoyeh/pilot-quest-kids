// ground-patches.js — the landmark photo patches (#55; map look design, "Patch slots", the P1
// seam): the blend weight and texture coordinates the ground shader draws with
// (js/view/ground-material.js mirrors them in GLSL), the GroundPatch list the app loads, and the
// credits line. Pure. Axes: x east, z north (metres).

/** @typedef {import('../../types/contracts.js').GroundPatch} GroundPatch */
/** @typedef {import('../../types/contracts.js').PatchRecord} PatchRecord */
/** @typedef {import('../../types/contracts.js').PatchSlot} PatchSlot */

/** Metres over which a patch fades into the painted map, inside its slot's edge. */
export const PATCH_FADE = 150;
/** Texels per side of every patch (owner decision 2027-01-02: 256 x 256). */
export const PATCH_TEXELS = 256;

/**
 * The patch's share of the ground colour at (x, z): 1 inside the slot, fading to 0 over the last
 * PATCH_FADE metres to its edge (smoothstep on the larger of the two offsets, so the fade is
 * square like the slot), 0 outside it; times `land`, the photo's land share there (its water
 * mask, #351: the patch's alpha over 255), so it is 0 where the photo shows water.
 * @param {PatchSlot} slot
 * @param {number} x
 * @param {number} z
 * @param {number} [land] 0 photo water .. 1 photo land; 1 when left out
 * @returns {number}
 */
export function patchWeight(slot, x, z, land = 1) {
  const d = Math.max(Math.abs(x - slot.x), Math.abs(z - slot.z));
  const t = Math.min(1, Math.max(0, (d - (slot.halfSize - PATCH_FADE)) / PATCH_FADE));
  return (1 - t * t * (3 - 2 * t)) * land;
}

/**
 * The patch texture coordinates at (x, z): u east from the slot's west edge, v north from its south edge, 0..1 across the slot.
 * @param {PatchSlot} slot
 * @param {number} x
 * @param {number} z
 * @returns {[number, number]}
 */
export function patchUv(slot, x, z) {
  const size = 2 * slot.halfSize;
  return [(x - slot.x + slot.halfSize) / size, (z - slot.z + slot.halfSize) / size];
}

/**
 * The patches to load: every real patch, and the placeholders too when `withPlaceholders` (the
 * dev mode, ?test=1). A placeholder's credit is empty.
 * @param {readonly PatchRecord[]} records
 * @param {boolean} withPlaceholders
 * @returns {GroundPatch[]}
 */
export function groundPatches(records, withPlaceholders) {
  return records
    .filter((r) => withPlaceholders || !r.placeholder)
    .map((r) => ({ slotId: r.landmarkId, src: r.src, credit: r.source?.attribution ?? '' }));
}

/**
 * The credits line: each distinct credit of a real patch once, in record order, joined by "; ".
 * Empty when there is no real patch.
 * @param {readonly PatchRecord[]} records
 * @returns {string}
 */
export function creditLine(records) {
  /** @type {string[]} */
  const out = [];
  for (const r of records) {
    const credit = r.placeholder ? '' : r.source?.attribution ?? '';
    if (credit && !out.includes(credit)) out.push(credit);
  }
  return out.join('; ');
}
