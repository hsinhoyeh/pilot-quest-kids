// storage.js — the browser-storage port, falling back to memory when storage is blocked,
// plus the load/write rules that keep a child's stamps safe (design doc, component 7).

import { BACKUP_KEY, SAVE_KEY, mergeSaves, parseSave, serializeSave } from '../core/save.js';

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
 * @param {Backing | null} [backing]
 * @returns {StoragePort}
 */
export function createStorage(backing = pageStorage()) {
  /** @type {Map<string, string>} */
  const memory = new Map();
  return {
    read(key) {
      if (memory.has(key)) return memory.get(key) ?? null;
      if (backing === null) return null;
      try {
        return backing.getItem(key);
      } catch {
        return null;
      }
    },
    write(key, value) {
      memory.delete(key);
      if (backing !== null) {
        try {
          backing.setItem(key, value);
          return;
        } catch { /* blocked or full: keep it in memory below */ }
      }
      memory.set(key, value);
    },
  };
}

/**
 * Reads the save. A corrupt (or future-version) raw value is copied to BACKUP_KEY right
 * away, before anything can overwrite it; an earlier backup is never replaced.
 * @param {StoragePort} port
 * @returns {{ readonly save: SaveV1; readonly recovered: boolean }}
 */
export function loadSave(port) {
  const raw = port.read(SAVE_KEY);
  const parsed = parseSave(raw);
  if (parsed.recovered && raw !== null && port.read(BACKUP_KEY) === null) port.write(BACKUP_KEY, raw);
  return parsed;
}

/**
 * Writes the save, merged with whatever is stored now (merge only: never fewer stamps).
 * @param {StoragePort} port
 * @param {SaveV1} save
 * @returns {SaveV1} what was written
 */
export function writeSave(port, save) {
  const { save: stored } = loadSave(port);
  const merged = mergeSaves(stored, save);
  port.write(SAVE_KEY, serializeSave(merged));
  return merged;
}
