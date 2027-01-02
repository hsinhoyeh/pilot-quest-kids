// Source scanners for the contract tests: core purity and type escape hatches.
// Plain string scanning on purpose: no parser dependency, and the rules are narrow.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Directories (and single files) that make up the pure core, relative to ROOT. */
export const CORE_DIRS = ['js/core', 'js/vehicles', 'js/world'];
export const CORE_FILES = [
  'js/i18n/strings.js', 'js/i18n/zhuyin.js',
  // The map look's pure painters (docs/architecture/map-look.md, component 4): view files
  // held to the core's rules, like tsconfig.core.json's include.
  'js/view/ground-detail.js', 'js/view/ground-paint.js',
];

/** Browser globals the pure core must never touch. */
const DOM_GLOBALS = [
  'document', 'window', 'navigator', 'localStorage', 'sessionStorage',
  'requestAnimationFrame', 'HTMLElement', 'HTMLCanvasElement', 'performance',
];

/**
 * Every `.js`/`.mjs` file under `dir` (relative to ROOT), recursively, as ROOT-relative paths.
 * @param {string} dir
 * @returns {string[]}
 */
export function listJs(dir) {
  const abs = join(ROOT, dir);
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(abs)) {
    const p = join(abs, name);
    if (statSync(p).isDirectory()) out.push(...listJs(relative(ROOT, p)));
    else if (/\.m?js$/.test(name)) out.push(relative(ROOT, p).split(sep).join('/'));
  }
  return out.sort();
}

/**
 * Every `.d.ts` file directly under `dir` (relative to ROOT).
 * @param {string} dir
 * @returns {string[]}
 */
export function listDts(dir) {
  return readdirSync(join(ROOT, dir)).filter((n) => n.endsWith('.d.ts')).map((n) => `${dir}/${n}`).sort();
}

/** @returns {string[]} ROOT-relative paths of every pure-core file. */
export function coreFiles() {
  return [...CORE_DIRS.flatMap(listJs), ...CORE_FILES].sort();
}

/**
 * Removes comments and string-literal contents so identifier scans only see code.
 * Import specifiers are extracted separately, before this runs.
 * @param {string} src
 * @returns {string}
 */
export function stripCommentsAndStrings(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""');
}

/**
 * Empties string literals and keeps comments. One pass, left to right, so a quote inside a
 * comment and a comment marker inside a string are both left alone.
 * @param {string} src
 * @returns {string}
 */
function blankStrings(src) {
  return src.replace(
    /(\/\*[\s\S]*?\*\/|\/\/.*)|(['"`])(?:\\.|(?!\2)[^\\\n])*\2/g,
    (_, comment) => comment ?? '""',
  );
}

/**
 * Module specifiers a source file imports or re-exports (static and dynamic).
 * @param {string} src
 * @returns {string[]}
 */
export function importSpecifiers(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  const re = /(?:\bimport\s*(?:[\w*{}\s,$]+\s*from\s*)?|\bexport\s*[\w*{}\s,$]+\s*from\s*|\bimport\s*\(\s*)(['"])([^'"]+)\1/g;
  /** @type {string[]} */
  const out = [];
  for (const m of code.matchAll(re)) if (m[2] !== undefined) out.push(m[2]);
  return out;
}

/**
 * Purity violations in one core file's source.
 * @param {string} file ROOT-relative path of the file
 * @param {string} src its contents
 * @param {readonly string[]} allowed ROOT-relative paths the file may import
 * @returns {string[]} human-readable violations, empty when pure
 */
export function purityViolations(file, src, allowed) {
  /** @type {string[]} */
  const out = [];
  for (const spec of importSpecifiers(src)) {
    if (!spec.startsWith('.')) {
      out.push(`${file}: imports non-relative module '${spec}'`);
      continue;
    }
    const target = relative(ROOT, resolve(ROOT, dirname(file), spec)).split(sep).join('/');
    if (!allowed.includes(target)) out.push(`${file}: imports '${spec}' outside the pure core`);
  }
  const code = stripCommentsAndStrings(src);
  for (const g of DOM_GLOBALS) {
    if (new RegExp(`(?<![\\w$.])${g}\\b`).test(code)) out.push(`${file}: uses browser global '${g}'`);
  }
  return out;
}

/** JSDoc tags whose `{…}` is a type; `{@link …}` and braces in prose are not. */
const TYPE_TAG = /@(?:param|arg|argument|returns?|type|typedef|property|prop|template|yields|throws|this|satisfies|callback|enum|extends|augments|implements)\s*\{/g;

/**
 * The type expressions of a doc comment: the balanced `{…}` after each type tag, with the
 * comment's line gutter removed (so its `*` is not read as a type) and strings blanked.
 * @param {string} doc the text between `/**` and its end
 * @returns {string[]}
 */
function typeExpressions(doc) {
  const text = doc.replace(/^[ \t]*\*/gm, '');
  /** @type {string[]} */
  const out = [];
  for (const m of text.matchAll(TYPE_TAG)) {
    const start = m.index + m[0].length;
    let depth = 1;
    let i = start;
    for (; i < text.length && depth > 0; i += 1) {
      if (text[i] === '{') depth += 1;
      else if (text[i] === '}') depth -= 1;
    }
    out.push(blankStrings(text.slice(start, depth === 0 ? i - 1 : i)));
  }
  return out;
}

/**
 * Whether a type expression says nothing about its value: `any`, `*`, a lone `?` (not the
 * nullable `?T` or an optional `a?:`), `Object` or `Array` without type arguments, `Function`.
 * @param {string} type
 * @returns {boolean}
 */
function isLoose(type) {
  return /\bany\b|\*|(?:^|[<(,|:{[])\s*\?\s*(?=$|[>),|\]}=[])|(?<![\w$.])(?:Function\b|(?:Object|Array)\b(?!\s*\.?<))/.test(type);
}

/**
 * Where the doc comments that annotate a parameter of an exported function start: directly
 * after the `(` or a `,` of its parameter list, so casts in default values and bodies don't count.
 * @param {string} code source with strings blanked
 * @returns {Set<number>}
 */
function exportedParamDocs(code) {
  // Same length as `code`, so positions carry over; brackets and `export` in comments are gone.
  const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, (c) => c.replace(/[^\n]/g, ' '));
  const docStarts = [...code.matchAll(/\/\*\*(?:(?!\*\/)[\s\S])*\*\//g)].map((m) => m.index);
  const head = /\bexport\s+(?:default\s+)?(?:(?:async\s+)?function\b[\s*]*[\w$]*\s*\(|(?:const|let|var)\s+[\w$]+\s*=\s*(?:async\s*)?(function\b[\s*]*[\w$]*\s*)?\()/g;
  /** @type {Set<number>} */
  const out = new Set();
  for (const m of bare.matchAll(head)) {
    const open = m.index + m[0].length - 1;
    /** @type {number[]} */
    const found = [];
    let depth = 0;
    let i = open;
    for (; i < bare.length; i += 1) {
      if (depth === 1 && docStarts.includes(i) && /[(,]\s*$/.test(bare.slice(open, i))) found.push(i);
      if ('([{'.includes(bare.charAt(i))) depth += 1;
      else if (')]}'.includes(bare.charAt(i))) depth -= 1;
      if (depth === 0) break;
    }
    // `export const a = (…)` is a parameter list only when an arrow or `function` says so.
    const arrow = m[0].includes('function') || /^\s*=>/.test(bare.slice(i + 1));
    if (arrow) for (const at of found) out.add(at);
  }
  return out;
}

/**
 * Type escape hatches in a JS source: @ts-nocheck, @ts-ignore, a bare @ts-expect-error
 * (no reason given), and a loose type (see `isLoose`) in the JSDoc of an exported declaration,
 * a parameter of an exported function, a typedef or a callback.
 * @param {string} file
 * @param {string} src
 * @returns {string[]}
 */
export function escapeHatches(file, src) {
  /** @type {string[]} */
  const out = [];
  if (/@ts-nocheck\b/.test(src)) out.push(`${file}: @ts-nocheck`);
  if (/@ts-ignore\b/.test(src)) out.push(`${file}: @ts-ignore`);
  for (const m of src.matchAll(/@ts-expect-error\b(.*)$/gm)) {
    const reason = (m[1] ?? '').replace(/\*\/.*$/, '').replace(/^[\s:\-—]+/, '').trim();
    if (reason.length < 3) out.push(`${file}: @ts-expect-error without a reason`);
  }
  // A doc comment ends at its first `*/`, so inline casts and the values after them are never
  // read as its text. It types an export when it sits right before `export` (comments may come
  // between), or wherever it sits when it declares a @typedef or @callback.
  const code = blankStrings(src);
  // A line comment is taken to its end, so a `/*` inside one cannot open a block comment.
  const beforeExport = /(?:\s|\/\*(?:(?!\*\/)[\s\S])*\*\/|\/\/.*(?:\n|$))*export\b/y;
  const params = exportedParamDocs(code);
  for (const m of code.matchAll(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\//g)) {
    const doc = m[1] ?? '';
    beforeExport.lastIndex = m.index + m[0].length;
    const exported = /@(?:typedef|callback)\b/.test(doc) || params.has(m.index) || beforeExport.test(code);
    if (exported && typeExpressions(doc).some(isLoose)) {
      out.push(`${file}: exported declaration typed with any, *, ?, Object, Function or a bare Array`);
    }
  }
  return out;
}

/**
 * `any` used as a type in a declaration file (comments ignored).
 * @param {string} file
 * @param {string} src
 * @returns {string[]}
 */
export function dtsAny(file, src) {
  return /\bany\b/.test(stripCommentsAndStrings(src)) ? [`${file}: uses any`] : [];
}

/**
 * @param {string} file ROOT-relative
 * @returns {string}
 */
export function read(file) {
  return readFileSync(join(ROOT, file), 'utf8');
}
