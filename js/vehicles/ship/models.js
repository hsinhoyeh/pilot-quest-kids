// models.js — the ship's models (docs/architecture/vehicle-models.md, component 2): data only.
// A model may change how the ship feels (ShipFeel), shrink its hull (never grow it past the
// default's 40 × 10 half sizes), and set its views and paint; never a threshold the co-pilot, the
// gauges, the docking contact or the reset budget read (Q3). `@satisfies` catches a non-feel or
// non-hull key only when `feel` or `hull` is written as a bare object literal (TS2353);
// `Object.freeze({...})`, as the specs below use, or an object built elsewhere passes tsc whatever
// its keys. The guards that hold are the runtime allowlists in test/models.test.js ("feel only":
// ShipFeel keys and the two Hull sizes) and createShip, which takes only the hull's sizes. The
// first spec is the default: today's cruise ship, unchanged.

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
