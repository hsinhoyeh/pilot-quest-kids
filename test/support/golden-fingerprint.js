// golden-fingerprint.js — the pinned fingerprint of the default airplane and the default ship
// (vehicle models design, Test strategy §2). RECORDED ON COMMIT 9143a89, before the models
// refactor, by:
//
//   mkdir /tmp/pqk-9143a89 && git archive 9143a89 | tar -x -C /tmp/pqk-9143a89
//   node tools/record-golden-fingerprint.mjs /tmp/pqk-9143a89
//
// The airplane runs were recorded again for #193, when the golden pilot's landing steering
// changed: still on the 9143a89 game code, with today's test/support/golden-pilot.js copied
// over that tree's before running the tool. The ship runs did not move.
//
// The airplane runs were recorded a third time for #271, on purpose: on the ground the default
// plane now eases back to the runway direction, so its roll-out ends elsewhere. They come from
// the tree of that change (`node tools/record-golden-fingerprint.mjs .`), not from 9143a89. Only
// final pos.x, pos.z and heading moved; the award tick, final speed and final tick did not, and
// with TUNING.rolloutRateDeg set to 0 the tool printed the previous literals exactly. The ship
// runs are still the 9143a89 ones.
//
// Per run (test/support/golden-fingerprint-runs.js: mission-golden seeds 1 to 3, ship-golden
// seed 1 at each of the four ship pads): the tick of the award and the final state, with full
// precision. Literals, never recomputed: test/models-fingerprint.test.js compares today's runs
// with these exactly. Do not edit by hand; a change here is a change of the default's behaviour.

/** @type {readonly import('./golden-fingerprint-runs.js').FingerprintRun[]} */
export const GOLDEN_FINGERPRINT = [
  {"run":"airplane seed 1","awardTick":23666,"final":{"pos":{"x":-3.112946461927892,"y":0,"z":456.7789805687241},"heading":-3.1921000581764903e-24,"speed":4.996156161625954,"tick":26240}},
  {"run":"airplane seed 2","awardTick":20541,"final":{"pos":{"x":-3.098882066534295,"y":0,"z":456.84543953887766},"heading":-3.456207198408978e-23,"speed":4.996110423753056,"tick":23115}},
  {"run":"airplane seed 3","awardTick":20498,"final":{"pos":{"x":-3.1026357769084014,"y":0,"z":456.93797033946015},"heading":-1.380117736684757e-23,"speed":4.996099115207209,"tick":23072}},
  {"run":"ship sydney seed 1","awardTick":13820,"final":{"pos":{"x":-10076.40954535735,"y":-1.160614359405849,"z":-6283.341273519882},"heading":2.964831886664069,"speed":0.49998694627856866,"tick":14517}},
  {"run":"ship liberty seed 1","awardTick":9215,"final":{"pos":{"x":-10076.486605273938,"y":-0.7225644435668329,"z":-5883.361595120715},"heading":2.9253234764737535,"speed":0.49901891361665396,"tick":9913}},
  {"run":"ship bigben seed 1","awardTick":9215,"final":{"pos":{"x":-10076.486605273938,"y":-1.2699907693558639,"z":-5116.638404879282},"heading":0.21626917711606367,"speed":0.49901891361665396,"tick":9913}},
  {"run":"ship taipei101 seed 1","awardTick":13925,"final":{"pos":{"x":-10076.432220422575,"y":-1.1346672730067109,"z":-4766.636099976592},"heading":0.1795394520824303,"speed":0.4999869414143002,"tick":14622}},
];
