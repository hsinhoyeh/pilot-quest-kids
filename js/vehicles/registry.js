// registry.js — every vehicle the start screen lists. Only available ones can spawn;
// the start screen shows the rest as "coming soon" (S1). An unavailable entry may already
// carry a module so the conformance test covers it before it ships (the ship did, from #67
// until its flow worked end to end: available since #72).
//
// Vehicle models (docs/architecture/vehicle-models.md, component 3): each available entry lists
// its models, the default first; `module` is always the default model's module. Every model's
// module is built once, at import.

import { AIRPLANE, AIRPLANE_MODELS } from './airplane/index.js';
import { SHIP, SHIP_MODELS } from './ship/index.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ModelEntry} ModelEntry */
/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */

/** @type {readonly RegistryEntry[]} */
export const REGISTRY = [
  { id: 'airplane', available: true, module: AIRPLANE, models: AIRPLANE_MODELS },
  { id: 'ship', available: true, module: SHIP, models: SHIP_MODELS },
  { id: 'rocket', available: false },
];

/**
 * The entry's model with this id when it lists it as available, else its default (models[0]);
 * null for an entry with no models. Always the same object for the same model.
 * @param {RegistryEntry} entry
 * @param {string} [modelId]
 * @returns {ModelEntry | null}
 */
export function resolveModel(entry, modelId) {
  const models = entry.models ?? [];
  return models.find((m) => m.spec.id === modelId && m.spec.available) ?? models[0] ?? null;
}

/**
 * The vehicle that offers this model id as available (ids are unique across vehicles), or null:
 * an unknown id, an unavailable model, or a model of a vehicle that is not available.
 * @param {readonly RegistryEntry[]} registry
 * @param {string} modelId
 * @returns {{ readonly vehicle: VehicleId; readonly model: ModelEntry } | null}
 */
export function findModel(registry, modelId) {
  for (const entry of registry) {
    if (!entry.available) continue;
    const model = (entry.models ?? []).find((m) => m.spec.id === modelId && m.spec.available);
    if (model) return { vehicle: entry.id, model };
  }
  return null;
}

/**
 * Spawns a vehicle, or returns null when it is not available. With a model id, the entry's model
 * of that id (resolveModel: an unknown or unavailable one is the default); with none, the default.
 * An entry with no models list spawns its module.
 * @param {VehicleId} id
 * @param {SpawnPoint} at
 * @param {readonly RegistryEntry[]} [registry] defaults to the real one; a test may pass an override
 * @param {string} [modelId] the model to fly; the default when missing
 * @returns {{ readonly module: VehicleModule; readonly state: BaseVehicleState } | null}
 */
export function spawnVehicle(id, at, registry = REGISTRY, modelId = undefined) {
  const entry = registry.find((e) => e.id === id);
  if (!entry || !entry.available || !entry.module) return null;
  const module = resolveModel(entry, modelId)?.module ?? entry.module;
  return { module, state: module.spawn(at) };
}
