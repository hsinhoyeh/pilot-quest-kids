import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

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

/** @returns {string[]} what in the page points off its own origin */
const offOrigin = (/** @type {string} */ html) => {
  // Attributes, then `from`, `import` and `import()` specifiers in an inline script.
  /** @type {string[]} */
  const found = html.match(/(?:src|href)=["']?(?:https?:)?\/\/|\b(?:from|import)\s*\(?\s*["'`](?:https?:)?\/\//gi) ?? [];
  // Every import-map address, scoped ones too, must be a relative `./` path.
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1] ?? '{}');
  for (const table of [map.imports ?? {}, ...Object.values(map.scopes ?? {})]) {
    found.push(...Object.values(table).map(String).filter((url) => !url.startsWith('./')));
  }
  return found;
};

test('index.html makes no non-same-origin reference', () => {
  assert.deepEqual(offOrigin(read('index.html')), []);
});

test('the off-origin check reports import-map values and inline module imports', () => {
  const page = (/** @type {string} */ imports, /** @type {string} */ code) =>
    `<script type="importmap">{ "imports": ${imports} }</script>\n<script type="module">${code}</script>`;
  const local = '{ "three": "./vendor/three.js" }';
  for (const url of ['https://cdn.example/x.js', 'HTTP://cdn.example/x.js', '//cdn.example/x.js']) {
    assert.notDeepEqual(offOrigin(page(`{ "three": "./vendor/three.js", "x": "${url}" }`, '')), [], `map ${url}`);
    for (const code of [`import x from '${url}';`, `import "${url}";`, `await import(\`${url}\`);`, `export * from '${url}';`]) {
      assert.notDeepEqual(offOrigin(page(local, code)), [], code);
    }
  }
  assert.notDeepEqual(offOrigin('<script type="importmap">{ "scopes": { "./js/": { "x": "https://cdn.example/x.js" } } }</script>'), []);
  assert.deepEqual(offOrigin(page(local, "import { main } from './js/app/main.js';")), []);
});

test('.nojekyll exists', () => {
  assert.ok(existsSync(new URL('../.nojekyll', import.meta.url)));
});

test('deploy.yml publishes only on push to master, after the check job, from a whitelist', () => {
  const y = read('.github/workflows/deploy.yml');
  assert.match(y, /on:\s*\n\s+push:\s*\n\s+branches: \[master\]/);
  assert.doesNotMatch(y, /pull_request/);
  assert.match(y, /needs: check/);
  assert.deepEqual(published(y), WHITELIST);
});

// The whole text of every `run` in the deploy job and what is uploaded, so an added or widened copy fails (#27).
const WHITELIST = {
  runs: [[
    'mkdir _site',
    'cp -r index.html .nojekyll vendor _site/',
    'for p in css js assets; do [ -e "$p" ] && cp -r "$p" _site/; done',
    'true',
  ].join('\n')],
  uploads: ['_site'],
};
/** @param {string} text */
function published(text) {
  /** @type {Yaml[]} */ const steps = parseYaml(text).jobs.deploy.steps;
  return {
    runs: steps.filter((s) => 'run' in s).map((s) => String(s.run).trim()),
    uploads: steps.filter((s) => String(s.uses).startsWith('actions/upload-pages-artifact@')).map((s) => s.with?.path),
  };
}

test('the whitelist pin reports a widened, added or replaced copy and another upload path', () => {
  const real = read('.github/workflows/deploy.yml');
  const line = 'cp -r index.html .nojekyll vendor _site/';
  for (const [from, to] of [
    [line, 'cp -r * _site/'],
    [line, 'cp -R . _site/'],
    [line, 'rsync -a ./ _site/'],
    [line, 'cp -r index.html .nojekyll vendor docs tools test _site/'],
    [line, `${line}\n          cp -R docs _site/`],
    ['css js assets;', 'css js assets docs;'],
    ['      - uses: actions/configure-pages', '      - run: rsync -a ./ _site/\n      - uses: actions/configure-pages'],
    ['path: _site', 'path: .'],
  ]) {
    const mutated = real.replace(String(from), () => String(to));
    assert.notEqual(mutated, real, to);
    assert.notDeepEqual(published(mutated), WHITELIST, to);
  }
});

test('index.html loads the zhuyin stylesheet, and the file exists', () => {
  assert.match(read('index.html'), /<link rel="stylesheet" href="\.\/css\/zhuyin\.css">/);
  assert.match(read('css/zhuyin.css'), /\.zy-b/);
});

// The e2e job is split into one parallel job per Playwright project (#348), so the command names its
// project; the matrix test below pins that the projects together are all of them.
const E2E_RUN = 'docker compose run --rm e2e npx playwright test --project=${{ matrix.project }}';

/** Everything that would let the split e2e job run less than the whole suite, or lose a job's results. */
function matrixProblems(/** @type {string} */ workflow, /** @type {string} */ config) {
  /** @type {string[]} */ const bad = [];
  const projects = [...config.matchAll(/\{ name: '([^']+)', use:/g)].map((m) => m[1]);
  const job = parseYaml(workflow).jobs.e2e;
  const matrix = job.strategy?.matrix;
  if (projects.length === 0) bad.push('no project read from the Playwright config');
  if (JSON.stringify(matrix) !== JSON.stringify({ project: projects })) bad.push(`the matrix is not exactly the config's projects: ${JSON.stringify(matrix)}`);
  if (job.strategy?.['fail-fast'] !== 'false') bad.push('one project failing would cancel the other');
  const runs = (job.steps ?? []).filter((/** @type {Yaml} */ s) => /playwright/.test(String(s.run))).map((/** @type {Yaml} */ s) => String(s.run).trim());
  if (JSON.stringify(runs) !== JSON.stringify([E2E_RUN])) bad.push(`the e2e test command is not "${E2E_RUN}": ${runs}`);
  const upload = (job.steps ?? []).find((/** @type {Yaml} */ s) => String(s.uses).startsWith('actions/upload-artifact@'));
  if (!String(upload?.with?.name).includes('${{ matrix.project }}')) bad.push('the two jobs would upload artifacts of the same name');
  return bad;
}

test('test.yml runs one e2e job per Playwright project, and together they are the whole suite', () => {
  assert.deepEqual(matrixProblems(read('.github/workflows/test.yml'), read('playwright.config.js')), []);
});

test('a dropped project, an excluded one, a spec filter, fail-fast or a shared artifact name is caught', () => {
  const real = read('.github/workflows/test.yml');
  const config = read('playwright.config.js');
  for (const [from, to] of [
    ['          - desktop\n', ''],
    ['        project:\n', '        exclude:\n          - project: desktop\n        project:\n'],
    ['--project=${{ matrix.project }}', '--project=${{ matrix.project }} e2e/start.spec.js'],
    ['fail-fast: false', 'fail-fast: true'],
    ['name: e2e-test-results-${{ matrix.project }}', 'name: e2e-test-results'],
  ]) {
    const mutated = real.replace(String(from), () => String(to));
    assert.notEqual(mutated, real, String(from));
    assert.notDeepEqual(matrixProblems(mutated, config), [], String(to));
  }
  const third = config.replace("{ name: 'desktop', use:", "{ name: 'phone', use: {} },\n    { name: 'desktop', use:");
  assert.notEqual(third, config);
  assert.notDeepEqual(matrixProblems(real, third), [], 'a project added to the config but not to the matrix');
});

test('test.yml has an e2e job that runs every spec in e2e/ through the compose e2e service', () => {
  const y = read('.github/workflows/test.yml');
  const e2e = y.slice(y.indexOf('\n  e2e:'));
  assert.ok(y.includes('\n  e2e:'), 'an e2e job');
  assert.ok(e2e.includes(`run: ${E2E_RUN}\n`), 'the compose e2e service, with no spec filter');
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

// --- Deploy gate (#62, #100, #121): pins the constructs listed below, not every way a workflow could deploy --------
// Pinned: (1) in test.yml, neither job has a job-level `if` or continue-on-error, no step sets continue-on-error
// or a `shell:` override, neither the workflow nor a job sets `defaults.run.shell` (a `defaults` or `defaults.run` that is not a block mapping is reported too), and each test step is unconditional;
// (2) deploy.yml has exactly the jobs `check` and `deploy`, `deploy` needs `check` and has no job-level
// `if`/continue-on-error or status-function step `if`; (3) across every .yml and .yaml file in .github/workflows, only
// the `deploy` job of deploy.yml uses actions/deploy-pages, as a job-level `uses` or a step `uses` (any letter case),
// the name appears in deploy.yml exactly once and in every other file never, deploy.yml must exist, and a file with a
// backslash escape inside a double-quoted value is rejected, as it could hide the name.
// A minimal YAML reader for the subset these workflows use (block maps, block lists, `|`/`>` scalars,
// plain scalars). It throws on any line it did not read. No YAML dependency is installed, and a regex on the raw text cannot tell a job-level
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
      const rest = at(i).text.replace(/^-\s+/, '');
      const gap = at(i).text.length - rest.length; // columns from the dash to the item's content
      if (/^[\w.-]+:(\s|$)/.test(rest)) {
        lines[i] = { raw: '', indent: indent + gap, text: rest }; // `- k: v` is a map starting `gap` columns in
        const [v, n] = map(i, indent + gap);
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
  const [doc, end] = block(0, 0);
  const rest = skip(end);
  if (rest < lines.length) throw new Error(`unparsed workflow line ${rest + 1}: ${at(rest).text}`);
  return doc;
}

const isBlockMap = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Problems with a workflow's or job's `defaults`: a `run.shell` is reported, and so is any `defaults` or `defaults.run`
 * that is not a block mapping (this reader would read a flow mapping or an alias as a string and miss a shell in it). */
function defaultsProblems(/** @type {string} */ prefix, /** @type {Yaml} */ node) {
  if (!('defaults' in node)) return [];
  if (!isBlockMap(node.defaults)) return [`${prefix} defaults is not a block mapping`];
  if (!('run' in node.defaults)) return [];
  if (!isBlockMap(node.defaults.run)) return [`${prefix} defaults.run is not a block mapping`];
  return 'shell' in node.defaults.run ? [`${prefix} defaults.run.shell (${node.defaults.run.shell})`] : [];
}

/** Problems that would let a job's failure be swallowed or the job be skipped (a skipped job reads as success). */
function maskingProblems(/** @type {string} */ name, /** @type {Yaml} */ job, /** @type {Yaml} */ workflow) {
  /** @type {string[]} */ const bad = [
    ...defaultsProblems(`${name}: workflow-level`, workflow),
    ...defaultsProblems(`${name}: job-level`, job),
  ];
  if ('continue-on-error' in job && job['continue-on-error'] !== 'false') bad.push(`${name}: job-level continue-on-error`);
  if ('if' in job) bad.push(`${name}: job-level if (${job.if})`);
  for (const s of job.steps ?? []) {
    const label = `${name} step "${s.name ?? s.uses ?? s.run}"`;
    if ('continue-on-error' in s && s['continue-on-error'] !== 'false') bad.push(`${label}: continue-on-error`);
    if ('shell' in s) bad.push(`${label}: shell override (${s.shell})`);
  }
  return bad;
}

test('test.yml: neither the check nor the e2e job can be made non-blocking or skipped', () => {
  const wf = parseYaml(read('.github/workflows/test.yml'));
  const jobs = wf.jobs;
  assert.deepEqual(Object.keys(jobs).sort(), ['check', 'e2e'], 'the gate is exactly these two jobs');
  assert.deepEqual(maskingProblems('check', jobs.check, wf), []);
  assert.deepEqual(maskingProblems('e2e', jobs.e2e, wf), []);
  for (const name of ['check', 'e2e']) {
    const needle = name === 'e2e' ? E2E_RUN : `docker compose run --rm ${name}`;
    const step = jobs[name].steps.find((/** @type {Yaml} */ s) => String(s.run).trim() === needle);
    assert.ok(step, `${name} runs "${needle}"`);
    assert.ok(!('if' in step), `the ${name} test step is unconditional`);
  }
});

/** Everything that would let deploy run after a failed check; empty when the workflow is sound. */
function deployProblems(/** @type {string} */ text) {
  /** @type {string[]} */ const bad = [];
  const jobs = parseYaml(text).jobs;
  if (JSON.stringify(Object.keys(jobs).sort()) !== '["check","deploy"]') bad.push(`deploy.yml jobs are not exactly check and deploy: ${Object.keys(jobs)}`);
  if (jobs.check?.uses !== './.github/workflows/test.yml') bad.push('check does not call the test workflow');
  if ('if' in jobs.check) bad.push('the test workflow call has an if');
  if ('continue-on-error' in jobs.check) bad.push('the test workflow call has continue-on-error');
  if (![jobs.deploy.needs].flat().includes('check')) bad.push('deploy does not need check');
  if ('if' in jobs.deploy) bad.push(`deploy has a job-level if (${jobs.deploy.if})`);
  if ('continue-on-error' in jobs.deploy && jobs.deploy['continue-on-error'] !== 'false') bad.push('deploy has continue-on-error');
  for (const s of jobs.deploy.steps) {
    if (/always\(\)|failure\(\)|cancelled\(\)/.test(s.if ?? '')) bad.push(`deploy step "${s.name ?? s.uses}" has a status-function if`);
  }
  return bad;
}

test('deploy.yml: deploy needs the test workflow call and has no if: that could run it after a failed check', () => {
  assert.deepEqual(deployProblems(read('.github/workflows/deploy.yml')), []);
});

test('the YAML reader refuses to stop partway through a file', () => {
  assert.throws(() => parseYaml('a:\n  b: 1\n   c: 2\n'), /unparsed workflow line 3/);
});

test('the YAML reader reads a list item with extra spaces after the dash and a nested mapping', () => {
  const y = parseYaml('steps:\n  -   uses: x@v1\n      with:\n        path: p\n  - run: z\n');
  assert.deepEqual(y, { steps: [{ uses: 'x@v1', with: { path: 'p' } }, { run: 'z' }] });
});

test('a deploy.yml with `-   uses:` steps and if: always() on deploy is caught, not silently half-read', () => {
  const real = read('.github/workflows/deploy.yml');
  const mutated = `${real.replace(/\n$/, '')}\n    if: always()\n`.replace(
    /      - (uses: actions\/checkout@.*)\n/,
    '      -   $1\n          with:\n            fetch-depth: 1\n',
  );
  assert.match(mutated, /- {3}uses: actions\/checkout@/);
  const found = (() => {
    try { return deployProblems(mutated); } catch (e) { return [String(e)]; }
  })();
  assert.ok(found.some((p) => /job-level if \(always\(\)\)/.test(p)), `caught: ${found.join('; ')}`);
});

const WF = '.github/workflows';
const isWorkflowFile = (/** @type {string} */ f) => /\.ya?ml$/.test(f);
/** @returns {{ [file: string]: string }} */
const workflowFiles = () =>
  Object.fromEntries(readdirSync(new URL(`../${WF}`, import.meta.url)).filter(isWorkflowFile).map((f) => [f, read(`${WF}/${f}`)]));

/** Every place, in any workflow file, that references actions/deploy-pages other than deploy.yml's `deploy` job. */
function deployPagesProblems(/** @type {{ [file: string]: string }} */ files) {
  /** @type {string[]} */ const bad = [];
  for (const [file, text] of Object.entries(files)) {
    const jobs = parseYaml(text).jobs ?? {};
    for (const [name, job] of Object.entries(/** @type {Yaml} */ (jobs))) {
      const uses = [job.uses, ...(job.steps ?? []).map((/** @type {Yaml} */ s) => s.uses)];
      if (uses.some((u) => /^actions\/deploy-pages(@|$)/i.test(String(u ?? ''))) && !(file === 'deploy.yml' && name === 'deploy')) {
        bad.push(`${file} job ${name} uses actions/deploy-pages`);
      }
    }
    // This reader cannot decode a YAML escape, so a backslash inside a double-quoted value could hide the name.
    if (/"[^"\n]*\\[^"\n]*"/.test(text)) bad.push(`${file} has a backslash escape inside a double-quoted value`);
    const mentions = text.toLowerCase().split('actions/deploy-pages').length - 1;
    if (mentions !== (file === 'deploy.yml' ? 1 : 0)) bad.push(`${file} mentions actions/deploy-pages ${mentions} time(s)`);
  }
  if (!('deploy.yml' in files)) bad.push('deploy.yml is missing');
  return bad;
}

test('only the deploy job of deploy.yml uses actions/deploy-pages, across every workflow file', () => {
  const files = workflowFiles();
  assert.ok(Object.keys(files).includes('deploy.yml') && Object.keys(files).includes('test.yml'));
  assert.deepEqual(deployPagesProblems(files), []);
});

test('a second deploy-pages user is caught: a workflow_run workflow, or an extra job in deploy.yml', () => {
  const files = workflowFiles();
  const extra = 'name: x\non:\n  workflow_run:\n    workflows: [test]\njobs:\n  d:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/deploy-pages@v4\n';
  assert.ok(deployPagesProblems({ ...files, 'pages2.yml': extra }).some((p) => /pages2\.yml job d/.test(p)));
  const real = files['deploy.yml'] ?? '';
  const job = '\n  again:\n    needs: check\n    if: always()\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/deploy-pages@v4\n';
  assert.ok(deployPagesProblems({ ...files, 'deploy.yml': real + job }).some((p) => /deploy\.yml job again/.test(p)));
  assert.ok(deployProblems(real + job).some((p) => /not exactly check and deploy/.test(p)));
});

test('an escaped or case-varied deploy-pages `uses:` in a new workflow file is caught', () => {
  const files = workflowFiles();
  const mk = (/** @type {string} */ uses) =>
    `name: x\non:\n  workflow_run:\n    workflows: [test]\njobs:\n  d:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: ${uses}\n`;
  for (const uses of ['"actions/deploy-\\x70ages@v4"', '"actions\\/deploy-pages@v4"', 'Actions/Deploy-Pages@v4']) {
    assert.notEqual(deployPagesProblems({ ...files, 'pages3.yml': mk(uses) }).length, 0, `caught: ${uses}`);
  }
});

test('a `shell: true {0}` step in the e2e job is caught', () => {
  const real = read(`${WF}/test.yml`);
  const mutated = real.replace(`        run: ${E2E_RUN}\n`, () => `        shell: true {0}\n        run: ${E2E_RUN}\n`);
  assert.notEqual(mutated, real);
  assert.ok(maskingProblems('e2e', parseYaml(mutated).jobs.e2e, parseYaml(mutated)).some((p) => /shell override/.test(p)));
});

const NAMED = (/** @type {string} */ defaults, /** @type {string} */ jobDefaults = '') =>
  `name: t\non: push\n${defaults}jobs:\n  check:\n${jobDefaults}    runs-on: ubuntu-latest\n    steps:\n      - run: docker compose run --rm check\n`;
const maskOf = (/** @type {string} */ text) => {
  const wf = parseYaml(text);
  return maskingProblems('check', wf.jobs.check, wf);
};

test('a workflow-level or job-level defaults.run.shell in test.yml is caught, a working-directory default is not', () => {
  const wfLevel = maskOf(NAMED('defaults:\n  run:\n    shell: true {0}\n'));
  assert.deepEqual(wfLevel, ['check: workflow-level defaults.run.shell (true {0})']);
  const jobLevel = maskOf(NAMED('', '    defaults:\n      run:\n        shell: true {0}\n'));
  assert.deepEqual(jobLevel, ['check: job-level defaults.run.shell (true {0})']);
  assert.deepEqual(maskOf(NAMED('defaults:\n  run:\n    working-directory: app\n')), []);
  // Flow mappings and aliases are read as strings, so they fail closed rather than hiding a shell.
  assert.deepEqual(maskOf(NAMED('defaults:\n  run: {shell: "true {0}"}\n')), ['check: workflow-level defaults.run is not a block mapping']);
  assert.deepEqual(maskOf(NAMED('defaults: {run: {shell: "true {0}"}}\n')), ['check: workflow-level defaults is not a block mapping']);
  assert.deepEqual(maskOf(NAMED('', '    defaults: {run: {shell: "true {0}"}}\n')), ['check: job-level defaults is not a block mapping']);
  assert.deepEqual(maskOf(NAMED('', '    defaults:\n      run: {shell: "true {0}"}\n')), ['check: job-level defaults.run is not a block mapping']);
  assert.deepEqual(maskOf(NAMED('env: &d {shell: "true {0}"}\ndefaults:\n  run: *d\n')), ['check: workflow-level defaults.run is not a block mapping']);
  assert.deepEqual(maskOf(NAMED('')), []);
});

const USES = (/** @type {string} */ job) => `name: x\non: push\njobs:\n${job}`;
const JOB_USES = USES('  d:\n    uses: actions/deploy-pages@v4\n');
const STEP_USES = USES('  d:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/deploy-pages@v4\n');
const NAME_IN_RUN = USES('  d:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo actions/deploy-pages\n');
const OK_DEPLOY = USES('  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/deploy-pages@v4\n');
const OK_OTHER = USES('  b:\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n');

test('deploy-pages scan, synthetic files: a job-level `uses` is reported as a use, by itself', () => {
  assert.deepEqual(deployPagesProblems({ 'deploy.yml': OK_DEPLOY, 'x.yml': JOB_USES }), [
    'x.yml job d uses actions/deploy-pages',
    'x.yml mentions actions/deploy-pages 1 time(s)',
  ]);
});

test('deploy-pages scan, synthetic files: a job named deploy outside deploy.yml is reported', () => {
  const other = USES('  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/deploy-pages@v4\n');
  const bad = deployPagesProblems({ 'deploy.yml': OK_DEPLOY, 'other.yml': other });
  assert.ok(bad.includes('other.yml job deploy uses actions/deploy-pages'), bad.join('; '));
  assert.ok(deployPagesProblems({ 'deploy.yml': OK_DEPLOY }).length === 0, 'deploy.yml alone is clean');
});

test('deploy-pages scan, synthetic files: the raw mention count is exactly one in deploy.yml and zero elsewhere', () => {
  assert.deepEqual(deployPagesProblems({ 'deploy.yml': OK_DEPLOY, 'x.yml': NAME_IN_RUN }), ['x.yml mentions actions/deploy-pages 1 time(s)']);
  assert.deepEqual(deployPagesProblems({ 'deploy.yml': `${OK_DEPLOY}# actions/DEPLOY-pages\n` }), ['deploy.yml mentions actions/deploy-pages 2 time(s)']);
  assert.deepEqual(deployPagesProblems({ 'deploy.yml': OK_OTHER }), ['deploy.yml mentions actions/deploy-pages 0 time(s)']);
  assert.deepEqual(deployPagesProblems({ 'deploy.yml': OK_DEPLOY, 'x.yml': STEP_USES }).length, 2);
});

test('deploy-pages scan, synthetic files: a missing deploy.yml is reported', () => {
  assert.deepEqual(deployPagesProblems({ 'test.yml': OK_OTHER }), ['deploy.yml is missing']);
});

test('the workflow-file filter takes .yml and .yaml and nothing else', () => {
  assert.deepEqual(['a.yml', 'b.yaml', 'c.YML', 'd.yml.bak', 'e.md', 'yaml'].filter(isWorkflowFile), ['a.yml', 'b.yaml']);
});

// A tag can be moved to other code; a commit SHA cannot (#29). Every raw line with a `uses` key must be a local `./`
// path or `owner/repo@<40-hex sha> # vX.Y.Z`, so a form this check does not read (flow mapping, quotes) fails too.
const PINNED_USES = /^\s*(?:- +)?uses: (?:\.\/\S+|[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+)\s*$/;
/** @returns {string[]} the `uses` lines that are not pinned */
const unpinnedUses = (/** @type {string} */ text) =>
  text.split('\n').filter((l) => !l.trim().startsWith('#') && /\buses["']?\s*:/.test(l) && !PINNED_USES.test(l)).map((l) => l.trim());

test('every action in every workflow is pinned to a commit SHA with its version in a comment', () => {
  for (const [file, text] of Object.entries(workflowFiles())) assert.deepEqual(unpinnedUses(text), [], file);
});

test('the pin check reports tags, branches, short SHAs, a missing version and forms it does not read', () => {
  const sha = 'a'.repeat(40);
  const bad = [
    'uses: a/b@v4',
    '- uses: a/b@main',
    `-   uses: a/b@${sha.slice(0, 7)} # v1.0.0`,
    `uses: a/b@${sha}`,
    `uses: a/b@${sha} # v4`,
    `- { uses: a/b@${sha} } # v1.0.0`,
    `uses: "a/b@v4"`,
    'uses:',
  ];
  assert.deepEqual(unpinnedUses(bad.join('\n')), bad);
  assert.deepEqual(unpinnedUses(`- uses: a/b/c@${sha} # v1.2.3\n    uses: ./.github/workflows/test.yml\n# uses: a/b@v4\n`), []);
});
