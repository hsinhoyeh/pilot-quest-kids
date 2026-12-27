// stamp.js — saving an awarded stamp (design doc, data flow step 4): addStamp on the save as
// stored now, then writeSave. Only the storage port's public API, so its rules hold: the merge
// never drops a stamp, and an unreadable save is backed up and never overwritten.

import { addStamp } from '../core/save.js';
import { loadSave, writeSave } from './storage.js';

/** @typedef {import('../../types/contracts.js').SaveV1} SaveV1 */
/** @typedef {import('../../types/contracts.js').StoragePort} StoragePort */

/**
 * @param {StoragePort} port
 * @param {string} id the landmark to stamp
 * @returns {SaveV1} the save as written
 */
export function saveStamp(port, id) {
  return writeSave(port, addStamp(loadSave(port).save, id));
}
