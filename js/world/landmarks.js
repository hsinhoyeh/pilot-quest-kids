// landmarks.js — landmark data: ids and positions (design doc, component 5). Pure.
// Positions are final for the 24 km world; radius and flybyAltMax are provisional
// and tuned with the mission in slice 10. Icons land with the models in slice 9.

/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */

const RADIUS = 400;
const FLYBY_ALT_MAX = 300;

/** @type {readonly Landmark[]} */
export const LANDMARKS = [
  { id: 'taipei101', nameKey: 'lm_taipei101_name', factKey: 'lm_taipei101_fact', pos: { x: 3000, y: 0, z: 4000 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/taipei101.svg' },
  { id: 'eiffel', nameKey: 'lm_eiffel_name', factKey: 'lm_eiffel_fact', pos: { x: -4500, y: 0, z: 3500 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/eiffel.svg' },
  { id: 'pyramids', nameKey: 'lm_pyramids_name', factKey: 'lm_pyramids_fact', pos: { x: 6500, y: 0, z: -2500 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/pyramids.svg' },
  { id: 'liberty', nameKey: 'lm_liberty_name', factKey: 'lm_liberty_fact', pos: { x: -6000, y: 0, z: -3000 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/liberty.svg' },
  { id: 'fuji', nameKey: 'lm_fuji_name', factKey: 'lm_fuji_fact', pos: { x: 1500, y: 0, z: -7000 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/fuji.svg' },
  { id: 'greatwall', nameKey: 'lm_greatwall_name', factKey: 'lm_greatwall_fact', pos: { x: -2000, y: 0, z: 8000 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/greatwall.svg' },
  { id: 'sydney', nameKey: 'lm_sydney_name', factKey: 'lm_sydney_fact', pos: { x: 8000, y: 0, z: 5500 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/sydney.svg' },
  { id: 'bigben', nameKey: 'lm_bigben_name', factKey: 'lm_bigben_fact', pos: { x: -8500, y: 0, z: 1500 }, radius: RADIUS, flybyAltMax: FLYBY_ALT_MAX, icon: 'assets/landmarks/bigben.svg' },
];

/**
 * The order missions offer targets in (`pickTarget`).
 * @type {readonly LandmarkId[]}
 */
export const ORDER = LANDMARKS.map((l) => l.id);
