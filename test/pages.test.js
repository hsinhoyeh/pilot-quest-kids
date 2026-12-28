import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (/** @type {string} */ p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('index.html import map points "three" at a vendored file that exists', () => {
  const html = read('index.html');
  const m = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
  assert.ok(m, 'import map present');
  const map = JSON.parse(m[1] ?? '{}');
  assert.equal(map.imports.three, './vendor/three/three.module.min.js');
  assert.ok(existsSync(new URL('../vendor/three/three.module.min.js', import.meta.url)));
  assert.ok(existsSync(new URL('../vendor/three/LICENSE', import.meta.url)));
});

test('index.html makes no non-same-origin reference', () => {
  assert.doesNotMatch(read('index.html'), /(?:src|href)=["']?(?:https?:)?\/\//);
});

test('.nojekyll exists', () => {
  assert.ok(existsSync(new URL('../.nojekyll', import.meta.url)));
});

test('deploy.yml publishes only on push to master, after the check job, from a whitelist', () => {
  const y = read('.github/workflows/deploy.yml');
  assert.match(y, /on:\s*\n\s+push:\s*\n\s+branches: \[master\]/);
  assert.doesNotMatch(y, /pull_request/);
  assert.match(y, /needs: check/);
  assert.match(y, /cp -r index\.html/);
  assert.doesNotMatch(y, /cp -r \.\s/);
});

test('index.html loads the zhuyin stylesheet, and the file exists', () => {
  assert.match(read('index.html'), /<link rel="stylesheet" href="\.\/css\/zhuyin\.css">/);
  assert.match(read('css/zhuyin.css'), /\.zy-b/);
});

test('test.yml has an e2e job that runs every spec in e2e/ through the compose e2e service', () => {
  const y = read('.github/workflows/test.yml');
  const e2e = y.slice(y.indexOf('\n  e2e:'));
  assert.ok(y.includes('\n  e2e:'), 'an e2e job');
  assert.match(e2e, /docker compose run --rm e2e\s*\n/, 'the compose e2e service, with no spec filter');
  assert.match(read('compose.yaml'), /command: npx playwright test\n/, 'the e2e service runs every spec');
  assert.match(read('playwright.config.js'), /testDir: 'e2e'/);
});

test('deploy.yml is gated on the whole test workflow, so both the check and the e2e jobs gate it', () => {
  const y = read('.github/workflows/deploy.yml');
  assert.match(y, /check:\s*\n\s+uses: \.\/\.github\/workflows\/test\.yml/);
  assert.match(y, /needs: check/);
  assert.match(read('.github/workflows/test.yml'), /workflow_call:/);
});

test('the Playwright image in the Dockerfile matches the pinned @playwright/test', () => {
  const pinned = JSON.parse(read('package.json')).devDependencies['@playwright/test'];
  assert.match(pinned, /^\d+\.\d+\.\d+$/, 'pinned to an exact version');
  assert.match(read('Dockerfile'), new RegExp(`FROM mcr\\.microsoft\\.com/playwright:v${pinned.replace(/\./g, '\\.')}-`));
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.packages['node_modules/@playwright/test'].version, pinned, 'the lockfile resolves the same version');
});

// --- Deploy gate: no workflow construct may let a failed check or e2e still deploy (#62) -----------------
// A minimal YAML reader for the subset these workflows use (block maps, block lists, `|`/`>` scalars,
// plain scalars). No YAML dependency is installed, and a regex on the raw text cannot tell a job-level
// key from a step-level one.
/** @typedef {{ [k: string]: any }} Yaml */
/** @param {string} text @returns {Yaml} */
function parseYaml(text) {
  const lines = text.split('\n').map((raw) => {
    const t = raw.replace(/\s+$/, '');
    return { raw: t, indent: t.length - t.trimStart().length, text: t.trim() };
  });
  const at = (/** @type {number} */ i) => lines[i] ?? { raw: '', indent: -1, text: '' };
  const skip = (/** @type {number} */ i) => {
    while (i < lines.length && (at(i).text === '' || at(i).text.startsWith('#'))) i++;
    return i;
  };
  const scalar = (/** @type {string} */ s) => s.replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
  /** @returns {[any, number]} */
  function block(/** @type {number} */ i, /** @type {number} */ indent) {
    i = skip(i);
    if (at(i).text.startsWith('- ')) return list(i, at(i).indent);
    return map(i, indent);
  }
  /** @returns {[any, number]} */
  function list(/** @type {number} */ i, /** @type {number} */ indent) {
    /** @type {any[]} */ const out = [];
    for (i = skip(i); i < lines.length && at(i).indent === indent && at(i).text.startsWith('- '); i = skip(i)) {
      const rest = at(i).text.slice(2);
      if (/^[\w.-]+:(\s|$)/.test(rest)) {
        lines[i] = { raw: '', indent: indent + 2, text: rest }; // `- k: v` is a map starting two columns in
        const [v, n] = map(i, indent + 2);
        out.push(v);
        i = n;
      } else {
        out.push(scalar(rest));
        i++;
      }
    }
    return [out, i];
  }
  /** @returns {[Yaml, number]} */
  function map(/** @type {number} */ i, /** @type {number} */ indent) {
    /** @type {Yaml} */ const out = {};
    for (i = skip(i); i < lines.length && at(i).indent === indent && !at(i).text.startsWith('- '); i = skip(i)) {
      const m = at(i).text.match(/^([\w.-]+):(?:\s+(.*))?$/);
      assert.ok(m, `unparseable workflow line ${i + 1}: ${at(i).text}`);
      const key = m[1] ?? '';
      const val = (m[2] ?? '').trim();
      i++;
      if (/^[|>][+-]?$/.test(val)) {
        const body = [];
        while (i < lines.length && (at(i).text === '' || at(i).indent > indent)) body.push(at(i++).text);
        out[key] = body.join('\n');
      } else if (val !== '') {
        out[key] = scalar(val);
      } else {
        const n = skip(i);
        const nxt = at(n);
        if (n < lines.length && (nxt.indent > indent || (nxt.indent === indent && nxt.text.startsWith('- ')))) {
          const [v, after] = block(n, nxt.indent);
          out[key] = v;
          i = after;
        } else {
          out[key] = null;
        }
      }
    }
    return [out, i];
  }
  return block(0, 0)[0];
}

/** Problems that would let a job's failure be swallowed or the job be skipped (a skipped job reads as success). */
function maskingProblems(/** @type {string} */ name, /** @type {Yaml} */ job) {
  /** @type {string[]} */ const bad = [];
  if ('continue-on-error' in job && job['continue-on-error'] !== 'false') bad.push(`${name}: job-level continue-on-error`);
  if ('if' in job) bad.push(`${name}: job-level if (${job.if})`);
  for (const s of job.steps ?? []) {
    const label = `${name} step "${s.name ?? s.uses ?? s.run}"`;
    if ('continue-on-error' in s && s['continue-on-error'] !== 'false') bad.push(`${label}: continue-on-error`);
  }
  return bad;
}

test('test.yml: neither the check nor the e2e job can be made non-blocking or skipped', () => {
  const jobs = parseYaml(read('.github/workflows/test.yml')).jobs;
  assert.deepEqual(Object.keys(jobs).sort(), ['check', 'e2e'], 'the gate is exactly these two jobs');
  assert.deepEqual(maskingProblems('check', jobs.check), []);
  assert.deepEqual(maskingProblems('e2e', jobs.e2e), []);
  for (const name of ['check', 'e2e']) {
    const needle = `docker compose run --rm ${name}`;
    const step = jobs[name].steps.find((/** @type {Yaml} */ s) => String(s.run).trim() === needle);
    assert.ok(step, `${name} runs "${needle}"`);
    assert.ok(!('if' in step), `the ${name} test step is unconditional`);
  }
});

test('deploy.yml: deploy needs the test workflow call and has no if: that could run it after a failed check', () => {
  const jobs = parseYaml(read('.github/workflows/deploy.yml')).jobs;
  assert.equal(jobs.check.uses, './.github/workflows/test.yml');
  assert.ok(!('if' in jobs.check), 'the test workflow call is unconditional');
  assert.ok(!('continue-on-error' in jobs.check), 'the test workflow call is not allowed to fail softly');
  const needs = [jobs.deploy.needs].flat();
  assert.ok(needs.includes('check'), 'deploy needs check');
  assert.ok(!('if' in jobs.deploy), `deploy has no job-level if (found: ${jobs.deploy.if})`);
  assert.ok(!('continue-on-error' in jobs.deploy) || jobs.deploy['continue-on-error'] === 'false');
  for (const s of jobs.deploy.steps) assert.ok(!/always\(\)|failure\(\)|cancelled\(\)/.test(s.if ?? ''), `deploy step "${s.name ?? s.uses}" has no status-function if`);
});
