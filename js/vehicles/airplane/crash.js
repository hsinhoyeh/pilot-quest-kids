// crash.js — where the airplane restarts after hitting a building (docs/architecture/
// building-crash.md, decision 3). Pure. Contract slice C0: the signature is final, the pose is the
// cruise reset's; C3 puts the plane a fixed distance back from the building, facing the target.

import { createPlaneDynamics } from './dynamics.js';

/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').VehicleModule<PlaneState>} PlaneModule */

/**
 * The airplane's crash restart, closed over the model's tuning like its dynamics.
 * STUB until #263: the pose is the 'none' reset's; the hit and the mission are not read.
 * @param {import('./dynamics.js').PlaneTuning} tuning
 * @returns {NonNullable<PlaneModule['restartAfterCrash']>}
 */
export function createPlaneCrash(tuning) {
  const { resetAfterBump } = createPlaneDynamics(tuning);
  return (s, _hit, world, _mission = null) => resetAfterBump(s, 'none', world);
}
