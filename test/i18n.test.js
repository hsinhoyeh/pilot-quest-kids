// i18n (design doc component 8): both languages carry the same keys, every Han character
// has a zhuyin reading, the co-pilot reads at a 6-9 year old's level, and t()/set() work.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { CHARS, PHRASES, annotate, isHan } from '../js/i18n/zhuyin.js';
import { createI18n, pickLang } from '../js/i18n/i18n.js';

/** @type {readonly string[]} */
const KEYS = Object.keys(EN);
/** @param {string} key */
const en = (key) => /** @type {Record<string, string>} */ (EN)[key] ?? '';
/** @param {string} key */
const zh = (key) => /** @type {Record<string, string>} */ (ZH_TW)[key] ?? '';

/** Landmark facts are descriptions, not instructions: the reading-level rule does not apply. */
const FACT_ALLOWLIST = new Set(KEYS.filter((k) => /^lm_.*_fact$/.test(k)));
const COPILOT = KEYS.filter((k) => k.startsWith('cp_') || k === 'bump_tryAgain');

test('both languages have the same keys', () => {
  assert.deepEqual(Object.keys(ZH_TW).sort(), [...KEYS].sort());
  for (const k of KEYS) {
    assert.ok(en(k).trim().length > 0, `en ${k} is empty`);
    assert.ok(zh(k).trim().length > 0, `zh-tw ${k} is empty`);
  }
});

test('every Chinese character in the strings has zhuyin', () => {
  const missing = new Set();
  for (const k of KEYS) for (const ch of zh(k)) if (isHan(ch) && !CHARS[ch]) missing.add(ch);
  assert.deepEqual([...missing], []);
});

test('every reading is well-formed bopomofo with at most one tone mark', () => {
  const syllable = /^˙?[ㄅ-ㄩ]+[ˊˇˋ]?$/;
  for (const [ch, reading] of Object.entries(CHARS)) assert.match(reading, syllable, `${ch} → ${reading}`);
  for (const [phrase, readings] of Object.entries(PHRASES)) {
    assert.equal(readings.length, [...phrase].length, `${phrase}: one reading per character`);
    for (const r of readings) assert.match(r, syllable, `${phrase} → ${r}`);
  }
});

test('readings of the words the game uses are the standard ones', () => {
  // Polyphones and look-alikes that earlier drafts or the sibling's table got wrong or left open.
  assert.equal(CHARS['帆'], 'ㄈㄢˊ');
  assert.equal(CHARS['著'], '˙ㄓㄜ');
  assert.equal(CHARS['了'], '˙ㄌㄜ');
  assert.equal(CHARS['的'], '˙ㄉㄜ');
  assert.equal(CHARS['行'], 'ㄒㄧㄥˊ');
  assert.equal(CHARS['長'], 'ㄔㄤˊ');
  assert.equal(CHARS['還'], 'ㄏㄞˊ');
});

test('zh-TW avoids 一 and 不, whose spoken tone depends on the next character', () => {
  for (const k of KEYS) assert.doesNotMatch(zh(k), /[一不]/, `${k}: ${zh(k)}`);
});

test('reading level: co-pilot prompts are at most 8 words in English and 12 characters in zh-TW', () => {
  for (const k of COPILOT) {
    if (FACT_ALLOWLIST.has(k)) continue;
    const words = en(k).match(/[A-Za-z0-9][A-Za-z0-9'.-]*/g) ?? [];
    assert.ok(words.length >= 1 && words.length <= 8, `en ${k}: ${words.length} words`);
    const han = [...zh(k)].filter(isHan);
    assert.ok(han.length >= 1 && han.length <= 12, `zh-tw ${k}: ${han.length} characters`);
  }
  for (const k of ['passport_empty', 'webgl_unavailable']) {
    assert.ok((en(k).match(/[A-Za-z0-9][A-Za-z0-9'.-]*/g) ?? []).length <= 8, k);
  }
});

test('every co-pilot prompt carries an icon, in both languages', () => {
  const icon = /\p{Extended_Pictographic}/u;
  for (const k of COPILOT) {
    if (k.endsWith('_hint')) continue; // hints sit under their prompt, which already has the icon
    assert.match(en(k), icon, `en ${k}`);
    assert.match(zh(k), icon, `zh-tw ${k}`);
  }
});

test('t() interpolates {vars}, and falls back to en, then to the key', () => {
  const tables = { en: { a: 'Hi {name}!', onlyEn: 'English only', both: '{x}{x}' }, 'zh-tw': { a: '嗨 {name}！', both: '{y}' } };
  const zhI = createI18n('zh-tw', /** @type {any} */ (tables));
  assert.equal(zhI.t(/** @type {any} */ ('a'), { name: '小明' }), '嗨 小明！');
  assert.equal(zhI.t(/** @type {any} */ ('onlyEn')), 'English only');
  assert.equal(zhI.t(/** @type {any} */ ('missing')), 'missing');
  assert.equal(zhI.t(/** @type {any} */ ('both'), { x: 'q' }), '{y}', 'an unfilled {var} stays visible');
  const enI = createI18n('en', /** @type {any} */ (tables));
  assert.equal(enI.t(/** @type {any} */ ('both'), { x: 'q' }), 'qq');
  assert.equal(enI.t(/** @type {any} */ ('a')), 'Hi {name}!');
});

test('t() reads the real tables', () => {
  assert.equal(createI18n('en').t('cp_gearUp'), EN.cp_gearUp);
  assert.equal(createI18n('zh-tw').t('cp_gearUp'), ZH_TW.cp_gearUp);
});

function fakeEl() {
  return { lang: '', textContent: '', innerHTML: '' };
}

test('set(): zh-TW writes zhuyin ruby over every character, English writes plain text', () => {
  const a = fakeEl();
  createI18n('zh-tw').set(/** @type {any} */ (a), 'cp_gearUp');
  assert.equal(a.lang, 'zh-Hant-TW');
  assert.match(a.innerHTML, /<span class="zy">/);
  assert.equal((a.innerHTML.match(/class="zy-c"/g) ?? []).length, [...ZH_TW.cp_gearUp].filter(isHan).length);
  assert.ok(a.innerHTML.includes('🛞'), 'the icon is kept');

  const b = fakeEl();
  createI18n('en').set(/** @type {any} */ (b), 'cp_gearUp');
  assert.equal(b.lang, 'en');
  assert.equal(b.textContent, EN.cp_gearUp);
  assert.equal(b.innerHTML, '');
});

test('set(): variables cannot inject markup in zh-TW', () => {
  const tables = { en: { a: '{v}' }, 'zh-tw': { a: '好{v}' } };
  const el = fakeEl();
  createI18n('zh-tw', /** @type {any} */ (tables)).set(/** @type {any} */ (el), /** @type {any} */ ('a'), { v: '<img src=x onerror=1>' });
  assert.doesNotMatch(el.innerHTML, /<img/);
  assert.match(el.innerHTML, /&lt;img/);
});

test('annotate: the tone mark rides beside the syllable, neutral tone on top', () => {
  assert.match(annotate('飛'), /<span class="zy-b">ㄈㄟ<\/span><\/span>/);
  assert.match(annotate('機'), /ㄐㄧ/);
  assert.match(annotate('的'), /zy-neu"><span class="zy-t">˙<\/span>/);
  assert.match(annotate('船帆'), /ㄈㄢ<\/span><span class="zy-t">ˊ/);
});

test('pickLang: the saved choice wins, then a Chinese browser, then English', () => {
  assert.equal(pickLang('en', 'zh-TW'), 'en');
  assert.equal(pickLang('zh-tw', 'en-US'), 'zh-tw');
  assert.equal(pickLang(null, 'zh-TW'), 'zh-tw');
  assert.equal(pickLang(null, 'zh-Hant'), 'zh-tw');
  assert.equal(pickLang(null, 'en-US'), 'en');
  assert.equal(pickLang(null, undefined), 'en');
});

test('vehicle wording: the passport line is vehicle-neutral and the ship card never says fly (#91)', () => {
  assert.doesNotMatch(zh('passport_empty'), /[飛開船]/);
  assert.equal(zh('passport_empty'), '🗺️ 去地標，就能蓋章！');
  for (const k of ['passport_empty', 'mission_sailTo']) {
    for (const ch of zh(k)) if (isHan(ch)) assert.ok(CHARS[ch], `${k}: ${ch} has zhuyin`);
  }
  assert.doesNotMatch(en('mission_sailTo'), /fly/i);
});

test('dashboard strings: the spoken values read as sentences in both languages', () => {
  const e = createI18n('en');
  const z = createI18n('zh-tw');
  assert.equal(e.t('dash_radar_value', { name: e.t('lm_taipei101_name'), km: '5', dir: e.t('rel_aheadRight') }), 'Taipei 101, 5 km, ahead right');
  assert.equal(z.t('dash_radar_value', { name: z.t('lm_taipei101_name'), km: '5', dir: z.t('rel_aheadRight') }), '台北101，5 公里，右前方');
  assert.equal(e.t('dash_dial_value', { value: '120', unit: e.t('unit_kmh'), zone: e.t('zone_green') }), '120 km/h, green');
  assert.equal(z.t('dash_dial_value', { value: '120', unit: z.t('unit_kmh'), zone: z.t('zone_green') }), '120 公里/小時，綠色');
});
