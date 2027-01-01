// quality.js — render tiers and the rule that picks one from the first seconds of frame
// times. Pure: no three, no DOM (design doc, component 9, "Quality tiers").
// The tier values follow the Slice 0 spike's high and low configs, scaled to the 24 km
// world: low caps the pixel ratio at 1, halves the clouds and brings the fog closer.
// #69: low also draws the water as a flat tinted plane, without the moving wave crests.

/** @typedef {import('../../types/contracts.js').Tier} Tier */

/**
 * @typedef {object} TierConfig
 * @property {number} maxPixelRatio cap on devicePixelRatio
 * @property {number} clouds instanced cloud puffs drawn
 * @property {number} fogNear metres
 * @property {number} fogFar metres
 * @property {boolean} waves moving wave crests on the water (#69); low draws a flat tinted plane
 * @property {number} groundMap texels per side of the painted ground map (map look design, decision 2)
 * @property {boolean} groundDetail whether the close-up detail texture is blended into the ground
 * @property {number} anisotropy the ground textures' anisotropic filtering, capped by the device's maximum
 */

/** @type {Readonly<Record<Tier, Readonly<TierConfig>>>} */
export const TIERS = {
  high: { maxPixelRatio: 1.5, clouds: 30, fogNear: 2500, fogFar: 16000, waves: true, groundMap: 2048, groundDetail: true, anisotropy: 8 },
  low: { maxPixelRatio: 1, clouds: 15, fogNear: 1500, fogFar: 9000, waves: false, groundMap: 1024, groundDetail: false, anisotropy: 4 },
};

/** How long the view measures frame times before it picks a tier. */
export const MEASURE_MS = 3000;
/** A median frame slower than this (under 30 fps) drops to the low tier. */
const LOW_ABOVE_MS = 1000 / 30;

/**
 * The tier for a run of measured frame times: low when the median frame is slower than
 * 30 fps, high otherwise (and with nothing measured yet).
 * @param {readonly number[]} frameTimesMs
 * @returns {Tier}
 */
export function chooseTier(frameTimesMs) {
  if (frameTimesMs.length === 0) return 'high';
  const sorted = [...frameTimesMs].sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  return median > LOW_ABOVE_MS ? 'low' : 'high';
}

/**
 * The tier a `?tier=` URL value forces, or null to measure.
 * @param {string | null} value
 * @returns {Tier | null}
 */
export function tierFlag(value) {
  return value === 'high' || value === 'low' ? value : null;
}
