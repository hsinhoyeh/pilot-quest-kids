// fuzz-fingerprint.js — the widened pinned fingerprint of the default airplane and the default ship
// (#187; vehicle models design, Test strategy §2). RECORDED ON COMMIT 9143a89, before the models
// refactor, by:
//
//   mkdir /tmp/pqk-9143a89 && git archive 9143a89 | tar -x -C /tmp/pqk-9143a89
//   node tools/record-fuzz-fingerprint.mjs /tmp/pqk-9143a89
//
// Per run (test/support/fuzz-fingerprint-runs.js SCENARIOS): the step count, how many of each
// event, the SHA-256 of every step's record and the final state with every field; then where each
// probed threshold flips. Literals, never recomputed: test/models-fuzz-fingerprint.test.js compares
// today's runs with these exactly. Do not edit by hand; a change here is a change of the default's
// behaviour.
//
// Two fixes landed after 9143a89 on purpose and change the airplane's behaviour: contact over the
// sea at the drawn water (#82) and a no-checkpoint bump on or beside the runway resetting on the
// runway (#46). The scenarios were chosen to stay out of both paths; the test passing on today's
// tree is what shows each run's records equal the ones 9143a89 produced.

/** @type {{ readonly runs: readonly import('./fuzz-fingerprint-runs.js').FuzzRun[]; readonly probes: Readonly<Record<string, unknown>> }} */
export const FUZZ_FINGERPRINT = {
  runs: [
    {"run":"airplane takeoff","steps":7200,"events":{"liftoff":1,"bump:hard-landing":2},"digest":"3c289fb28b39d123742642929cdb832f4a07f97df967a35b383f9b8b7a2b5061","final":{"bank":-0.21531987030341931,"flaps":false,"gear":true,"heading":2.4776820505759236,"onGround":false,"pitch":-0.03787546368484181,"pos":{"x":-507.3556324295933,"y":568.8770856744455,"z":758.832755850264},"speed":46.304396901203454,"throttle":0.8977043812618146,"tick":7200,"vs":-1.7533812140513843}},
    {"run":"airplane hills","steps":10800,"events":{"bump:hard-landing":7},"digest":"763fb6daa613dcdfae16dbb54c6c8daef622e4e381aad4659782497acb807526","final":{"bank":0.453481651446937,"flaps":false,"gear":true,"heading":0.34033236218508794,"onGround":false,"pitch":0.06511469909386039,"pos":{"x":-6297.514218672382,"y":458.72543759796866,"z":5454.852505825123},"speed":43.540008959107,"throttle":0.606953952744116,"tick":10800,"vs":2.8330915756484307}},
    {"run":"airplane edge fast","steps":5400,"events":{},"digest":"83cb79496701667bbcaed4160ba450d66b3752c7d87c256214f6125de976b7c2","final":{"bank":0.4988003107195301,"flaps":false,"gear":false,"heading":0.5124462653367372,"onGround":false,"pitch":0.0013633471829746654,"pos":{"x":-2533.713556092133,"y":338.7874482973954,"z":6782.046502559969},"speed":88.028438388202,"throttle":0.9815693268466599,"tick":5400,"vs":0.1200132863197793}},
    {"run":"airplane edge slow","steps":5400,"events":{},"digest":"cb6118c4b17fac77f2813babb3e59b1fac401159490ef82518ccdc6e008536cb","final":{"bank":0.012277978465183427,"flaps":true,"gear":true,"heading":-1.5255949544951102,"onGround":false,"pitch":-0.03122282806962849,"pos":{"x":10911.282508446626,"y":1057.02996841216,"z":2768.7668995643626},"speed":50.71399631080567,"throttle":0.46923058785927974,"tick":5400,"vs":-1.5831771276172983}},
    {"run":"airplane ceiling","steps":5400,"events":{},"digest":"d9e0fedcbd8b60b6bcc016ddcffce5cdc71ca8ef6feb8827204f963f1dacfc04","final":{"bank":0.0013296434470727945,"flaps":false,"gear":false,"heading":0.7560494067674219,"onGround":false,"pitch":0.0044910450168805325,"pos":{"x":1782.3815763204634,"y":1499.7888398727287,"z":4979.956953216306},"speed":77.1411095518728,"throttle":0.891964928289859,"tick":5400,"vs":0.3464430310505603}},
    {"run":"airplane slow","steps":5400,"events":{},"digest":"f53aff8f184761cfa70c47354772185cb4a089822e3a191526da4e20f668a631","final":{"bank":-0.5235987755982988,"flaps":false,"gear":true,"heading":0.25477957613891167,"onGround":false,"pitch":0,"pos":{"x":-2182.8059662066316,"y":890.6854620884243,"z":-2797.149134030681},"speed":32,"throttle":0.17584581818703834,"tick":5400,"vs":0}},
    {"run":"airplane landing","steps":14400,"events":{"bump:hard-landing":15},"digest":"5da1364585bca737fe806c48cf7a88aa6e02efd0859996a008a037370f25f595","final":{"bank":-0.14615053951837353,"flaps":false,"gear":true,"heading":-0.5912441032711121,"onGround":false,"pitch":-0.00009467560413833594,"pos":{"x":-47.05318045976524,"y":154.47530645309197,"z":-3174.79687098206},"speed":45.35780128862896,"throttle":0.6327955646593103,"tick":14400,"vs":-0.004294277232972268}},
    {"run":"ship harbor","steps":18000,"events":{},"digest":"535c8a7212dc00171d7f435bb4b9ca9a5d562d02182d440e3ee019824d2d0a2f","final":{"bank":0.014380920746175054,"heading":1.9516148318499753,"onGround":true,"pitch":-0.009461828076745827,"pos":{"x":-10356.894436466331,"y":-0.7000038032856664,"z":-6609.481198447808},"rudder":0.7172859244594751,"speed":4.16306699282013,"throttle":0.19879137873593317,"tick":18000}},
    {"run":"ship edge","steps":14400,"events":{"bump:shore":1},"digest":"ee193001555f15afcc93a16276294426a54dd786235410c59ed2b7f04612c552","final":{"bank":-0.027738818631006947,"heading":-2.9212416091338755,"onGround":true,"pitch":-0.002608050691243154,"pos":{"x":10936.217717000347,"y":-1.2883545116033188,"z":1556.7575089072777},"rudder":-0.8172433012245425,"speed":11.039475958613735,"throttle":0.52879670380093,"tick":14400}},
  ],
  probes: {
    "airplane takeoff speed gauge leaves red at m/s": 20,
    "airplane gearUp done from agl m": 25,
    "airplane descend not done from agl m": 15.000000000000002,
    "airplane edge assist from z at 60 m/s": 11000.000000000002,
    "airplane edge assist from z at 135 m/s": 9888.956804313475,
    "airplane edge assist step 20° off the centre bearing": {"bank":0.005819213448673095,"flaps":false,"gear":true,"heading":2.7925744154747623,"onGround":false,"pitch":0,"pos":{"x":1.341690422524551,"y":1000,"z":11499.061074186673},"speed":59.95,"throttle":0,"tick":1,"vs":0},
    "airplane hard landing from nose-down pitch rad": 0.06133904978092825,
    "airplane cruise reset on the hills": {"bank":0,"flaps":false,"gear":true,"heading":0.7,"onGround":false,"pitch":0,"pos":{"x":-5900,"y":530.8550869935654,"z":7300},"speed":46,"throttle":0,"tick":0,"vs":0},
    "ship edge assist from x heading east": 11200.000000000002,
  },
};
