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

/**
 * Type escape hatches in a JS source: @ts-nocheck, @ts-ignore, a bare @ts-expect-error
 * (no reason given), and `any` in the JSDoc of an exported declaration, typedef or callback.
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
  for (const m of code.matchAll(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\//g)) {
    const doc = m[1] ?? '';
    beforeExport.lastIndex = m.index + m[0].length;
    const exported = /@(?:typedef|callback)\b/.test(doc) || beforeExport.test(code);
    if (exported && /\{[^}]*\bany\b[^}]*\}/.test(doc)) out.push(`${file}: exported declaration typed with any`);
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
