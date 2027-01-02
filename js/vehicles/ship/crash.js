// crash.js — where the ship restarts after hitting a building (docs/architecture/
// building-crash.md, decision 3). Pure. Contract slice C0: the signature is final, the pose is the
// open-water reset's; C3 puts the ship a fixed distance back from the building, clear of every
// dock, facing the target when the way is clear.

import { createShipDynamics } from './dynamics.js';

/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').VehicleModule<ShipState>} ShipModule */

/**
 * The ship's crash restart, closed over the model's tuning like its dynamics, and its docks.
 * STUB until #263: the pose is the 'none' reset's; the hit, the mission and the docks are not read.
 * @param {import('./dynamics.js').ShipTuning} tuning
 * @param {readonly import('./docking.js').ShipDock[]} _pads
 * @returns {NonNullable<ShipModule['restartAfterCrash']>}
 */
export function createShipCrash(tuning, _pads) {
  const { resetAfterBump } = createShipDynamics(tuning);
  return (s, _hit, world, _mission = null) => resetAfterBump(s, 'none', world);
}
