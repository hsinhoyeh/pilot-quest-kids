// record-golden-fingerprint.mjs — prints the golden fingerprint (test/support/golden-fingerprint.js)
// of the tree at <root>: the runs of test/support/golden-fingerprint-runs.js, flown with that
// tree's own modules, golden pilot and scripted child. Used once to record the fixture on
// commit 9143a89, before the vehicle-models refactor:
//
//   mkdir /tmp/pqk-9143a89 && git archive 9143a89 | tar -x -C /tmp/pqk-9143a89
//   node tools/record-golden-fingerprint.mjs /tmp/pqk-9143a89
//
// The airplane runs were recorded again on later changes; the fixture's header says which.
//
// Numbers are printed by JSON.stringify, the shortest text that reads back as the same double.

import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fingerprintRuns } from '../test/support/golden-fingerprint-runs.js';

const root = process.argv[2];
if (!root) {
  console.error('usage: node tools/record-golden-fingerprint.mjs <root of the tree to record>');
  process.exit(2);
}

/** @param {string} rel */
const load = (rel) => import(pathToFileURL(path.resolve(root, rel)).href);

const flight = await load('js/app/flight.js');
const copilot = await load('js/core/copilot.js');
const mission = await load('js/core/mission.js');
const clock = await load('js/core/clock.js');
const airplane = await load('js/vehicles/airplane/index.js');
const guidance = await load('js/vehicles/airplane/guidance.js');
const ship = await load('js/vehicles/ship/index.js');
const landmarks = await load('js/world/landmarks.js');
const terrain = await load('js/world/terrain.js');
const pilot = await load('test/support/golden-pilot.js');
const child = await load('test/support/ship-child.js');

const runs = fingerprintRuns({
  stepFlight: flight.stepFlight,
  stepMission: flight.stepMission,
  flightOver: flight.flightOver,
  createCopilot: copilot.createCopilot,
  createMission: mission.createMission,
  pickTarget: mission.pickTarget,
  missionArrow: mission.missionArrow,
  DT: clock.DT,
  AIRPLANE: airplane.AIRPLANE,
  SHIP: ship.SHIP,
  ORDER: landmarks.ORDER,
  SHIP_ORDER: ship.SHIP_ORDER,
  shipArrowTarget: ship.shipArrowTarget,
  stopSpeed: guidance.LANDING_TUNING.stopSpeed,
  HOME_RUNWAY_START: terrain.HOME_RUNWAY_START,
  HARBOR_SPAWN: terrain.HARBOR_SPAWN,
  WORLD: terrain.WORLD,
  missionPilot: pilot.missionPilot,
  scriptedChild: child.scriptedChild,
});
for (const r of runs) console.log(`  ${JSON.stringify(r)},`);
