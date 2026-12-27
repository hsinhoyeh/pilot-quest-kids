// save.js — the SaveV1 shape: parse (never throw) and add stamps (never remove). Pure.
// STUB (slice 1): keys and the empty save are final; parseSave always returns the
// empty save and addStamp returns the save unchanged. Slice 6 implements both.

/** @typedef {import('../../types/contracts.js').SaveV1} SaveV1 */

export const SAVE_KEY = 'pqk_save';
export const BACKUP_KEY = 'pqk_save_bak';

/** @type {SaveV1} */
export const EMPTY_SAVE = { v: 1, lang: null, stamps: [] };

/**
 * @param {string | null} raw the stored value under SAVE_KEY
 * @returns {{ readonly save: SaveV1; readonly recovered: boolean }}
 */
export function parseSave(raw) {
  void raw;
  return { save: EMPTY_SAVE, recovered: false };
}

/**
 * @param {SaveV1} save
 * @param {string} id
 * @returns {SaveV1}
 */
export function addStamp(save, id) {
  void id;
  return save;
}
