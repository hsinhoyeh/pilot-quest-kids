// save.js — the SaveV1 shape: parse (never throw) and add stamps (never remove). Pure.
// The "a child can't lose a stamp" rule lives here: every stamp id that can be read is
// kept, including ids this build does not know, and nothing in this file removes one.

/** @typedef {import('../../types/contracts.js').SaveV1} SaveV1 */
/** @typedef {import('../../types/contracts.js').Lang} Lang */

export const SAVE_KEY = 'pqk_save';
export const BACKUP_KEY = 'pqk_save_bak';
/** The rolling backup set, newest first: BACKUP_KEY holds the newest unreadable save. */
export const BACKUP_KEYS = /** @type {readonly string[]} */ ([BACKUP_KEY, 'pqk_save_bak2', 'pqk_save_bak3']);

/** @type {SaveV1} */
export const EMPTY_SAVE = { v: 1, lang: null, stamps: [] };

/**
 * @param {unknown} x
 * @returns {x is Lang}
 */
function isLang(x) {
  return x === 'zh-tw' || x === 'en';
}

/**
 * @param {unknown} x
 * @returns {x is Record<string, unknown>}
 */
function isRecord(x) {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/**
 * The strings of `list`, first-seen order, without repeats.
 * @param {readonly unknown[]} list
 * @returns {string[]}
 */
function uniqueStrings(list) {
  /** @type {string[]} */
  const out = [];
  for (const x of list) if (typeof x === 'string' && !out.includes(x)) out.push(x);
  return out;
}

/**
 * Reads the stored value. `recovered` is true when the value was not exactly a valid
 * SaveV1 (garbage, a future version, bad fields): whatever stamps could be read are kept,
 * and the caller should back the raw value up before overwriting it. A missing or empty
 * value is a first visit, not a recovery.
 * @param {string | null} raw the stored value under SAVE_KEY
 * @returns {{ readonly save: SaveV1; readonly recovered: boolean }}
 */
export function parseSave(raw) {
  if (raw === null || raw === '') return { save: EMPTY_SAVE, recovered: false };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { save: EMPTY_SAVE, recovered: true };
  }
  if (!isRecord(data)) return { save: EMPTY_SAVE, recovered: true };

  const listed = Array.isArray(data['stamps']) ? /** @type {readonly unknown[]} */ (data['stamps']) : [];
  const stamps = uniqueStrings(listed);
  const lang = isLang(data['lang']) ? data['lang'] : null;
  const exact = data['v'] === 1 && Array.isArray(data['stamps']) && stamps.length === listed.length
    && (data['lang'] === null || isLang(data['lang']));
  return { save: { v: 1, lang, stamps }, recovered: !exact };
}

/**
 * @param {SaveV1} save
 * @returns {string} the value to store under SAVE_KEY
 */
export function serializeSave(save) {
  return JSON.stringify({ v: 1, lang: save.lang, stamps: save.stamps });
}

/**
 * Adds a stamp: a set union, so it is idempotent and keeps first-seen order.
 * @param {SaveV1} save
 * @param {string} id
 * @returns {SaveV1}
 */
export function addStamp(save, id) {
  return save.stamps.includes(id) ? save : { ...save, stamps: [...save.stamps, id] };
}

/**
 * The union of two saves, `stored` stamps first. The language of `mine` wins unless it is
 * unset. Used when writing, so a stale copy can never erase a stamp another one added.
 * @param {SaveV1} stored
 * @param {SaveV1} mine
 * @returns {SaveV1}
 */
export function mergeSaves(stored, mine) {
  return { v: 1, lang: mine.lang ?? stored.lang, stamps: uniqueStrings([...stored.stamps, ...mine.stamps]) };
}
