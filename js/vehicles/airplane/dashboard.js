// dashboard.js — the airplane's cockpit panel (cockpit dashboard design, decision 3). Data plus
// the rule for what the mission highlights. Every airplane model shares it. Pure.

import { LANDMARKS } from '../../world/landmarks.js';
import { RUNWAY } from '../../world/terrain.js';

/** @typedef {import('../../../types/contracts.js').DashboardSpec} DashboardSpec */

/** @type {DashboardSpec} */
export const AIRPLANE_DASHBOARD = {
  rangeM: 8000,
  ringM: 4000,
  marks: [
    ...LANDMARKS.map((l) => ({ id: l.id, kind: /** @type {const} */ ('landmark'), pos: l.pos, nameKey: l.nameKey })),
    // The runway is centred on the origin and runs north, so its bar also shows which way it lies.
    { id: 'home', kind: 'runway', pos: { x: 0, y: 0, z: 0 }, nameKey: 'dash_home', headingRad: 0, lengthM: RUNWAY.length },
  ],
  always: ['home'],
  coast: false, // so the airplane never pays for the shoreline sample
  dials: [
    { kind: 'altitude', unit: 'm', numberStep: 10, tickStep: 500 },
    { kind: 'speed', unit: 'km/h', numberStep: 5, tickStep: 50 },
  ],
  highlight(mission) {
    if (mission === null) return null;
    return mission.heading === 'home' ? 'home' : mission.target;
  },
};
