// Docs vs code: the keys the README's Controls section names must do what it says in input-map,
// and its URL-flag table must name exactly the query keys the code reads (#173).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { KEYS, NEUTRAL_MAP, VIEW_KEYS, mapInput, viewKeyDown } from '../js/core/input-map.js';
import { SUN_PRESETS, nextSunPreset } from '../js/world/sun.js';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
/**
 * The Controls section of a README: from its `## Controls` heading to the next `## ` heading,
 * so later sections cannot satisfy the checks.
 * @param {string} text
 * @returns {string}
 */
function controlsSection(text) {
  const start = text.indexOf('\n## Controls');
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}
const section = controlsSection(readme);

const NAMED = { Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', 'Page Up': 'PageUp', 'Page Down': 'PageDown' };
/** @param {string} token the README's backticked name for a key @returns {string} KeyboardEvent.key */
const keyOf = (token) => NAMED[/** @type {keyof typeof NAMED} */ (token)] ?? token;

/** @param {string[]} keys @param {number} [throttle] @returns {import('../types/contracts.js').ControlInput} */
const press = (keys, throttle = 0) =>
  mapInput({ ...NEUTRAL_MAP, input: { ...NEUTRAL_MAP.input, throttle } }, { keys, buttons: [], slider: null }, 1).input;

/** Keyboard-table rows as { label, tokens } (tokens: the backticked names in the keys cell, in order). */
const rows = (() => {
  const lines = section.split('\n');
  const head = lines.findIndex((l) => /^\|\s*Action\s*\|\s*Keys\s*\|/.test(l));
  assert.ok(head >= 0, 'Keyboard table found in the Controls section');
  /** @type {{ label: string, tokens: string[], idx: number[] }[]} */
  const out = [];
  for (let i = head + 2; i < lines.length && (lines[i] ?? '').startsWith('|'); i++) {
    const [label = '', keys = ''] = (lines[i] ?? '').split('|').slice(1, 3).map((c) => c.trim());
    // Groups are split at ", or "; in "`A` / `B`" the left key does the first action, the right the second.
    /** @type {string[]} */
    const tokens = [];
    /** @type {number[]} */
    const idx = [];
    for (const group of keys.split(', or ')) {
      const names = [...group.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
      const slash = group.includes(' / ');
      names.forEach((n, j) => {
        tokens.push(n);
        idx.push(slash ? j : 0);
      });
    }
    out.push({ label, tokens, idx });
  }
  return out;
})();

/** @type {{ match: RegExp, check: (token: string, key: string, second: boolean) => void }[]} */
const ACTIONS = [
  // Rows named "A / B": the left key of each `a` / `b` pair does A, the right one B.
  { match: /^Pitch up \/ down/, check: (t, k, second) => assert.equal(press([k]).pitch, second ? -1 : 1, t) },
  { match: /^Bank left \/ right/, check: (t, k, second) => assert.equal(press([k]).bank, second ? 1 : -1, t) },
  { match: /^Throttle up/, check: (t, k) => assert.ok(press([k], 0.5).throttle > 0.5, t) },
  { match: /^Throttle down/, check: (t, k) => assert.ok(press([k], 0.5).throttle < 0.5, t) },
  { match: /^Flaps/, check: (t, k) => assert.equal(press([k]).flaps, true, t) },
  { match: /^Gear/, check: (t, k) => assert.equal(press([k]).gear, false, t) },
  {
    match: /^Next camera view/,
    check: (t, k) => {
      // The view key changes the camera only, never a control (#107).
      assert.equal(viewKeyDown([k]), true, t);
      assert.deepEqual(press([k]), press(['Shift']), `${t} moves no control`);
    },
  },
];

test('README controls: every Keyboard-table row does its own action through mapInput', () => {
  assert.equal(rows.length, ACTIONS.length, 'one row per action');
  for (const { match, check } of ACTIONS) {
    const matching = rows.filter((r) => match.test(r.label));
    assert.equal(matching.length, 1, `exactly one row for ${match}`);
    const { tokens, idx } = /** @type {NonNullable<(typeof matching)[0]>} */ (matching[0]);
    assert.ok(tokens.length > 0, `${match} names keys`);
    tokens.forEach((t, i) => check(t, keyOf(t), idx[i] === 1));
  }
});

test('README controls: each row names the full set of keys for its action', () => {
  /** @param {RegExp} m */
  const tokensOf = (m) => rows.find((r) => m.test(r.label))?.tokens.slice().sort();
  assert.deepEqual(tokensOf(/^Pitch up/), ['Down', 'S', 'Up', 'W']);
  assert.deepEqual(tokensOf(/^Bank left/), ['A', 'D', 'Left', 'Right']);
  assert.deepEqual(tokensOf(/^Throttle up/), ['+', '=', 'Page Up']);
  // `_` is Shift and the minus key, which lowers the throttle too.
  assert.deepEqual(tokensOf(/^Throttle down/), ['-', 'Page Down', '_']);
  assert.deepEqual(tokensOf(/^Flaps/), ['F']);
  assert.deepEqual(tokensOf(/^Gear/), ['G']);
  assert.deepEqual(tokensOf(/^Next camera view/), ['V']);
});

/**
 * A hand-written list of KeyboardEvent.key strings to sweep: all printable ASCII (Shift gives
 * the shifted character), Space, and common named keys. The keyboard adapter (js/input/keyboard.js)
 * drops only Ctrl/Meta/Alt chords and passes every other key to the map, so no finite list covers
 * every key it could deliver; the test below therefore also requires every key the map accepts
 * (KEYS, VIEW_KEYS) to be in this list, so adding a key to the map without listing it here fails.
 * @type {string[]}
 */
const CANDIDATES = [
  ...Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCharCode(0x20 + i)),
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End',
  'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Insert', 'CapsLock',
  'Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Unidentified',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
];

/** Whether a key, pressed alone, moves any control or the camera. */
const doesSomething = (/** @type {string} */ k) =>
  viewKeyDown([k]) || JSON.stringify(press([k], 0.5)) !== JSON.stringify(press([], 0.5));

test('README controls: sweeping the listed candidate keys (and every key the map accepts must be listed), the keys that do something are exactly the table keys', () => {
  const swept = new Set(CANDIDATES.map((k) => k.toLowerCase()));
  for (const k of [...Object.values(KEYS).flat(), ...VIEW_KEYS]) assert.ok(swept.has(k), `map key ${k} is not in CANDIDATES`);
  const folded = (/** @type {string[]} */ keys) => [...new Set(keys.map((k) => k.toLowerCase()))].sort();
  const documented = folded(rows.flatMap((r) => r.tokens.map(keyOf)));
  const accepted = folded(CANDIDATES.filter(doesSomething));
  assert.deepEqual(accepted, documented, 'no undocumented key does anything, and every documented key does');
  // The README's own tokens, as literals, so a table edit alone cannot hide a key.
  assert.deepEqual(accepted, [
    '+', '-', '=', '_', 'a', 'arrowdown', 'arrowleft', 'arrowright', 'arrowup', 'd', 'f', 'g', 'pagedown', 'pageup', 's', 'v', 'w',
  ]);
});

test('README controls: the section ends at the next ## heading', () => {
  const sample = [
    '# T', '', '## Controls', '', '### Keyboard', '', '| Action | Keys |', '| --- | --- |', '| Flaps | `F` |', '',
    '## Later', '', '| Action | Keys |', '| --- | --- |', '| Gear | `Z` |', '',
  ].join('\n');
  const got = controlsSection(sample);
  assert.ok(got.includes('`F`'));
  assert.ok(!got.includes('`Z`'), 'a later section is not part of Controls');
  assert.ok(!got.includes('## Later'));
  assert.ok(section.includes('### Keyboard'), 'the real README Controls section has the Keyboard table');
});

test('README controls: the Touch list names the sun button and its presets in tap order', () => {
  const bullet = section.split('\n').find((l) => l.startsWith('- **Sun** (☀️')) ?? '';
  assert.ok(bullet, 'a Sun bullet in the Controls section');
  /** @type {string[]} */
  const order = [];
  for (let h = 0, i = 0; i < Object.keys(SUN_PRESETS).length; i++) {
    h = nextSunPreset(h);
    order.push(Object.entries(SUN_PRESETS).find(([, v]) => v === h)?.[0] ?? '');
  }
  assert.match(bullet, new RegExp(order.join(', ')));
});

/**
 * The names in the first column of the `| Flag | Effect |` table of "Skipping the start screen".
 * @param {string} text
 * @returns {string[]}
 */
function flagTable(text) {
  const lines = text.slice(text.indexOf('\n### Skipping the start screen')).split('\n');
  const head = lines.findIndex((l) => /^\|\s*Flag\s*\|\s*Effect\s*\|/.test(l));
  assert.ok(head >= 0, 'Flag table found');
  /** @type {string[]} */
  const out = [];
  for (let i = head + 2; i < lines.length && (lines[i] ?? '').startsWith('|'); i++) {
    const name = /^\|\s*`([^`]+)`\s*\|/.exec(lines[i] ?? '')?.[1];
    assert.ok(name, `flag row names its flag in backticks: ${lines[i]}`);
    out.push(name);
  }
  return out;
}

/**
 * The query keys a source file reads. The scan is textual, so it also insists the file reads the
 * query only in the shapes it understands: a new shape fails here instead of going unnoticed.
 * @param {string} source
 * @param {string} file
 * @returns {string[]}
 */
function queryKeys(source, file) {
  const built = /new URLSearchParams\([\w.]*location\.search\)/g;
  const rest = source.replace(built, 'QUERY');
  assert.doesNotMatch(rest, /location\.(search|hash|href)|new URLSearchParams/, `${file}: the address is read another way`);
  assert.doesNotMatch(rest, /(?<!const params = )QUERY(?!\.get\()/, `${file}: the query goes by a name other than params`);
  const uses = [...rest.matchAll(/(?:\bparams|QUERY)\.(\w+\b)(\(\s*'([\w-]+)'\s*\))?/g)];
  return uses.map(([use, method, , key]) => {
    assert.ok(method === 'get' && key, `${file}: ${use} is not a get of a literal key`);
    return /** @type {string} */ (key);
  });
}

const root = new URL('../', import.meta.url);
const sources = ['index.html', ...readdirSync(new URL('js/', root), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.js'))
  .map((f) => `js/${f}`)];

test('README flags: the flag table names exactly the query keys the code reads', () => {
  const read = sources.flatMap((f) => queryKeys(readFileSync(new URL(f, root), 'utf8'), f));
  assert.deepEqual(flagTable(readme).sort(), [...new Set(read)].sort());
});

test('README flags: the scan rejects a query read it cannot follow', () => {
  assert.deepEqual(queryKeys("const params = new URLSearchParams(win.location.search);\nparams.get('a');", 'x'), ['a']);
  assert.deepEqual(queryKeys("new URLSearchParams(win.location.search).get('b');", 'x'), ['b']);
  for (const source of [
    'const q = new URLSearchParams(win.location.search);',
    'params.get(name);',
    "params.has('c');",
    'win.location.hash.slice(1);',
    "new URLSearchParams(text).get('d');",
  ]) {
    assert.throws(() => queryKeys(source, 'x'), assert.AssertionError, source);
  }
});
