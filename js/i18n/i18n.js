// i18n.js — DOM binding for the strings: t(key, vars) and set(el, key) with zhuyin
// ruby in zh-TW (the sibling's approach as ES modules).

import { EN, ZH_TW } from './strings.js';
import { annotate } from './zhuyin.js';

/** @typedef {import('../../types/contracts.js').Lang} Lang */
/** @typedef {import('../../types/contracts.js').StringKey} StringKey */
/** @typedef {Readonly<Record<string, string>>} Table */
/** @typedef {Readonly<Record<Lang, Table>>} Tables */

/** @type {Tables} */
const TABLES = { en: EN, 'zh-tw': ZH_TW };

/** The `lang` attribute each language carries, so screen readers and fonts pick the right voice. */
const HTML_LANG = /** @type {const} */ ({ en: 'en', 'zh-tw': 'zh-Hant-TW' });

/**
 * @param {Lang} lang
 * @param {Tables} [tables] the string tables; only tests pass their own
 * @returns {{ readonly lang: Lang; t(key: StringKey, vars?: Readonly<Record<string, string>>): string; set(el: HTMLElement, key: StringKey, vars?: Readonly<Record<string, string>>): void }}
 */
export function createI18n(lang, tables = TABLES) {
  /**
   * @param {StringKey} key
   * @param {Readonly<Record<string, string>>} [vars]
   * @returns {string}
   */
  const t = (key, vars = {}) => {
    const text = tables[lang][key] ?? tables.en[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (whole, name) => vars[name] ?? whole);
  };
  return {
    lang,
    t,
    set(el, key, vars) {
      el.lang = HTML_LANG[lang];
      if (lang === 'zh-tw') el.innerHTML = annotate(t(key, vars));
      else el.textContent = t(key, vars);
    },
  };
}

/**
 * The language to start in: the saved choice, else zh-TW for a Chinese browser, else English.
 * @param {Lang | null} saved
 * @param {string | undefined} browserLanguage `navigator.language`
 * @returns {Lang}
 */
export function pickLang(saved, browserLanguage) {
  if (saved !== null) return saved;
  return (browserLanguage ?? '').toLowerCase().startsWith('zh') ? 'zh-tw' : 'en';
}
