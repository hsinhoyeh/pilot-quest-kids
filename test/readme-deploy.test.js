// @ts-check
// README "Play online" (#30): the public address, and that a push to master deploys there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const section = read('../README.md').split(/^## /m).find((s) => s.startsWith('Play online\n')) ?? '';

test('README names the public Pages address', () => {
  assert.ok(section.includes('https://hsinhoyeh.github.io/pilot-quest-kids/'), 'the URL is in "Play online"');
});

test('README says a push to master deploys to Pages once the tests pass, as deploy.yml does', () => {
  const workflow = read('../.github/workflows/deploy.yml');
  assert.match(workflow, /push:\n\s+branches: \[master\]/);
  assert.match(workflow, /needs: check\b/);
  assert.match(section, /push to `master`[^.]*deploys[^.]*GitHub Pages/);
  assert.match(section, /only (if|after|when)[^.]*tests[^.]*pass/);
});
