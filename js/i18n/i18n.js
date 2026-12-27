// i18n.js — DOM binding for the strings: t(key, vars) and set(el, key) with zhuyin
// ruby in zh-TW (the sibling's approach as ES modules).
// STUB (slice 1): t returns the key and set writes it as text. Slice 6 implements both.

/** @typedef {import('../../types/contracts.js').Lang} Lang */
/** @typedef {import('../../types/contracts.js').StringKey} StringKey */

/**
 * @param {Lang} lang
 * @returns {{ readonly lang: Lang; t(key: StringKey, vars?: Readonly<Record<string, string>>): string; set(el: HTMLElement, key: StringKey, vars?: Readonly<Record<string, string>>): void }}
 */
export function createI18n(lang) {
  return {
    lang,
    t(key, vars) {
      void vars;
      return key;
    },
    set(el, key, vars) {
      void vars;
      el.textContent = key;
    },
  };
}
