// models.js — the airplane's models (docs/architecture/vehicle-models.md, component 2): data
// only. A model may change how the plane feels (PlaneFeel), its views and its paint, never a
// threshold the co-pilot, the gauges or the contact read (Q3). `@satisfies` makes a non-feel
// key in `feel` a type error. The first spec is the default: today's box plane, unchanged.

import { AIRPLANE_CAMERA } from './camera.js';

/** @typedef {import('../../../types/contracts.js').ModelSpec<import('../../../types/contracts.js').AirplaneModelId, import('../../../types/contracts.js').PlaneFeel>} AirplaneSpec */

/** The default airplane: today's box plane, no feel overrides, no operator. */
export const AIRLINER = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'airplane',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_airplane',
  card: 'assets/models/airplane.svg',
  feel: Object.freeze({}),
  camera: AIRPLANE_CAMERA,
  livery: null,
}));

/** Every airplane model, the default first. */
export const AIRPLANE_SPECS = /** @type {readonly AirplaneSpec[]} */ ([AIRLINER]);
