// ground-detail.js — the small tiling detail texture the high tier blends into the ground up close
// (map look design, decision 2 and component 4). Pure: no DOM, no three (tsconfig.core.json
// includes it).
//
// STUB until #237 (map look G5): every texel is flat grey (128 in each channel). The signature is final.

/**
 * The size² RGBA8 detail texture, row after row, each channel averaging 0.5 within 0.01
 * (#237 paints the R field and G canopy patterns into it).
 * @param {number} size texels per side
 * @returns {Uint8Array} size² × 4 bytes
 */
export function paintDetail(size) {
  return new Uint8Array(size * size * 4).fill(128);
}
