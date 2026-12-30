// record-fuzz-fingerprint.mjs — prints the widened fingerprint (test/support/fuzz-fingerprint.js)
// of the tree at <root>: the random-input runs and boundary probes of
// test/support/fuzz-fingerprint-runs.js, flown with that tree's own modules. Used to record the
// fixture on commit 9143a89, before the vehicle-models refactor (#187):
//
//   mkdir /tmp/pqk-9143a89 && git archive 9143a89 | tar -x -C /tmp/pqk-9143a89
//   node tools/record-fuzz-fingerprint.mjs /tmp/pqk-9143a89
//
// Numbers are printed by JSON.stringify, the shortest text that reads back as the same double.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fuzzFingerprint } from '../test/support/fuzz-fingerprint-runs.js';

const root = process.argv[2];
if (!root) {
  console.error('usage: node tools/record-fuzz-fingerprint.mjs <root of the tree to record>');
  process.exit(2);
}

/** @param {string} rel */
const load = (rel) => import(pathToFileURL(path.resolve(root, rel)).href);

const flight = await load('js/app/flight.js');
const copilot = await load('js/core/copilot.js');
const mission = await load('js/core/mission.js');
const camera = await load('js/core/camera.js');
const clock = await load('js/core/clock.js');
const airplane = await load('js/vehicles/airplane/index.js');
const ship = await load('js/vehicles/ship/index.js');
const landmarks = await load('js/world/landmarks.js');
const terrain = await load('js/world/terrain.js');

const { runs, probes } = fuzzFingerprint({
  stepFlight: flight.stepFlight,
  stepMission: flight.stepMission,
  createCopilot: copilot.createCopilot,
  createMission: mission.createMission,
  pickTarget: mission.pickTarget,
  cameraPose: camera.cameraPose,
  VIEWS: camera.VIEWS,
  DT: clock.DT,
  AIRPLANE: airplane.AIRPLANE,
  SHIP: ship.SHIP,
  ORDER: landmarks.ORDER,
  SHIP_ORDER: ship.SHIP_ORDER,
  HOME_RUNWAY_START: terrain.HOME_RUNWAY_START,
  HARBOR_SPAWN: terrain.HARBOR_SPAWN,
  WORLD: terrain.WORLD,
});
console.log('  runs: [');
for (const r of runs) console.log(`    ${JSON.stringify(r)},`);
console.log('  ],');
console.log('  probes: {');
for (const [k, v] of Object.entries(probes)) console.log(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
console.log('  },');
