// Trademark guard (design: docs/architecture/vehicle-models.md, test strategy 7).
// No real airline, ferry or cruise-line name or logo in the shipped files, the strings or the
// mesh names; maker names only in model labels and the not-affiliated note. The denylist is a
// literal fixture (test/support/trademarks.js) that imports nothing from the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { register } from 'node:module';

import { EN, ZH_TW } from '../js/i18n/strings.js';
import { ROOT } from './support/scan.js';
import { AIRLINES, OPERATORS, ZH_NAMES, LOGO_WORDS, MAKERS, EVERYDAY_BRANDS } from './support/trademarks.js';

register('./support/three-hook.js', import.meta.url);
const THREE = await import('three');
const { VEHICLE_MODELS, vehicleModel } = await import('../js/view/vehicle-models.js');
const { AIRPLANE_SPECS } = await import('../js/vehicles/airplane/models.js');
const { SHIP_SPECS } = await import('../js/vehicles/ship/models.js');

const DENY = [...AIRLINES, ...OPERATORS, ...ZH_NAMES];

/** Text as the matcher sees it: NFKC (non-breaking and full-width forms folded), invisible characters removed. @param {string} s @returns {string} */
const norm = (s) => s.normalize('NFKC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '');
/** @param {string} s @returns {string} */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Between two words of a Latin name: any run of spaces, hyphens, underscores or dots, or nothing. */
const SEP = '[\\s\\-_.]*';
/**
 * Whole-word, case-insensitive: a Latin name is not matched inside a longer word, and its words may be
 * joined by any separator or none (EVA-Air, EVAAir). Run it on norm(text).
 * @param {string} name @returns {RegExp}
 */
const wordRe = (name) => (/[A-Za-z]/.test(name)
  ? new RegExp(`(?<![A-Za-z0-9])${name.split(/[\s-]+/).map(escapeRe).join(SEP)}(?![A-Za-z0-9])`, 'i')
  : new RegExp(escapeRe(name)));

/** A Latin logo word as a whole word (an optional plural s); a non-Latin one as is. @param {string} w @returns {RegExp} */
const logoRe = (w) => (/[A-Za-z]/.test(w) ? new RegExp(`(?<![A-Za-z])${escapeRe(w)}s?(?![A-Za-z])`) : new RegExp(escapeRe(w)));
const LOGO_RES = LOGO_WORDS.map((w) => /** @type {[string, RegExp]} */ ([w, logoRe(w)]));

/** The logo or livery words within 40 characters of a match, in lower case text. @param {string} text @param {RegExpExecArray} m @returns {string[]} */
function logoWordsNear(text, m) {
  const near = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).toLowerCase();
  return LOGO_RES.filter(([, re]) => re.test(near)).map(([w]) => w);
}

/** Every match of a name in a text. @param {string} name @param {string} text @returns {RegExpExecArray[]} */
function allMatches(name, text) {
  const re = wordRe(name);
  return [...text.matchAll(new RegExp(re.source, 'gi'))];
}

/**
 * The denylist hits in a text: every denied name, and every logo word within 40 characters of any
 * occurrence of one. An everyday-word brand (Delta, United, Swiss) is a hit only with a logo word
 * next to one of its occurrences.
 * @param {string} raw
 * @returns {string[]}
 */
function hits(raw) {
  const text = norm(raw);
  /** @type {string[]} */
  const found = [];
  const add = (/** @type {string} */ h) => { if (!found.includes(h)) found.push(h); };
  for (const name of DENY) {
    const ms = allMatches(name, text);
    if (ms.length) add(name);
    for (const m of ms) for (const w of logoWordsNear(text, m)) add(`${name} + ${w}`);
  }
  for (const name of EVERYDAY_BRANDS) {
    for (const m of allMatches(name, text)) for (const w of logoWordsNear(text, m)) add(`${name} + ${w}`);
  }
  return found;
}

/** @param {string} dir absolute @returns {string[]} every file below dir, absolute */
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** What the deploy ships (.github workflow: index.html, css, js, assets; vendor is the third-party three.js build). */
const SHIPPED = [join(ROOT, 'index.html'), ...['css', 'js', 'assets'].flatMap((d) => walk(join(ROOT, d)))];
const README = readFileSync(join(ROOT, 'README.md'), 'utf8');
const rel = (/** @type {string} */ p) => relative(ROOT, p);

/** The README section from `## name` to the next `## `. @param {string} name @returns {string} */
function readmeSection(name) {
  const start = README.indexOf(`\n## ${name}`);
  if (start < 0) return '';
  const next = README.indexOf('\n## ', start + 1);
  return README.slice(start, next === -1 ? undefined : next);
}

/** Maker names found in a README outside its `## Not affiliated` section. @param {string} readme @returns {string[]} */
function makersOutsideNote(readme) {
  const start = readme.indexOf('\n## Not affiliated');
  const next = start < 0 ? -1 : readme.indexOf('\n## ', start + 1);
  const rest = start < 0 ? readme : readme.slice(0, start) + (next < 0 ? '' : readme.slice(next));
  return MAKERS.filter((m) => wordRe(m).test(norm(rest)));
}

/** @type {[string, string][]} */
const ALL_STRINGS = [
  ...Object.entries(EN).map(([k, v]) => /** @type {[string, string]} */ ([`en.${k}`, v])),
  ...Object.entries(ZH_TW).map(([k, v]) => /** @type {[string, string]} */ ([`zh-TW.${k}`, v])),
];

test('the matcher: finds real names in any case, not look-alikes or this repo\'s own words', () => {
  assert.deepEqual(hits('Fly with EVA Air today'), ['EVA Air']);
  assert.deepEqual(hits('eva air'), ['EVA Air']);
  assert.deepEqual(hits('搭長榮去'), ['長榮']);
  assert.deepEqual(hits('The Stena Line ferry'), ['Stena']);
  assert.deepEqual(hits('the KLM logo'), ['KLM', 'KLM + logo']);
  assert.deepEqual(hits('livery of Emirates'), ['Emirates', 'Emirates + livery of']);
  // Words that contain a denied name, and the landmarks and everyday words in the game.
  for (const ok of ['Evaporate', 'Cathayan', 'banana', 'Fuji', 'Sydney', 'Eiffel', 'Taipei 101', 'delta', 'united we fly', 'a logo is a picture', '雪梨歌劇院', '富士山', 'Cloud Bunny Air', 'Bubble Ferry', 'Pumpkin Tugs']) {
    assert.deepEqual(hits(ok), [], ok);
  }
});

test('the matcher: separator, spelling and width variants of a denied name are still hits', () => {
  for (const v of ['EVA-Air', 'EVAAir', 'eva_air', 'EVA.Air', 'EVA\u00a0Air', 'EVA  Air', 'ＥＶＡ Ａｉｒ', 'E\u200bVA Air']) {
    assert.deepEqual(hits(`fly ${v} now`), ['EVA Air'], JSON.stringify(v));
  }
  assert.deepEqual(hits('Air-France'), ['Air France']);
  assert.deepEqual(hits('AirFrance'), ['Air France']);
  assert.deepEqual(hits('Delta Airlines'), ['Delta Air Lines']);
  assert.deepEqual(hits('Costa Cruises'), ['Costa Cruises']);
  assert.deepEqual(hits('Swiss Air'), ['Swiss Air']);
  // A variant is still whole-word: letters around it make it a different word.
  for (const ok of ['evaairs', 'xevaair', 'cathayan', 'swiss airship']) assert.deepEqual(hits(ok), [], ok);
});

test('the matcher: simplified Chinese, other Taiwanese carriers, container lines', () => {
  /** @type {[string, string][]} */
  const cases = [['长荣', '长荣'], ['华航', '华航'], ['国泰航空', '国泰航空'], ['立榮航空', '立榮航空'], ['華信航空', '華信航空'], ['台灣虎航', '台灣虎航'], ['台湾虎航', '台湾虎航'],
    ['Evergreen Marine', 'Evergreen Marine'], ['Yang Ming', 'Yang Ming'], ['yang-ming', 'Yang Ming'], ['COSCO', 'COSCO'], ['長榮海運', '長榮海運'], ['陽明海運', '陽明海運']];
  for (const [text, name] of cases) assert.ok(hits(`a ${text} b`).includes(name), text);
  for (const ok of ['evergreen tree', '陽明山', 'coscos']) assert.deepEqual(hits(ok), [], ok);
});

test('the matcher: a logo or livery word next to an everyday-word brand is a hit', () => {
  assert.deepEqual(hits('the Delta logo'), ['Delta + logo']);
  assert.deepEqual(hits('United livery of blue'), ['United + livery of']);
  assert.deepEqual(hits('swiss 標誌'), ['Swiss + 標誌']);
  assert.deepEqual(hits('the DELTA LOGO'), ['Delta + logo']);
  // Without a logo word the everyday word is fine, and a logo word alone is fine.
  for (const ok of ['delta', 'united we fly', 'swiss cheese', 'a logo is a picture', 'the delta of a river, and then a very long way across the whole wide world, a logo of a cat']) assert.deepEqual(hits(ok), [], ok);
});

test('the matcher: every occurrence of an everyday-word brand is checked, not the first only', () => {
  assert.deepEqual(hits('const delta = 1;\n' + 'x'.repeat(100) + '\n// paint the Delta logo here'), ['Delta + logo']);
  assert.deepEqual(hits('united we fly ' + 'y'.repeat(100) + ' the United livery of blue'), ['United + livery of']);
  // A denied name's first occurrence has no logo word but a later one does.
  assert.ok(hits('KLM is a name ' + 'z'.repeat(100) + ' the KLM logo').includes('KLM + logo'));
});

test('the matcher: every word of a multi-word name may be joined by any separator or none', () => {
  for (const v of ['Hapag-Lloyd', 'Hapag Lloyd', 'HapagLloyd', 'hapag_lloyd']) assert.deepEqual(hits(`ship of ${v}`), ['Hapag-Lloyd'], v);
  for (const [name, variants] of /** @type {[string, string[]][]} */ ([
    ['China Airlines', ['China-Airlines', 'ChinaAirlines']],
    ['Singapore Airlines', ['Singapore-Airlines', 'SingaporeAirlines']],
    ['British Airways', ['British-Airways', 'BritishAirways']],
    ['Royal Caribbean', ['Royal-Caribbean', 'RoyalCaribbean']],
    ['Brittany Ferries', ['Brittany-Ferries', 'BrittanyFerries']],
    ['Washington State Ferries', ['Washington-State-Ferries', 'WashingtonStateFerries']],
    ['Staten Island Ferry', ['Staten-Island-Ferry', 'StatenIslandFerry']],
    ['Viking Line', ['Viking-Line', 'VikingLine']],
  ])) for (const v of variants) assert.deepEqual(hits(`a ${v} b`), [name], v);
});

test('the matcher: a Latin logo word is a whole word, not a piece of another word', () => {
  for (const ok of ['united states; logout', 'swiss analogous', 'delta catalogue', 'delta biology']) assert.deepEqual(hits(ok), [], ok);
  assert.deepEqual(hits('the Delta logos'), ['Delta + logo']);
  assert.deepEqual(hits('Delta-logo'), ['Delta + logo']);
});

test('the matcher: makers include the small-plane makers, in variant spellings', () => {
  for (const m of ['Cessna', 'Piper', 'Embraer', 'Bombardier']) assert.ok(MAKERS.includes(m), m);
  assert.deepEqual(makersOutsideNote('# R\n\n## Models\n\nCessna and EMBRAER\n'), ['Cessna', 'Embraer']);
});

test('no real airline or operator name or logo in a shipped file', () => {
  assert.ok(SHIPPED.length > 20, 'the scan found the shipped files');
  for (const file of SHIPPED) assert.deepEqual(hits(readFileSync(file, 'utf8')), [], rel(file));
});

test('no real airline or operator name or logo in the README', () => {
  assert.deepEqual(hits(README), []);
});

test('no real airline or operator name or logo in a string, in either language', () => {
  assert.ok(ALL_STRINGS.length > 100);
  for (const [key, value] of ALL_STRINGS) assert.deepEqual(hits(value), [], key);
});

/** Every Object3D name and every material of a mesh. @param {import('three').Object3D} root */
function inspect(root) {
  /** @type {string[]} */
  const names = [];
  /** @type {import('three').Material[]} */
  const materials = [];
  root.traverse((o) => {
    names.push(o.name);
    const m = /** @type {import('three').Mesh} */ (o).material;
    if (m) materials.push(...(Array.isArray(m) ? m : [m]));
  });
  return { names, materials };
}

/** The ids of every model the view can draw. @returns {string[]} */
const modelIds = () => Object.keys(VEHICLE_MODELS);

test('every model in VEHICLE_MODELS is scanned: a floor on the count, and the aircraft, ship, A350, A380, propeller plane, 747, ferry, container ship, tugboat and tall ship among them', () => {
  const ids = modelIds();
  assert.ok(ids.length >= 10, `at least 10 models, got ${ids.length}`);
  for (const id of ['airplane', 'a350-1000', 'a380', 'prop', 'b747', 'ship', 'ferry', 'container', 'tug', 'tallship']) assert.ok(ids.includes(id), id);
});

test('no real name and no maker name in a mesh name of any model, and no mesh carries a texture', () => {
  for (const id of modelIds()) {
    const { names, materials } = inspect(vehicleModel(id).build());
    assert.ok(names.some((n) => n !== ''), `${id}: the mesh has named objects, so the name scan has something to read`);
    assert.ok(materials.length > 0, `${id}: the mesh has materials`);
    for (const n of names) {
      assert.deepEqual(hits(n), [], `${id}: object "${n}"`);
      for (const maker of MAKERS) assert.ok(!wordRe(maker).test(norm(n)), `${id}: object "${n}" names ${maker}`);
    }
    for (const m of materials) assert.equal(/** @type {import('three').MeshLambertMaterial} */ (m).map ?? null, null, `${id}: no texture map`);
  }
  assert.ok(THREE.Object3D, 'the real three.js ran');
});

test('the maker rule catches a maker in a mesh name, joined or in any case', () => {
  for (const n of ['Airbus', 'AirBUS', 'BOEING', 'wing-Cessna']) {
    assert.ok(MAKERS.some((m) => wordRe(m).test(norm(n))), n);
  }
  for (const ok of ['fuselage', 'wing-left', 'a350-1000', 'fin']) {
    assert.ok(!MAKERS.some((m) => wordRe(m).test(norm(ok))), ok);
  }
});

test('every livery name of every model resolves in both languages and is not on the denylist', () => {
  const liveries = [...AIRPLANE_SPECS, ...SHIP_SPECS].map((spec) => spec.livery);
  const named = liveries.filter((l) => l !== null);
  assert.ok(named.length >= 8, 'at least eight models carry a livery');
  for (const l of named) {
    const key = /** @type {keyof typeof EN} */ (l.nameKey);
    for (const [lang, table] of /** @type {[string, Record<string, string>][]} */ ([['en', EN], ['zh-TW', ZH_TW]])) {
      const value = table[key];
      assert.ok(typeof value === 'string' && value.length > 0, `${lang}.${key} exists`);
      assert.deepEqual(hits(value), [], `${lang}.${key}`);
      for (const maker of MAKERS) assert.ok(!wordRe(maker).test(norm(value)), `${lang}.${key} names ${maker}`);
    }
  }
});

test('maker names appear only in model labels and the not-affiliated note', () => {
  const allowedKey = (/** @type {string} */ k) => /^(en|zh-TW)\.(model_|about_notAffiliated$)/.test(k);
  for (const [key, value] of ALL_STRINGS) {
    if (allowedKey(key)) continue;
    for (const maker of MAKERS) assert.ok(!wordRe(maker).test(norm(value)), `${key} names ${maker}`);
  }
  // The files: the strings file only on its allowed keys' lines; no other shipped file at all.
  for (const file of SHIPPED) {
    let text = readFileSync(file, 'utf8');
    if (rel(file) === join('js', 'i18n', 'strings.js')) {
      text = text.split('\n').filter((l) => !/^\s*(model_|about_notAffiliated)/.test(l)).join('\n');
    }
    for (const maker of MAKERS) assert.ok(!wordRe(maker).test(norm(text)), `${rel(file)} names ${maker}`);
  }
  // The README: only inside the note's own section.
  assert.deepEqual(makersOutsideNote(README), [], 'README names a maker outside its "Not affiliated" section');
});

test('the README maker check: allowed only in the note section, wherever it sits; a Models or Controls section is not exempt', () => {
  const note = '\n## Not affiliated\n\nAirbus is a maker.\n';
  assert.deepEqual(makersOutsideNote(`# R\n## Controls\n\nx\n${note}`), []);
  assert.deepEqual(makersOutsideNote(`# R\n${note}\n## Controls\n\nx\n`), []);
  assert.deepEqual(makersOutsideNote(`# R\n## Controls\n\nAirbus\n${note}`), ['Airbus']);
  assert.deepEqual(makersOutsideNote(`# R\n${note}\n## Models\n\nAirbus\n`), ['Airbus']);
  assert.deepEqual(makersOutsideNote(`# R\n${note}\n## Other\n\nx\n\n## Models\n\nBoeing\n`), ['Boeing']);
  assert.deepEqual(makersOutsideNote('# R\n\n## Models\n\n空中巴士\n'), ['空中巴士']);
});

test('the README and the start-screen text carry the not-affiliated note in both languages', () => {
  const section = readmeSection('Not affiliated');
  assert.ok(section.length > 0, 'the README has a "Not affiliated" section');
  assert.ok(EN.about_notAffiliated.length > 40 && ZH_TW.about_notAffiliated.length > 15);
  assert.ok(section.includes(EN.about_notAffiliated), 'README carries the English sentence literally');
  assert.ok(section.includes(ZH_TW.about_notAffiliated), 'README carries the zh-TW sentence literally');
  for (const word of ['This game', 'not affiliated', 'aircraft maker', 'airline', 'ferry', 'shipping line', 'boat company', 'sailing ship company']) assert.ok(EN.about_notAffiliated.includes(word), word);
  // 船公司 is inside 帆船公司, so the boat companies are looked for after the list's comma ('、船公司'), which only the boat companies' own word has.
  for (const word of ['這個遊戲', '飛機廠', '航空公司', '渡輪公司', '貨運公司', '、船公司', '帆船公司']) assert.ok(ZH_TW.about_notAffiliated.includes(word), word);
});
