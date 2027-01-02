// The airplane vehicle module, built from a model spec (vehicle models, component 2). AIRPLANE is
// the default model: today's module, built from today's functions and TUNING itself.

import { createPlaneCrash } from './crash.js';
import { AIRPLANE_DASHBOARD } from './dashboard.js';
import { TUNING, createPlaneDynamics, resetAfterBump, spawnPlane, stepPlane } from './dynamics.js';
import { createPlaneGauges, planeGauges } from './gauges.js';
import { AIRPLANE_GUIDANCE } from './guidance.js';
import { AIRLINER, AIRPLANE_SPECS } from './models.js';

/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */
/** @typedef {import('./models.js').AirplaneSpec} AirplaneSpec */

/** @type {readonly import('../../../types/contracts.js').ControlKind[]} */
const CONTROLS = Object.freeze(['throttle', 'pitch', 'bank', 'flaps', 'gear']);

/**
 * The airplane module for a model spec. The tuning is TUNING with the spec's feel on top, merged
 * once and frozen; a spec with no feel overrides gets today's functions, closed over TUNING
 * itself, not a copy. The guidance script is the one airplane script, shared by every model.
 * @param {AirplaneSpec} spec
 * @returns {PlaneModule}
 */
export function createAirplane(spec) {
  const plain = Object.keys(spec.feel).length === 0;
  const tuning = plain ? TUNING : Object.freeze({ ...TUNING, ...spec.feel });
  const dynamics = plain ? { step: stepPlane, resetAfterBump } : createPlaneDynamics(tuning);
  return {
    id: 'airplane',
    controls: CONTROLS,
    spawn: spawnPlane,
    step: dynamics.step,
    resetAfterBump: dynamics.resetAfterBump,
    restartAfterCrash: createPlaneCrash(tuning),
    gauges: plain ? planeGauges : createPlaneGauges(tuning),
    guidance: AIRPLANE_GUIDANCE,
    modelId: spec.id,
    cameraOffsets: spec.camera,
    dashboard: AIRPLANE_DASHBOARD,
  };
}

/** The default airplane: the only module that could spawn in the MVP, and still the default. */
export const AIRPLANE = createAirplane(AIRLINER);

/** @type {readonly import('../../../types/contracts.js').ModelEntry[]} every airplane model, the default (AIRPLANE) first */
export const AIRPLANE_MODELS = AIRPLANE_SPECS.map((spec) => ({ spec, module: spec === AIRLINER ? AIRPLANE : createAirplane(spec) }));
