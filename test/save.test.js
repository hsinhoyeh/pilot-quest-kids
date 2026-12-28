// Persistence (design doc component 7): parseSave never throws and never drops a stamp,
// addStamp only grows the set, and the storage port backs up a corrupt save before writing
// and falls back to memory when the browser blocks storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BACKUP_KEY, BACKUP_KEYS, EMPTY_SAVE, SAVE_KEY, addStamp, mergeSaves, parseSave, serializeSave } from '../js/core/save.js';
import { createStorage, loadSave, writeSave } from '../js/app/storage.js';

/** @returns {import('../types/contracts.js').StoragePort & { readonly map: Map<string, string> }} */
function fakePort() {
  const map = new Map();
  return { map, read: (k) => map.get(k) ?? null, write: (k, v) => { map.set(k, v); return true; }, hold: () => {} };
}

/** @type {ReadonlyArray<readonly [string, string | null, { lang: string | null; stamps: string[] }, boolean]>} */
const TABLE = [
  ['null: first visit', null, { lang: null, stamps: [] }, false],
  ['empty string', '', { lang: null, stamps: [] }, false],
  ['garbage', '{garbage', { lang: null, stamps: [] }, true],
  ['not an object', '42', { lang: null, stamps: [] }, true],
  ['array', '["a"]', { lang: null, stamps: [] }, true],
  ['empty object', '{}', { lang: null, stamps: [] }, true],
  ['valid v1', '{"v":1,"lang":"en","stamps":["eiffel","fuji"]}', { lang: 'en', stamps: ['eiffel', 'fuji'] }, false],
  ['valid v1, no language yet', '{"v":1,"lang":null,"stamps":[]}', { lang: null, stamps: [] }, false],
  ['unknown stamp ids are kept', '{"v":1,"lang":"zh-tw","stamps":["eiffel","renamed-place"]}', { lang: 'zh-tw', stamps: ['eiffel', 'renamed-place'] }, false],
  ['duplicates collapse, order kept', '{"v":1,"lang":null,"stamps":["b","a","b"]}', { lang: null, stamps: ['b', 'a'] }, true],
  ['a version from the future keeps its stamps', '{"v":2,"lang":"en","stamps":["eiffel"],"extra":1}', { lang: 'en', stamps: ['eiffel'] }, true],
  ['stamps not an array', '{"v":1,"lang":"en","stamps":"eiffel"}', { lang: 'en', stamps: [] }, true],
  ['non-string stamps are dropped, strings kept', '{"v":1,"lang":null,"stamps":["eiffel",3,null,"fuji"]}', { lang: null, stamps: ['eiffel', 'fuji'] }, true],
  ['unknown language is ignored', '{"v":1,"lang":"fr","stamps":["eiffel"]}', { lang: null, stamps: ['eiffel'] }, true],
];

for (const [name, raw, want, recovered] of TABLE) {
  test(`parseSave: ${name}`, () => {
    const out = parseSave(raw);
    assert.deepEqual({ lang: out.save.lang, stamps: [...out.save.stamps] }, want);
    assert.equal(out.save.v, 1);
    assert.equal(out.recovered, recovered);
  });
}

test('parseSave never throws, whatever the input', () => {
  for (const raw of ['\u0000', '{"v":1,"stamps":{"length":3}}', '{"v":1,"stamps":[["x"]]}', 'null', 'true', '"s"', '{"__proto__":1}', ' '.repeat(10)]) {
    assert.doesNotThrow(() => parseSave(raw));
  }
});

test('addStamp: a set union, idempotent, never removes', () => {
  const a = addStamp(EMPTY_SAVE, 'eiffel');
  assert.deepEqual(a.stamps, ['eiffel']);
  assert.deepEqual(addStamp(a, 'eiffel').stamps, ['eiffel']);
  assert.deepEqual(addStamp(a, 'fuji').stamps, ['eiffel', 'fuji']);
  assert.deepEqual(EMPTY_SAVE.stamps, [], 'the empty save is not mutated');
});

test('addStamp: for any sequence the stamps only grow, and keep their first-seen order', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const ids = ['a', 'b', 'c', 'd', 'e', 'unknown-x'];
  for (let run = 0; run < 50; run++) {
    let save = EMPTY_SAVE;
    for (let i = 0; i < 30; i++) {
      const before = save.stamps;
      save = addStamp(save, ids[Math.floor(rnd() * ids.length)] ?? 'a');
      assert.deepEqual(save.stamps.slice(0, before.length), before, 'earlier stamps stay in place');
      assert.ok(save.stamps.length >= before.length);
      assert.equal(new Set(save.stamps).size, save.stamps.length, 'no duplicates');
    }
  }
});

test('mergeSaves: the union of the stamps; the newer language wins unless it is null', () => {
  const stored = { v: /** @type {const} */ (1), lang: /** @type {const} */ ('en'), stamps: ['a', 'b'] };
  const mine = { v: /** @type {const} */ (1), lang: null, stamps: ['b', 'c'] };
  assert.deepEqual(mergeSaves(stored, mine), { v: 1, lang: 'en', stamps: ['a', 'b', 'c'] });
  assert.equal(mergeSaves(stored, { ...mine, lang: 'zh-tw' }).lang, 'zh-tw');
});

test('serializeSave round-trips through parseSave without recovery', () => {
  const save = { v: /** @type {const} */ (1), lang: /** @type {const} */ ('zh-tw'), stamps: ['eiffel', 'old-id'] };
  const out = parseSave(serializeSave(save));
  assert.deepEqual(out, { save, recovered: false });
});

test('storage: a corrupt raw save is copied to pqk_save_bak before the first write', () => {
  const port = fakePort();
  port.map.set(SAVE_KEY, '{"v":1,"stamps":["eiffel"');
  const log = /** @type {string[]} */ ([]);
  const logged = { read: port.read, hold: port.hold, write: (/** @type {string} */ k, /** @type {string} */ v) => { log.push(k); return port.write(k, v); } };
  const { save, recovered } = loadSave(logged);
  assert.equal(recovered, true);
  assert.deepEqual(save.stamps, []);
  assert.equal(port.map.get(BACKUP_KEY), '{"v":1,"stamps":["eiffel"');
  assert.equal(port.map.get(SAVE_KEY), '{"v":1,"stamps":["eiffel"', 'the corrupt value is not overwritten by loading');
  writeSave(logged, addStamp(save, 'fuji'));
  assert.deepEqual(log, [BACKUP_KEY, SAVE_KEY], 'the backup lands before the save');
  assert.deepEqual(parseSave(port.map.get(SAVE_KEY) ?? null).save.stamps, ['fuji']);
  assert.equal(port.map.get(BACKUP_KEY), '{"v":1,"stamps":["eiffel"', 'the backup is still the original');
});

test('storage: a good save is not backed up, and a future-version save is', () => {
  const good = fakePort();
  good.map.set(SAVE_KEY, '{"v":1,"lang":"en","stamps":["a"]}');
  assert.equal(loadSave(good).recovered, false);
  assert.equal(good.map.has(BACKUP_KEY), false);

  const future = fakePort();
  future.map.set(SAVE_KEY, '{"v":2,"stamps":["a"]}');
  const out = loadSave(future);
  assert.deepEqual(out.save.stamps, ['a']);
  assert.equal(future.map.get(BACKUP_KEY), '{"v":2,"stamps":["a"]}');
});

/** @param {ReturnType<typeof fakePort>} port */
const backups = (port) => BACKUP_KEYS.map((k) => port.map.get(k) ?? null);

test('storage: the backups are a rolling set of 3, newest first, and the newest unreadable copy is always kept', () => {
  assert.equal(BACKUP_KEYS.length, 3);
  assert.equal(BACKUP_KEYS[0], BACKUP_KEY);
  const port = fakePort();
  port.map.set(SAVE_KEY, 'bad-1');
  loadSave(port);
  assert.deepEqual(backups(port), ['bad-1', null, null]);
  port.map.set(SAVE_KEY, 'bad-2');
  loadSave(port);
  assert.deepEqual(backups(port), ['bad-2', 'bad-1', null], 'a second corruption keeps both copies');
  port.map.set(SAVE_KEY, 'bad-3');
  loadSave(port);
  assert.deepEqual(backups(port), ['bad-3', 'bad-2', 'bad-1']);
  port.map.set(SAVE_KEY, 'bad-4');
  loadSave(port);
  assert.deepEqual(backups(port), ['bad-4', 'bad-3', 'bad-2'], 'once the ring is full the oldest goes first');
});

test('storage: loading the same unreadable value again does not push earlier backups out', () => {
  const port = fakePort();
  port.map.set(SAVE_KEY, 'bad-1');
  port.map.set(BACKUP_KEYS[1] ?? '', 'old-a');
  for (let i = 0; i < 5; i++) loadSave(port);
  assert.deepEqual(backups(port), ['bad-1', 'old-a', null], 'stored once, the older copy kept');
});

test('storage: an unreadable value is backed up even when the first slot already holds a different one', () => {
  const port = fakePort();
  port.map.set(BACKUP_KEY, 'older');
  port.map.set(SAVE_KEY, '{"v":2,"stamps":["a"]}');
  loadSave(port);
  assert.equal(port.map.get(BACKUP_KEY), '{"v":2,"stamps":["a"]}');
  assert.equal(port.map.get(BACKUP_KEYS[1] ?? ''), 'older');
});

test('storage: the backups are written oldest slot first, so a run cut short never loses a newer copy', () => {
  const port = fakePort();
  port.map.set(BACKUP_KEYS[0] ?? '', 'A');
  port.map.set(BACKUP_KEYS[1] ?? '', 'B');
  port.map.set(BACKUP_KEYS[2] ?? '', 'C');
  port.map.set(SAVE_KEY, 'D');
  /** @type {string[]} */
  const order = [];
  loadSave({ read: port.read, hold: port.hold, write: (k, v) => { order.push(k); return port.write(k, v); } });
  assert.deepEqual(order, [...BACKUP_KEYS].reverse(), 'bak3, then bak2, then bak');
});

test('storage: a write cut short after two copies leaves every kept copy on disk, and the next load keeps them', () => {
  const port = fakePort();
  port.map.set(BACKUP_KEYS[0] ?? '', 'A');
  port.map.set(BACKUP_KEYS[1] ?? '', 'B');
  port.map.set(BACKUP_KEYS[2] ?? '', 'C');
  port.map.set(SAVE_KEY, 'D');
  let writes = 0;
  loadSave({ read: port.read, hold: port.hold, write: (k, v) => { if (++writes > 2) return false; return port.write(k, v); } });
  assert.deepEqual(backups(port), ['A', 'A', 'B'], 'cut after two: a duplicate, nothing newer lost');
  loadSave(port);
  assert.deepEqual(backups(port), ['D', 'A', 'B'], 'the duplicate is collapsed, so B is not pushed out');
});

test('storage: when the backup only reached memory, the unreadable save stays on disk across a reload', () => {
  /** @type {Map<string, string>} */
  const disk = new Map([[SAVE_KEY, '{"v":1,"stamps":["eiffel"']]);
  const backing = {
    getItem: (/** @type {string} */ k) => disk.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { if (k === BACKUP_KEY) throw new Error('quota'); disk.set(k, v); },
  };
  const port = createStorage(backing);
  const { save } = loadSave(port);
  const next = writeSave(port, addStamp(save, 'fuji'));
  assert.equal(disk.get(SAVE_KEY), '{"v":1,"stamps":["eiffel"', 'the unreadable value was not overwritten');
  assert.deepEqual(loadSave(port).save, next, 'the session is served from memory');
  const reloaded = loadSave(createStorage(backing));
  assert.equal(reloaded.recovered, true, 'after a reload the original is still there to recover');
});

test('storage: the backup run stops at the first write that only reached memory, so the ring never loses more than a full rotation would drop', () => {
  // The ring is full ([A,B,C]) and only the oldest slot refuses writes. Writing on past it
  // would shift the copies down the ring ([D,A,C] on disk) and lose B after a reload.
  /** @type {Map<string, string>} */
  const disk = new Map([
    [SAVE_KEY, 'D'],
    [BACKUP_KEYS[0] ?? '', 'A'],
    [BACKUP_KEYS[1] ?? '', 'B'],
    [BACKUP_KEYS[2] ?? '', 'C'],
  ]);
  const refused = BACKUP_KEYS[2] ?? '';
  /** @type {string[]} */
  const attempts = [];
  const backing = {
    getItem: (/** @type {string} */ k) => disk.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { attempts.push(k); if (k === refused) throw new Error('quota'); disk.set(k, v); },
  };
  const port = createStorage(backing);
  loadSave(port);
  assert.deepEqual(attempts, [refused], 'the run stopped at the first refused write');
  const onDisk = BACKUP_KEYS.map((k) => disk.get(k) ?? null);
  assert.deepEqual(onDisk, ['A', 'B', 'C'], 'disk still holds every older copy');
  assert.equal(disk.get(SAVE_KEY), 'D', 'the unreadable save itself is untouched');
  const reloaded = createStorage(backing);
  loadSave(reloaded);
  assert.deepEqual(BACKUP_KEYS.map((k) => disk.get(k) ?? null), ['A', 'B', 'C'], 'still intact after a reload (B not lost)');
});

test('storage: a key whose read threw is kept in memory, so a later write cannot overwrite what was unreadable', () => {
  /** @type {string[]} */
  const disk = [];
  const port = createStorage({
    getItem: () => { throw new Error('blocked'); },
    setItem: (k) => { disk.push(k); },
  });
  const { save } = loadSave(port);
  const next = writeSave(port, addStamp(save, 'eiffel'));
  assert.deepEqual(disk, [], 'nothing was written over the unreadable key');
  assert.deepEqual(loadSave(port).save, next, 'the session still sees its own stamps');
});

test('storage: a failed read of one key does not stop writes to other keys', () => {
  /** @type {Map<string, string>} */
  const m = new Map();
  const port = createStorage({
    getItem: (k) => { if (k === SAVE_KEY) throw new Error('blocked'); return m.get(k) ?? null; },
    setItem: (k, v) => { m.set(k, v); },
  });
  assert.equal(port.read(SAVE_KEY), null);
  port.write('other', 'x');
  assert.equal(m.get('other'), 'x');
  port.write(SAVE_KEY, 'y');
  assert.equal(m.has(SAVE_KEY), false);
  assert.equal(port.read(SAVE_KEY), 'y');
});

test('storage: a write that succeeds drops the stale in-memory copy of that key', () => {
  let blocked = true;
  /** @type {Map<string, string>} */
  const m = new Map();
  const port = createStorage({
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { if (blocked) throw new Error('quota'); m.set(k, v); },
  });
  port.write('k', 'in-memory');
  blocked = false;
  port.write('k', 'on-disk');
  m.set('k', 'changed-elsewhere');
  assert.equal(port.read('k'), 'changed-elsewhere', 'reads come from storage, not a stale memory copy');
});

test('writeSave merges with what is stored, so a stale tab cannot erase a stamp', () => {
  const port = fakePort();
  port.map.set(SAVE_KEY, serializeSave({ v: 1, lang: 'en', stamps: ['eiffel', 'fuji'] }));
  const stale = { v: /** @type {const} */ (1), lang: null, stamps: ['eiffel', 'bigben'] };
  const merged = writeSave(port, stale);
  assert.deepEqual(merged.stamps, ['eiffel', 'fuji', 'bigben']);
  assert.deepEqual(parseSave(port.map.get(SAVE_KEY) ?? null).save, merged);
});

/** @param {{ getItem?: () => string | null; setItem?: () => void }} over */
const backing = (over) => ({
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  ...over,
});

test('storage that throws on read or write falls back to memory, and the game continues', () => {
  const port = createStorage(backing({}));
  assert.equal(port.read(SAVE_KEY), null);
  port.write(SAVE_KEY, 'v');
  assert.equal(port.read(SAVE_KEY), 'v', 'memory holds what was written');
  const { save } = loadSave(port);
  const next = writeSave(port, addStamp(save, 'eiffel'));
  assert.deepEqual(loadSave(port).save, next);
});

test('storage: a write that throws keeps the value in memory for later reads', () => {
  const disk = new Map();
  const port = createStorage(backing({ getItem: () => 'old', setItem: () => { throw new Error('quota'); } }));
  port.write('k', 'new');
  assert.equal(port.read('k'), 'new');
  assert.equal(disk.size, 0);
});

test('storage: with no browser storage at all it is memory', () => {
  const port = createStorage(null);
  port.write('k', 'x');
  assert.equal(port.read('k'), 'x');
});

test('storage: passes through to the real backing when it works', () => {
  const m = new Map();
  const port = createStorage({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } });
  port.write('k', 'x');
  assert.equal(m.get('k'), 'x');
  assert.equal(port.read('k'), 'x');
});

// #92: the chosen vehicle survives the passport's Back reload.
import { loadVehicle, rememberVehicle } from '../js/app/storage.js';
import { REGISTRY } from '../js/vehicles/registry.js';

test('vehicle choice: a remembered available vehicle comes back through a fresh port over the same storage', () => {
  const backing = new Map();
  const mk = () => createStorage({ getItem: (k) => backing.get(k) ?? null, setItem: (k, v) => { backing.set(k, v); } });
  assert.equal(loadVehicle(mk(), REGISTRY), undefined, 'first visit: nothing chosen');
  rememberVehicle(mk(), 'ship');
  assert.equal(loadVehicle(mk(), REGISTRY), 'ship', 'after a reload (new port) the ship is still chosen');
  rememberVehicle(mk(), 'airplane');
  assert.equal(loadVehicle(mk(), REGISTRY), 'airplane');
});

test('vehicle choice: unknown, unavailable or garbage stored values are ignored, never thrown on', () => {
  for (const raw of ['rocket', 'submarine', '', '{', '42', 'null']) {
    const port = fakePort();
    port.map.set('pqk_vehicle', raw);
    assert.equal(loadVehicle(port, REGISTRY), undefined, `stored ${JSON.stringify(raw)}`);
  }
  const port = fakePort();
  port.map.set('pqk_vehicle', 'ship');
  const noShip = REGISTRY.map((r) => (r.id === 'ship' ? { ...r, available: false } : r));
  assert.equal(loadVehicle(port, noShip), undefined, 'a vehicle that is no longer available is not restored');
});

test('vehicle choice: does not touch the stamp save', () => {
  const port = fakePort();
  rememberVehicle(port, 'ship');
  assert.equal(port.map.get('pqk_vehicle'), 'ship', 'the literal key and a raw VehicleId value');
  assert.equal(port.map.size, 1);
  assert.equal(port.map.has(SAVE_KEY), false);
});
