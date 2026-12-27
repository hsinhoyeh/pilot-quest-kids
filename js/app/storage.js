// storage.js — the localStorage port, falling back to memory when storage is blocked.
// STUB (slice 1): stores nothing. Slice 6 implements the port and the backup rule.

/** @typedef {import('../../types/contracts.js').StoragePort} StoragePort */

/** @returns {StoragePort} */
export function createStorage() {
  return {
    read(key) { void key; return null; },
    write(key, value) { void key; void value; },
  };
}
