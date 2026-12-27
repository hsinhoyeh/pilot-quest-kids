// registry.js — every vehicle the start screen lists. Only available ones can spawn;
// the start screen shows the rest as "coming soon" (S1). An unavailable entry may already
// carry a module (the ship stub, #67) so the conformance test covers it before it ships.

import { AIRPLANE } from './airplane/index.js';
import { SHIP } from './ship/index.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */

/** @type {readonly RegistryEntry[]} */
export const REGISTRY = [
  { id: 'airplane', available: true, module: AIRPLANE },
  { id: 'ship', available: false, module: SHIP },
  { id: 'rocket', available: false },
];

/**
 * Spawns a vehicle, or returns null when it is not available.
 * @param {VehicleId} id
 * @param {SpawnPoint} at
 * @param {readonly RegistryEntry[]} [registry] defaults to the real one; a test may pass an override
 * @returns {{ readonly module: VehicleModule; readonly state: BaseVehicleState } | null}
 */
export function spawnVehicle(id, at, registry = REGISTRY) {
  const entry = registry.find((e) => e.id === id);
  if (!entry || !entry.available || !entry.module) return null;
  return { module: entry.module, state: entry.module.spawn(at) };
}
