// buildings.js — the solid buildings of the world as plain data (docs/architecture/building-crash.md,
// decision 1). Pure. A building is solid exactly where its vehicle's stage draws it, so the list
// is per vehicle. Contract slice C0: the lists are empty, nothing is solid yet; C1 fills them.
//
// terrain.js imports this file to put `buildingsFor` on WORLD. `buildingsFor` is a function
// declaration and builds its lists on the first call, so nothing here may read terrain.js (or a
// module that reads it) while the modules are still loading.

/** @typedef {import('../../types/contracts.js').Building} Building */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */

/** @type {Map<VehicleId, readonly Building[]>} the lists built so far */
const built = new Map();

/**
 * The solid buildings a vehicle can hit. Built and frozen on the first call; the same list after.
 * STUB until #261: every list is empty.
 * @param {VehicleId} vehicle
 * @returns {readonly Building[]}
 */
export function buildingsFor(vehicle) {
  let list = built.get(vehicle);
  if (list === undefined) {
    list = Object.freeze([]);
    built.set(vehicle, list);
  }
  return list;
}
