// Docs vs code: the README's Develop section must name commands that exist, the Node version
// the dev image ships, and the host node_modules shadowing note (#20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const readme = read('README.md');
const section = readme.split(/^## /m).find((s) => s.startsWith('Develop\n')) ?? '';
const compose = read('compose.yaml');
const { scripts } = JSON.parse(read('package.json'));

test('README Develop: names the compose commands, for services compose.yaml defines', () => {
  const commands = /** @type {[string, string][]} */ ([['docker compose run --rm check', 'check'], ['docker compose up serve', 'serve'], ['docker compose run --rm e2e', 'e2e']]);
  for (const [command, service] of commands) {
    assert.ok(section.includes(command), command);
    assert.match(compose, new RegExp(`^  ${service}:$`, 'm'));
  }
});

test('README Develop: names the host commands, for a script package.json defines', () => {
  assert.ok(section.includes('npm ci && npm run check'));
  assert.ok(scripts.check);
});

test('README Develop: warns that a host node_modules shadows the image packages', () => {
  assert.match(section, /`node_modules`[^\n]*shadows/);
});
