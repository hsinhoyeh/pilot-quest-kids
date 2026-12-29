// golden-fingerprint.js — the pinned fingerprint of the default airplane and the default ship
// (vehicle models design, Test strategy §2). RECORDED ON COMMIT 9143a89, before the models
// refactor, by:
//
//   mkdir /tmp/pqk-9143a89 && git archive 9143a89 | tar -x -C /tmp/pqk-9143a89
//   node tools/record-golden-fingerprint.mjs /tmp/pqk-9143a89
//
// Per run (test/support/golden-fingerprint-runs.js: mission-golden seeds 1 to 3, ship-golden
// seed 1 at each of the four ship pads): the tick of the award and the final state, with full
// precision. Literals, never recomputed: test/models-fingerprint.test.js compares today's runs
// with these exactly. Do not edit by hand; a change here is a change of the default's behaviour.

/** @type {readonly import('./golden-fingerprint-runs.js').FingerprintRun[]} */
export const GOLDEN_FINGERPRINT = [
  {"run":"airplane seed 1","awardTick":23667,"final":{"pos":{"x":-4.972452670886559,"y":0,"z":456.8356018121373},"heading":-0.00001632986335465225,"speed":4.996116546307787,"tick":26241}},
  {"run":"airplane seed 2","awardTick":20542,"final":{"pos":{"x":-4.670611420660325,"y":0,"z":456.9015604197563},"heading":0.0002333298305395531,"speed":4.996103342149711,"tick":23116}},
  {"run":"airplane seed 3","awardTick":20499,"final":{"pos":{"x":-4.780730426911467,"y":0,"z":456.99752107561585},"heading":0.00010996340987629152,"speed":4.996089083916838,"tick":23073}},
  {"run":"ship sydney seed 1","awardTick":13820,"final":{"pos":{"x":-10076.40954535735,"y":-1.160614359405849,"z":-6283.341273519882},"heading":2.964831886664069,"speed":0.49998694627856866,"tick":14517}},
  {"run":"ship liberty seed 1","awardTick":9215,"final":{"pos":{"x":-10076.486605273938,"y":-0.7225644435668329,"z":-5883.361595120715},"heading":2.9253234764737535,"speed":0.49901891361665396,"tick":9913}},
  {"run":"ship bigben seed 1","awardTick":9215,"final":{"pos":{"x":-10076.486605273938,"y":-1.2699907693558639,"z":-5116.638404879282},"heading":0.21626917711606367,"speed":0.49901891361665396,"tick":9913}},
  {"run":"ship taipei101 seed 1","awardTick":13925,"final":{"pos":{"x":-10076.432220422575,"y":-1.1346672730067109,"z":-4766.636099976592},"heading":0.1795394520824303,"speed":0.4999869414143002,"tick":14622}},
];
