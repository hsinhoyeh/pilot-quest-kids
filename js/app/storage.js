// storage.js — the browser-storage port, falling back to memory when storage is blocked,
// plus the load/write rules that keep a child's stamps safe (design doc, component 7).

import { resolveModel } from '../vehicles/registry.js';
import { BACKUP_KEYS, SAVE_KEY, mergeSaves, parseSave, serializeSave } from '../core/save.js';

/** @typedef {import('../../types/contracts.js').StoragePort} StoragePort */
/** @typedef {import('../../types/contracts.js').SaveV1} SaveV1 */
/** @typedef {Pick<Storage, 'getItem' | 'setItem'>} Backing */

/** The page's storage, or null where even asking for it throws (some privacy modes). */
function pageStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * A port over `backing` (the page's storage by default). A read or write that throws, or
 * no storage at all, falls back to memory for that key, so the game keeps working.
 * A key whose read threw is unreadable, not empty: for the rest of the session its writes
 * stay in memory and never reach storage, so whatever it held can't be overwritten.
 * @param {Backing | null} [backing]
 * @returns {StoragePort}
 */
export function createStorage(backing = pageStorage()) {
  /** @type {Map<string, string>} */
  const memory = new Map();
  /** @type {Set<string>} keys whose read threw this session */
  const unreadable = new Set();
  return {
    read(key) {
      if (memory.has(key)) return memory.get(key) ?? null;
      if (backing === null) return null;
      try {
        return backing.getItem(key);
      } catch {
        unreadable.add(key);
        return null;
      }
    },
    write(key, value) {
      memory.delete(key);
      if (backing !== null && !unreadable.has(key)) {
        try {
          backing.setItem(key, value);
          return true;
        } catch { /* blocked or full: keep it in memory below */ }
      }
      memory.set(key, value);
      return false;
    },
    hold(key) {
      unreadable.add(key);
    },
  };
}

/** @type {WeakMap<StoragePort, Set<string>>} unreadable values whose backup never reached storage, per port */
const unbacked = new WeakMap();

/**
 * Reads the save. A corrupt (or future-version) raw value is copied into the rolling
 * backup set (BACKUP_KEYS, newest first) right away, before anything can overwrite it.
 * A value already in the set is not added again, so reloading never pushes copies out; when
 * the set is full the oldest copy is the one dropped, never the newest.
 * @param {StoragePort} port
 * @returns {{ readonly save: SaveV1; readonly recovered: boolean }}
 */
export function loadSave(port) {
  const raw = port.read(SAVE_KEY);
  const parsed = parseSave(raw);
  if (parsed.recovered && raw !== null) {
    // Distinct copies only, so an interrupted write that left a duplicate cannot cost another copy.
    const kept = [...new Set(BACKUP_KEYS.map((key) => port.read(key)).filter((v) => v !== null))];
    if (!kept.includes(raw)) {
      const next = [raw, ...kept].slice(0, BACKUP_KEYS.length);
      // Oldest slot first: an interrupted run leaves a duplicate, never a lost newer copy.
      // The first write that only reached memory stops the run (disk keeps what it has) and
      // marks this value as not backed up, so writeSave will leave the save itself in place.
      for (let i = next.length - 1; i >= 0; i--) {
        const value = next[i];
        const key = BACKUP_KEYS[i];
        if (value === undefined || key === undefined || port.read(key) === value) continue;
        if (!port.write(key, value)) {
          const set = unbacked.get(port) ?? new Set();
          set.add(raw);
          unbacked.set(port, set);
          break;
        }
      }
    }
  }
  return parsed;
}

/**
 * Writes the save, merged with whatever is stored now (merge only: never fewer stamps).
 * @param {StoragePort} port
 * @param {SaveV1} save
 * @returns {SaveV1} what was written
 */
export function writeSave(port, save) {
  const { save: stored, recovered } = loadSave(port);
  const merged = mergeSaves(stored, save);
  const raw = port.read(SAVE_KEY);
  // The unreadable value has no copy on disk (the backup write fell back to memory): leave
  // it where it is and serve the session from memory, so the newest copy is never lost.
  if (recovered && raw !== null && unbacked.get(port)?.has(raw)) port.hold(SAVE_KEY);
  port.write(SAVE_KEY, serializeSave(merged));
  return merged;
}

/** Where the last chosen vehicle lives: its own key, so it can never touch the stamp save. */
const VEHICLE_KEY = 'pqk_vehicle';

/**
 * The vehicle the child chose last, if it is still one the registry offers.
 * @param {StoragePort} port
 * @param {readonly { id: import('../../types/contracts.js').VehicleId; available: boolean }[]} registry
 * @returns {import('../../types/contracts.js').VehicleId | undefined}
 */
export function loadVehicle(port, registry) {
  const raw = port.read(VEHICLE_KEY);
  return registry.find((r) => r.available && r.id === raw)?.id;
}

/**
 * Remembers the chosen vehicle, so the passport's Back reload shows it selected again.
 * @param {StoragePort} port
 * @param {import('../../types/contracts.js').VehicleId} vehicle
 * @returns {void}
 */
export function rememberVehicle(port, vehicle) {
  port.write(VEHICLE_KEY, vehicle);
}

/**
 * Where a vehicle's last chosen model lives: one raw key per vehicle (the `pqk_vehicle` precedent),
 * so it can never touch the stamp save and there is no JSON to go corrupt.
 * @param {import('../../types/contracts.js').VehicleId} vehicle
 * @returns {string}
 */
const modelKey = (vehicle) => `pqk_model_${vehicle}`;

/**
 * The model the child chose last for this vehicle: the stored id when the entry offers it as
 * available, else the entry's default (its first model); undefined for an entry with no models.
 * Never writes, so an unknown stored id stays on disk until a card is tapped.
 * @param {StoragePort} port
 * @param {import('../../types/contracts.js').RegistryEntry} entry
 * @returns {import('../../types/contracts.js').ModelId | undefined}
 */
export function loadModel(port, entry) {
  const raw = port.read(modelKey(entry.id)) ?? undefined;
  return resolveModel(entry, raw)?.spec.id;
}

/**
 * Remembers the chosen model of a vehicle, so a reload (the passport's Back) shows it pressed again.
 * Never backed up: losing it only brings the default back.
 * @param {StoragePort} port
 * @param {import('../../types/contracts.js').VehicleId} vehicle
 * @param {import('../../types/contracts.js').ModelId} modelId
 * @returns {void}
 */
export function rememberModel(port, vehicle, modelId) {
  port.write(modelKey(vehicle), modelId);
}
