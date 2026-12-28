// Docs vs code: the keys the README's Controls section names must do what it says in input-map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { NEUTRAL_MAP, mapInput, viewKeyDown } from '../js/core/input-map.js';

const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const section = readme.slice(readme.indexOf('\n## Controls'));

/** @param {string} key */
const press = (key) => mapInput(NEUTRAL_MAP, { keys: [key], buttons: [], slider: null }, 1).input;

test('README controls: every documented key moves the control it is documented for', () => {
  for (const k of ['ArrowUp', 'w']) assert.equal(press(k).pitch, 1, k);
  for (const k of ['ArrowDown', 's']) assert.equal(press(k).pitch, -1, k);
  for (const k of ['ArrowRight', 'd']) assert.equal(press(k).bank, 1, k);
  for (const k of ['ArrowLeft', 'a']) assert.equal(press(k).bank, -1, k);
  for (const k of ['+', '=', 'PageUp']) assert.ok(press(k).throttle > 0, k);
  assert.equal(press('f').flaps, true);
  assert.equal(press('g').gear, false);
  // The view key (#107) changes the camera only, never a control.
  for (const k of ['v', 'V']) {
    assert.equal(viewKeyDown([k]), true, k);
    assert.deepEqual(press(k), press('Shift'), `${k} moves no control`);
  }
  assert.equal(viewKeyDown(['f', 'ArrowUp']), false);
});

test('README controls: the section names those keys', () => {
  for (const name of ['`Up`', '`W`', '`Down`', '`S`', '`Left`', '`A`', '`Right`', '`D`', '`+`', '`=`', '`Page Up`', '`-`', '`Page Down`', '`F`', '`G`', '`V`']) {
    assert.ok(section.includes(name), name);
  }
});
