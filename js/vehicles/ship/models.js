// models.js — the ship's models (docs/architecture/vehicle-models.md, component 2): data only.
// A model may change how the ship feels (ShipFeel), shrink its hull (never grow it past the
// default's 40 × 10 half sizes), and set its views and paint; never a threshold the co-pilot, the
// gauges, the docking contact or the reset budget read (Q3). `@satisfies` makes a non-feel key in
// `feel` a type error. The first spec is the default: today's cruise ship, unchanged.

import { SHIP_CAMERA } from './camera.js';

/** @typedef {import('../../../types/contracts.js').ModelSpec<import('../../../types/contracts.js').ShipModelId, import('../../../types/contracts.js').ShipFeel>} ShipSpec */

/** The default ship: today's cruise ship, no feel overrides, the default hull, no operator. */
export const CRUISE_SHIP = Object.freeze(/** @satisfies {ShipSpec} */ ({
  id: 'ship',
  vehicle: 'ship',
  available: true,
  labelKey: 'model_ship',
  card: 'assets/models/ship.svg',
  feel: Object.freeze({}),
  camera: SHIP_CAMERA,
  livery: null,
}));

/** Every ship model, the default first. */
export const SHIP_SPECS = /** @type {readonly ShipSpec[]} */ ([CRUISE_SHIP]);
