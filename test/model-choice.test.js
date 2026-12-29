// Vehicle models, M3 (docs/architecture/vehicle-models.md, component 4): the remembered model
// choice (loadModel / rememberModel under pqk_model_airplane and pqk_model_ship, never in the
// stamp save) and the ?model= flag table (startFlags). The registry is a fixture with a second
// available model per vehicle, written here, so this slice does not depend on the real A350-1000
// or ferry. Every expected key and id below is a literal, not read from the code under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_KEY } from '../js/core/save.js';
import { loadModel, rememberModel, loadSave, writeSave } from '../js/app/storage.js';
import { startFlags } from '../js/app/flags.js';
import { REGISTRY } from '../js/vehicles/registry.js';

/**
 * A fixture model entry: the spec fields the registry and the choice code read, and a real
 * module (never flown here). `any` because a fixture spec has no camera or feel.
 * @param {string} id @param {'airplane' | 'ship'} vehicle @param {boolean} available
 * @returns {import('../types/contracts.js').ModelEntry}
 */
function model(id, vehicle, available) {
  const real = REGISTRY.find((e) => e.id === vehicle)?.module;
  assert.ok(real);
  return /** @type {any} */ ({ spec: { id, vehicle, available, labelKey: 'appTitle', card: `assets/models/${id}.svg`, feel: {}, livery: null }, module: real });
}
/** @type {readonly import('../types/contracts.js').RegistryEntry[]} */
const FIXTURE = [
  { id: 'airplane', available: true, module: /** @type {any} */ (REGISTRY[0]?.module), models: [model('airplane', 'airplane', true), model('jet', 'airplane', true), model('hidden-jet', 'airplane', false)] },
  { id: 'ship', available: true, module: /** @type {any} */ (REGISTRY[1]?.module), models: [model('ship', 'ship', true), model('ferry-x', 'ship', true)] },
  { id: 'rocket', available: false },
];
/** Fixture ids are not real ModelIds; the cast is the test's, not the code's. @param {string} id @returns {import('../types/contracts.js').ModelId} */
const mid = (id) => /** @type {import('../types/contracts.js').ModelId} */ (id);
const PLANE = /** @type {import('../types/contracts.js').RegistryEntry} */ (FIXTURE[0]);
const SHIP = /** @type {import('../types/contracts.js').RegistryEntry} */ (FIXTURE[1]);

/** @returns {import('../types/contracts.js').StoragePort & { readonly map: Map<string, string>; writes: number; reads: number }} */
function countingPort() {
  const map = new Map();
  const port = { map, writes: 0, reads: 0, read: (/** @type {string} */ k) => { port.reads++; return map.get(k) ?? null; }, write: (/** @type {string} */ k, /** @type {string} */ v) => { port.writes++; map.set(k, v); return true; }, hold: () => {} };
  return port;
}

test('model choice: a remembered available model comes back through a fresh port, per vehicle independently', () => {
  const port = countingPort();
  rememberModel(port, 'airplane', mid('jet'));
  rememberModel(port, 'ship', mid('ferry-x'));
  assert.equal(loadModel(port, PLANE), 'jet');
  assert.equal(loadModel(port, SHIP), 'ferry-x');
  rememberModel(port, 'ship', mid('ship'));
  assert.equal(loadModel(port, PLANE), 'jet', 'the ship choice did not touch the airplane choice');
  assert.equal(loadModel(port, SHIP), 'ship');
});

test('model choice: the keys are exactly pqk_model_airplane and pqk_model_ship, holding the raw id', () => {
  const port = countingPort();
  rememberModel(port, 'airplane', mid('jet'));
  rememberModel(port, 'ship', mid('ferry-x'));
  assert.deepEqual([...port.map.entries()].sort(), [['pqk_model_airplane', 'jet'], ['pqk_model_ship', 'ferry-x']]);
});

/** @type {ReadonlyArray<readonly [string, string | null, string]>} */
const GARBAGE = [
  ['nothing stored', null, 'airplane'],
  ['empty string', '', 'airplane'],
  ['an unknown id', 'bogus', 'airplane'],
  ['an unavailable model', 'hidden-jet', 'airplane'],
  ['another vehicle\'s model', 'ferry-x', 'airplane'],
  ['JSON garbage', '{"a":1', 'airplane'],
  ['wrong case', 'JET', 'airplane'],
  ['padded id', ' jet', 'airplane'],
];
for (const [name, stored, want] of GARBAGE) {
  test(`model choice: ${name} gives the default`, () => {
    const port = countingPort();
    if (stored !== null) port.map.set('pqk_model_airplane', stored);
    assert.equal(loadModel(port, PLANE), want);
  });
}

test('model choice: a stored id that the entry offers only as unavailable is the default for the ship too', () => {
  const port = countingPort();
  port.map.set('pqk_model_ship', 'jet'); // an airplane model under the ship key
  assert.equal(loadModel(port, SHIP), 'ship');
});

test('model choice: an entry with no models list has no model', () => {
  assert.equal(loadModel(countingPort(), { id: 'rocket', available: false }), undefined);
});

test('model choice: loadModel writes nothing (an unknown stored id stays on disk) and rememberModel is one write', () => {
  const port = countingPort();
  port.map.set('pqk_model_airplane', 'bogus');
  loadModel(port, PLANE);
  assert.equal(port.writes, 0);
  assert.equal(port.map.get('pqk_model_airplane'), 'bogus');
  rememberModel(port, 'airplane', mid('jet'));
  assert.equal(port.writes, 1);
});

test('model choice: the stamp save is byte-identical before and after, and neither function reads it', () => {
  const port = countingPort();
  writeSave(port, { v: 1, lang: 'en', stamps: ['eiffel'] });
  const before = port.map.get(SAVE_KEY);
  assert.ok(before);
  const reads = /** @type {string[]} */ ([]);
  const spy = { ...port, read: (/** @type {string} */ k) => { reads.push(k); return port.read(k); }, write: port.write, hold: port.hold };
  rememberModel(spy, 'airplane', mid('jet'));
  loadModel(spy, PLANE);
  assert.equal(port.map.get(SAVE_KEY), before);
  assert.ok(!reads.includes(SAVE_KEY) && !reads.includes('pqk_save_bak'), 'never reads pqk_save or its backups');
  assert.deepEqual(loadSave(port).save, { v: 1, lang: 'en', stamps: ['eiffel'] });
  assert.ok(!before.includes('jet'), 'the choice is not inside the save');
});

// ---- the ?model= flag table ---------------------------------------------------------------

/** @type {ReadonlyArray<readonly [string, { mode: string; vehicle: string; model: string } | null]>} */
const FLAGS = [
  ['mode=mission&model=ferry-x', { mode: 'mission', vehicle: 'ship', model: 'ferry-x' }],
  ['mode=free&model=jet', { mode: 'free', vehicle: 'airplane', model: 'jet' }],
  ['model=jet&mode=free', { mode: 'free', vehicle: 'airplane', model: 'jet' }],
  ['mode=mission', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=free', { mode: 'free', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=ship', { mode: 'mission', vehicle: 'ship', model: 'ship' }],
  ['mode=mission&model=airplane', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=bogus', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=hidden-jet', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=JET', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['mode=mission&model=rocket', { mode: 'mission', vehicle: 'airplane', model: 'airplane' }],
  ['model=ferry-x', null],
  ['model=jet', null],
  ['mode=bogus&model=jet', null],
  ['mode=&model=jet', null],
  ['', null],
  ['test=1&tier=low', null],
];
for (const [query, want] of FLAGS) {
  test(`?model= flag table: ?${query || '(none)'}`, () => {
    assert.deepEqual(startFlags(new URLSearchParams(query), FIXTURE), want);
  });
}

test('?model= flag: a model of a vehicle that is not available is ignored', () => {
  const noShip = FIXTURE.map((e) => (e.id === 'ship' ? { ...e, available: false } : e));
  assert.deepEqual(startFlags(new URLSearchParams('mode=mission&model=ferry-x'), noShip), { mode: 'mission', vehicle: 'airplane', model: 'airplane' });
});

test('?model= flag: the flag reader takes no storage port, so a shared link cannot change the remembered choice', () => {
  assert.equal(startFlags.length, 2, 'startFlags(params, registry) only');
});

test('?model= flag: with the real registry the default models still resolve (mode flags unchanged)', () => {
  assert.deepEqual(startFlags(new URLSearchParams('mode=free'), REGISTRY), { mode: 'free', vehicle: 'airplane', model: 'airplane' });
  assert.deepEqual(startFlags(new URLSearchParams('mode=mission&model=ship'), REGISTRY), { mode: 'mission', vehicle: 'ship', model: 'ship' });
});
