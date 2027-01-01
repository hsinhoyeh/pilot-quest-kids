// dashboard.js — the ship's bridge panel (cockpit dashboard design, decision 3). Data plus the
// rule for what the mission highlights. Every ship model shares it. No altimeter: a ship floats.
// Pure.

import { landmarkById } from '../../core/mission.js';
import { SHIP_PADS, shipPadFor } from '../../world/ship-pads.js';
import { HARBOR } from '../../world/terrain.js';
import { DOCK_TUNING } from './docking.js';

/** @typedef {import('../../../types/contracts.js').DashboardSpec} DashboardSpec */
/** @typedef {import('../../../types/contracts.js').LandmarkId} LandmarkId */

/**
 * @param {LandmarkId} id
 * @returns {string} the mark id of a landmark's dock
 */
const dockId = (id) => `dock:${id}`;

/** @type {DashboardSpec} */
export const SHIP_DASHBOARD = {
  rangeM: 1500,
  ringM: 750,
  marks: [
    // A dock is spoken by its landmark's name, and drawn as a bar along the quay, as long as its berth.
    ...SHIP_PADS.map((p) => ({
      id: dockId(p.landmarkId), kind: /** @type {const} */ ('dock'), pos: p.dockPos,
      nameKey: landmarkById(p.landmarkId)?.nameKey ?? 'dash_harbor',
      headingRad: p.dockHeading, lengthM: 2 * DOCK_TUNING.berthRadius,
    })),
    { id: 'harbor', kind: 'harbor', pos: HARBOR.quay, nameKey: 'dash_harbor' },
  ],
  always: ['harbor'],
  coast: true,
  dials: [{ kind: 'speed', unit: 'km/h', numberStep: 1, tickStep: 10 }],
  highlight(mission) {
    // An inland landmark has no dock, so there is nothing to highlight.
    return mission === null || shipPadFor(mission.target) === null ? null : dockId(mission.target);
  },
};
