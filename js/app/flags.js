// flags.js — the start flags in the page address: `?mode=mission|free` skips the start screen,
// and `?model=<ModelId>` picks the model to fly (vehicle models, component 4). Pure: it takes the
// parsed query and the registry and nothing else, so it cannot read or write storage, and a shared
// link never changes the child's remembered choice. The other keys (test, ship, tier) keep their
// own readers (test-hook.js, view/quality.js).

import { findModel, resolveModel } from '../vehicles/registry.js';

/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('../../types/contracts.js').ModelId} ModelId */

/**
 * @typedef {object} StartFlags
 * @property {'mission' | 'free'} mode
 * @property {VehicleId} vehicle
 * @property {ModelId} model the model id to fly
 */

/**
 * The flight the address asks for, or null to show the start screen. Only `mode=mission` and
 * `mode=free` start a flight. With `model=<id>` of an available model, that model's vehicle and
 * model fly; without it, or with an unknown, empty or unavailable id, the default airplane does.
 * A `model` without a valid `mode` is ignored.
 * @param {URLSearchParams} params
 * @param {readonly RegistryEntry[]} registry
 * @returns {StartFlags | null}
 */
export function startFlags(params, registry) {
  const mode = params.get('mode');
  if (mode !== 'mission' && mode !== 'free') return null;
  const asked = params.get('model');
  const found = asked === null ? null : findModel(registry, asked);
  if (found) return { mode, vehicle: found.vehicle, model: found.model.spec.id };
  const airplane = registry.find((e) => e.id === 'airplane');
  return { mode, vehicle: 'airplane', model: (airplane ? resolveModel(airplane)?.spec.id : undefined) ?? 'airplane' };
}
