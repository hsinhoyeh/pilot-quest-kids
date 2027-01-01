// Flight core: ground roll, liftoff, determinism, bank and the assists (level, no stall,
// ceiling, world edge) (design doc, Test strategy §2). Ground contact is in contact.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { TUNING, edgeZone } from '../js/vehicles/airplane/dynamics.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const DEG = Math.PI / 180;

/** @type {ControlInput} */
const FULL_THROTTLE = { ...NEUTRAL_INPUT, throttle: 1 };
/** @type {ControlInput} */
const FULL_THROTTLE_UP = { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 };

/**
 * Runs `n` steps with the input chosen per step, collecting every event.
 * @param {PlaneState} s
 * @param {number} n
 * @param {(i: number, s: PlaneState) => ControlInput} inputAt
 * @returns {{ state: PlaneState; events: SimEvent[] }}
 */
function run(s, n, inputAt) {
  /** @type {SimEvent[]} */
  const events = [];
  for (let i = 0; i < n; i++) {
    const out = AIRPLANE.step(s, inputAt(i, s), CTX);
    events.push(...out.events);
    s = out.state;
  }
  return { state: s, events };
}

/**
 * A plane on the home runway rolling at `speed`.
 * @param {number} speed
 * @returns {PlaneState}
 */
function rollingAt(speed) {
  return { ...AIRPLANE.spawn(HOME_RUNWAY_START), speed };
}

/**
 * @template T
 * @param {T} v
 * @returns {T}
 */
function deepFreeze(v) {
  if (v !== null && typeof v === 'object') {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

test('full throttle on the runway reaches rotate speed within 20 s, still on the ground', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  let steps = 0;
  while (s.speed < TUNING.vRotate && steps < 20 / DT) {
    const out = AIRPLANE.step(s, FULL_THROTTLE, CTX);
    assert.deepEqual(out.events, [], 'no events during the ground roll');
    s = out.state;
    steps++;
  }
  assert.ok(s.speed >= TUNING.vRotate, `reached ${s.speed.toFixed(1)} m/s in ${(steps * DT).toFixed(1)} s`);
  assert.equal(s.onGround, true, 'neutral pitch keeps the wheels on the ground');
  assert.equal(s.pos.y, WORLD.heightAt(s.pos.x, s.pos.z));
  assert.equal(s.pitch, 0, 'nose stays level on the ground');
  assert.ok(WORLD.runwayAt(s.pos.x, s.pos.z), 'rotate speed is reached on the runway');
});

test('ground roll runs along the heading', () => {
  const CASES = [
    { name: 'heading 0 rolls toward +z', heading: 0, dx: 0, dz: 1 },
    { name: 'heading 180° rolls toward -z', heading: 180 * DEG, dx: 0, dz: -1 },
  ];
  for (const c of CASES) {
    const start = AIRPLANE.spawn({ ...HOME_RUNWAY_START, heading: c.heading });
    const { state } = run(start, 300, () => FULL_THROTTLE);
    const dx = state.pos.x - start.pos.x;
    const dz = state.pos.z - start.pos.z;
    const len = Math.hypot(dx, dz);
    assert.ok(len > 10, `${c.name}: moved ${len.toFixed(1)} m`);
    assert.ok(Math.abs(dx / len - c.dx) < 1e-9 && Math.abs(dz / len - c.dz) < 1e-9, `${c.name}: (${dx}, ${dz})`);
  }
  // Across the runway the heading eases back to the runway direction (#271), so check each step:
  // the plane moves exactly along the heading it has on that step, toward +x from 90°.
  let s = AIRPLANE.spawn({ ...HOME_RUNWAY_START, heading: 90 * DEG });
  for (let i = 0; i < 300; i++) {
    const before = s.pos;
    s = AIRPLANE.step(s, FULL_THROTTLE, CTX).state;
    const dx = s.pos.x - before.x;
    const dz = s.pos.z - before.z;
    assert.ok(dx > 0, `tick ${s.tick}: toward +x`);
    assert.ok(Math.abs(Math.atan2(dx, dz) - s.heading) < 1e-6, `tick ${s.tick}: along its heading`);
  }
});

const LIFTOFF_CASES = [
  { speed: 30, pitch: 1, liftoff: false },
  { speed: 40, pitch: 0, liftoff: false },
  { speed: 40, pitch: 1, liftoff: true },
  { speed: 60, pitch: 1, liftoff: true },
];
for (const c of LIFTOFF_CASES) {
  test(`liftoff table: ${c.speed} m/s, pitch ${c.pitch ? 'up' : 'neutral'} → ${c.liftoff ? 'liftoff' : 'stays down'}`, () => {
    const out = AIRPLANE.step(rollingAt(c.speed), { ...NEUTRAL_INPUT, throttle: 1, pitch: c.pitch }, CTX);
    assert.equal(out.events.some((e) => e.type === 'liftoff'), c.liftoff);
    assert.equal(out.state.onGround, !c.liftoff);
    if (!c.liftoff) assert.equal(out.state.pitch, 0, 'nose stays level below rotate speed');
  });
}

test('throttle up and pull up: the ground falls away, with exactly one liftoff', () => {
  const { state, events } = run(AIRPLANE.spawn(HOME_RUNWAY_START), 30 / DT, () => FULL_THROTTLE_UP);
  assert.deepEqual(events, [{ type: 'liftoff' }]);
  assert.equal(state.onGround, false);
  const agl = state.pos.y - WORLD.heightAt(state.pos.x, state.pos.z);
  assert.ok(agl > 50, `${agl.toFixed(1)} m above the ground after 30 s`);
  assert.ok(state.vs > 0, 'still climbing');
});

test('liftoff happens before the end of the runway', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  for (let i = 0; i < 30 / DT && s.onGround; i++) s = AIRPLANE.step(s, FULL_THROTTLE_UP, CTX).state;
  assert.equal(s.onGround, false);
  assert.ok(WORLD.runwayAt(s.pos.x, s.pos.z), `lifted off over the runway at z=${s.pos.z.toFixed(0)}`);
});

test('pitch is limited to ±15° in the air', () => {
  const up = run(AIRPLANE.spawn(HOME_RUNWAY_START), 30 / DT, () => FULL_THROTTLE_UP).state;
  assert.ok(Math.abs(up.pitch - TUNING.maxPitchDeg * DEG) < 1e-12, `nose up holds at ${up.pitch / DEG}°`);
  const down = run(up, 3 / DT, () => ({ ...FULL_THROTTLE, pitch: -1 })).state;
  assert.ok(down.pitch >= -TUNING.maxPitchDeg * DEG - 1e-12, `nose down holds at ${down.pitch / DEG}°`);
});

test('the plane never goes below the ground', () => {
  const up = run(AIRPLANE.spawn(HOME_RUNWAY_START), 15 / DT, () => FULL_THROTTLE_UP).state;
  run(up, 60 / DT, (_i, s) => {
    assert.ok(s.pos.y >= WORLD.heightAt(s.pos.x, s.pos.z), `y=${s.pos.y} at tick ${s.tick}`);
    return { ...FULL_THROTTLE, pitch: -1 };
  });
});

test('step does not mutate its arguments', () => {
  const s = deepFreeze(rollingAt(45));
  const input = deepFreeze({ ...FULL_THROTTLE_UP });
  const ctx = deepFreeze({ world: WORLD, dt: DT });
  const before = JSON.stringify({ s, input });
  const out = AIRPLANE.step(s, input, ctx);
  assert.notEqual(out.state, s, 'returns a new state');
  assert.equal(JSON.stringify({ s, input }), before);
});

/**
 * A seeded input stream: a new throttle and pitch every second, biased toward flying.
 * @param {number} seed
 * @returns {(i: number) => ControlInput}
 */
function seededPilot(seed) {
  const rand = rng(seed);
  /** @type {ControlInput} */
  let current = NEUTRAL_INPUT;
  return (i) => {
    if (i % 60 === 0) {
      current = { ...NEUTRAL_INPUT, throttle: 0.4 + 0.6 * rand(), pitch: 2 * rand() - 0.8 };
    }
    return current;
  };
}

test('deterministic: the same seeded input stream gives identical state after 36,000 steps', () => {
  const a = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(7));
  const b = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(7));
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.events, a.events);
  assert.equal(a.state.tick, 36000);
  assert.ok(a.events.some((e) => e.type === 'liftoff'), 'the stream actually flies');
  for (const [k, v] of Object.entries(a.state.pos)) assert.ok(Number.isFinite(v), `pos.${k} is finite`);
  const c = run(AIRPLANE.spawn(HOME_RUNWAY_START), 36000, seededPilot(8));
  assert.notDeepEqual(c.state, a.state, 'a different seed gives a different flight');
});

/**
 * An airborne plane, level unless told otherwise.
 * @param {Partial<PlaneState>} over
 * @returns {PlaneState}
 */
function flying(over) {
  return { ...AIRPLANE.spawn({ pos: { x: 0, y: 800, z: 0 }, heading: 0, airborne: true, speed: 60 }), ...over };
}

const LEVEL_CASES = [
  { name: 'pitch +15°', over: { pitch: 15 * DEG } },
  { name: 'pitch -15°', over: { pitch: -15 * DEG } },
  { name: 'bank +30°', over: { bank: 30 * DEG } },
  { name: 'bank -30°', over: { bank: -30 * DEG } },
  { name: 'pitch +15° and bank -30°', over: { pitch: 15 * DEG, bank: -30 * DEG } },
];
for (const c of LEVEL_CASES) {
  test(`releasing the controls levels the plane within 3 s: ${c.name}`, () => {
    const { state, events } = run(flying(c.over), 3 / DT, () => ({ ...NEUTRAL_INPUT, throttle: 0.6 }));
    assert.deepEqual(events, []);
    assert.ok(Math.abs(state.pitch) < 1 * DEG, `pitch ${(state.pitch / DEG).toFixed(2)}° after 3 s`);
    assert.ok(Math.abs(state.bank) < 1 * DEG, `bank ${(state.bank / DEG).toFixed(2)}° after 3 s`);
  });
}

test('level assist waits for the release: a held input keeps its attitude', () => {
  const held = run(flying({ bank: 20 * DEG, pitch: 5 * DEG }), 60, () => ({ ...NEUTRAL_INPUT, throttle: 0.6, pitch: 1, bank: 1 })).state;
  assert.ok(held.bank > 20 * DEG && held.pitch > 5 * DEG, `bank ${held.bank / DEG}°, pitch ${held.pitch / DEG}°`);
});

test('no stall: idle throttle and full nose-up for 60 s keeps speed >= vMinAir and lowers the nose', () => {
  const IDLE_UP = { ...NEUTRAL_INPUT, throttle: 0, pitch: 1 };
  let s = flying({ pos: { x: 0, y: 1000, z: 0 }, speed: 60, pitch: 15 * DEG });
  let minSpeed = Infinity;
  for (let i = 0; i < 60 / DT; i++) {
    s = AIRPLANE.step(s, IDLE_UP, CTX).state;
    minSpeed = Math.min(minSpeed, s.speed);
  }
  assert.equal(s.onGround, false);
  assert.ok(minSpeed >= TUNING.vMinAir, `lowest speed ${minSpeed.toFixed(2)} m/s`);
  assert.ok(s.pitch <= 0.5 * DEG, `the nose came down to ${(s.pitch / DEG).toFixed(2)}° though the stick is held up`);
});

test('no stall: the repro from #10 (20 s full throttle nose-up, then 60 s idle nose-up) never drops below vMinAir', () => {
  const climb = run(AIRPLANE.spawn(HOME_RUNWAY_START), 20 / DT, () => FULL_THROTTLE_UP).state;
  assert.equal(climb.onGround, false);
  let s = climb;
  for (let i = 0; i < 60 / DT; i++) {
    s = AIRPLANE.step(s, { ...NEUTRAL_INPUT, pitch: 1 }, CTX).state;
    if (!s.onGround) assert.ok(s.speed >= TUNING.vMinAir, `${s.speed} m/s at tick ${s.tick}`);
  }
  assert.ok(s.speed >= TUNING.vMinAir, `ended at ${s.speed.toFixed(2)} m/s`);
});

test('no stall: pushing the nose down at the floor still speeds the plane up', () => {
  const slow = flying({ speed: TUNING.vMinAir, throttle: 0 });
  const after = run(slow, 3 / DT, () => ({ ...NEUTRAL_INPUT, pitch: -1 })).state;
  assert.ok(after.speed > TUNING.vMinAir + 1, `${after.speed.toFixed(1)} m/s`);
});

test('bank turns the heading the same way, and the turn rate grows with bank', () => {
  const CASES = [
    { name: 'right bank turns right', input: 1, sign: 1 },
    { name: 'left bank turns left', input: -1, sign: -1 },
  ];
  for (const c of CASES) {
    const s = run(flying({}), 2 / DT, () => ({ ...NEUTRAL_INPUT, throttle: 0.6, bank: c.input })).state;
    assert.ok(Math.sign(s.heading) === c.sign && Math.abs(s.heading) > 1 * DEG, `${c.name}: heading ${(s.heading / DEG).toFixed(1)}°`);
    assert.ok(Math.abs(s.bank) <= TUNING.maxBankDeg * DEG + 1e-12, `${c.name}: bank within ±30°`);
  }
  /** @param {number} deg */
  const turnRate = (deg) => AIRPLANE.step(flying({ bank: deg * DEG }), { ...NEUTRAL_INPUT, throttle: 0.6, bank: 1 }, CTX).state.heading / DT;
  const [r5 = 0, r15 = 0, r30 = 0] = [5, 15, 30].map(turnRate);
  const rates = [r5, r15, r30];
  assert.ok(r5 > 0 && r5 < r15 && r15 < r30, `rates ${rates.map((r) => (r / DEG).toFixed(2)).join(' < ')} °/s`);
});

test('bank is limited to ±30° and does nothing on the ground', () => {
  const right = run(flying({}), 5 / DT, () => ({ ...NEUTRAL_INPUT, throttle: 0.6, bank: 1 })).state;
  assert.ok(Math.abs(right.bank - TUNING.maxBankDeg * DEG) < 1e-12, `${right.bank / DEG}°`);
  const rolling = run(rollingAt(20), 60, () => ({ ...NEUTRAL_INPUT, throttle: 0.5, bank: 1 })).state;
  assert.equal(rolling.bank, 0);
  assert.equal(rolling.heading, HOME_RUNWAY_START.heading);
});

test('heading stays in (-π, π] through full circles', () => {
  const s = run(flying({}), 120 / DT, () => ({ ...NEUTRAL_INPUT, throttle: 0.6, bank: 1 })).state;
  assert.ok(s.heading > -Math.PI && s.heading <= Math.PI, `${s.heading}`);
});

const EDGE = WORLD.halfSize - TUNING.edgeMargin;
const EDGE_CASES = [
  { name: 'east at cruise', pos: { x: EDGE, z: 0 }, heading: 90 * DEG, throttle: 0.6 },
  { name: 'east at full throttle', pos: { x: EDGE, z: 0 }, heading: 90 * DEG, throttle: 1 },
  { name: 'west at full throttle', pos: { x: -EDGE, z: 2000 }, heading: -90 * DEG, throttle: 1 },
  { name: 'north at full throttle', pos: { x: -3000, z: EDGE }, heading: 0, throttle: 1 },
  { name: 'south at full throttle', pos: { x: 0, z: -EDGE }, heading: 180 * DEG, throttle: 1 },
  { name: 'into the north-east corner', pos: { x: EDGE, z: EDGE }, heading: 45 * DEG, throttle: 1 },
  { name: 'skimming the edge north', pos: { x: EDGE + 500, z: 0 }, heading: 0, throttle: 1 },
];
for (const c of EDGE_CASES) {
  test(`world edge: holding a heading outward turns the plane back inside the bounds, with no event: ${c.name}`, () => {
    let s = flying({ pos: { x: c.pos.x, y: 800, z: c.pos.z }, heading: c.heading, speed: 30 + 60 * c.throttle });
    const input = { ...NEUTRAL_INPUT, throttle: c.throttle };
    let far = 0;
    for (let i = 0; i < 120 / DT; i++) {
      const out = AIRPLANE.step(s, input, CTX);
      assert.deepEqual(out.events, [], `no event at tick ${i}`);
      s = out.state;
      far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    }
    assert.ok(far < WORLD.halfSize, `stayed inside: furthest ${far.toFixed(0)} m of ${WORLD.halfSize}`);
    assert.ok(Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) < EDGE + 100, `back toward the centre: (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
  });
}

// #51: a sustained dive reaches about 141 m/s, where a turn back at full assist bank is more
// than twice as wide as at 90 m/s. A pilot who holds the speed with the nose (full throttle,
// diving as much as it takes, until 300 m above the ground) flies at the edge from 2.6 km out;
// the assist must still bring the plane back inside 12,000 m, with no event on the way.
const MAX_SPEED = TUNING.vMax + TUNING.g * Math.sin(TUNING.maxPitchDeg * DEG) * TUNING.speedTau; // terminal speed in a full dive

const FAST_START = WORLD.halfSize - 2600;
const FAST_EDGE_CASES = [110, 120, 130, 140].flatMap((v) => [
  { name: `east, holding ${v} m/s`, v, pos: { x: FAST_START, z: 0 }, heading: 90 * DEG },
  { name: `north, holding ${v} m/s`, v, pos: { x: -3000, z: FAST_START }, heading: 0 },
  { name: `into the north-east corner, holding ${v} m/s`, v, pos: { x: FAST_START, z: FAST_START }, heading: 45 * DEG },
]);

/**
 * A pilot who holds `v` with the nose at full throttle, down to 300 m above the ground, then
 * lets the stick go (the level assist takes the nose back). Never touches the bank.
 * @param {number} v
 * @returns {(i: number, s: PlaneState) => ControlInput}
 */
function speedHolder(v) {
  const maxSin = Math.sin(TUNING.maxPitchDeg * DEG);
  return (_i, s) => {
    if (s.pos.y < WORLD.heightAt(s.pos.x, s.pos.z) + 300) return FULL_THROTTLE;
    const sinWanted = clamp((TUNING.vMax - v) / (TUNING.speedTau * TUNING.g) + 0.05 * (s.speed - v), -maxSin, maxSin);
    const pitch = clamp((Math.asin(sinWanted) - s.pitch) / (TUNING.pitchRateDeg * DEG * 0.25), -1, 1);
    return { ...FULL_THROTTLE, pitch };
  };
}

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
function clamp(v, lo, hi) {
  return Math.min(Math.max(v, lo), hi);
}

/**
 * Flies `n` steps, asserting no event on any of them, and returns the end state and the
 * furthest the plane got from the centre along either axis.
 * @param {PlaneState} s
 * @param {number} n
 * @param {(i: number, s: PlaneState) => ControlInput} inputAt
 * @returns {{ s: PlaneState; far: number; top: number }}
 */
function flyEdge(s, n, inputAt) {
  let far = 0;
  let top = 0;
  for (let i = 0; i < n; i++) {
    const out = AIRPLANE.step(s, inputAt(i, s), CTX);
    assert.deepEqual(out.events, [], `no event at tick ${i} (${(i * DT).toFixed(1)} s)`);
    s = out.state;
    far = Math.max(far, Math.abs(s.pos.x), Math.abs(s.pos.z));
    top = Math.max(top, s.speed);
  }
  return { s, far, top };
}

for (const c of FAST_EDGE_CASES) {
  test(`world edge: a fast plane flying at the edge is turned back inside the bounds, with no event: ${c.name}`, () => {
    const start = flying({ pos: { x: c.pos.x, y: 1500, z: c.pos.z }, heading: c.heading, speed: c.v });
    const { s, far, top } = flyEdge(start, 120 / DT, speedHolder(c.v));
    assert.ok(top >= c.v - 1, `the pilot held the speed: top ${top.toFixed(1)} m/s`);
    assert.ok(far < WORLD.halfSize, `stayed inside: furthest ${far.toFixed(0)} m of ${WORLD.halfSize}`);
    assert.ok(Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) < WORLD.halfSize - TUNING.edgeMargin, `back toward the centre: (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
  });
}

test('world edge: dive to 130 m/s toward the north-east corner, then let go: stays inside the bounds, with no event', () => {
  const start = flying({ pos: { x: 7000, y: 1500, z: 7000 }, heading: 45 * DEG, speed: 90 });
  let diving = true;
  const { s, far, top } = flyEdge(start, 120 / DT, (_i, p) => {
    if (p.speed >= 130) diving = false;
    return diving ? { ...FULL_THROTTLE, pitch: -1 } : FULL_THROTTLE;
  });
  assert.ok(top >= 130, `dived to ${top.toFixed(1)} m/s`);
  assert.ok(far < WORLD.halfSize, `stayed inside: furthest ${far.toFixed(0)} m of ${WORLD.halfSize}`);
  assert.ok(Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) < WORLD.halfSize - TUNING.edgeMargin, `back toward the centre: (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
});

test('world edge: while the assist turns the plane back, a dive holds its speed instead of speeding up', () => {
  const start = flying({ pos: { x: WORLD.halfSize - 1000, y: 1500, z: 0 }, heading: 90 * DEG, speed: 100, pitch: -TUNING.maxPitchDeg * DEG });
  const { s } = flyEdge(start, 5 / DT, () => ({ ...FULL_THROTTLE, pitch: -1 }));
  assert.ok(s.speed <= 100, `speed ${s.speed.toFixed(2)} m/s`);
  assert.ok(s.speed > 99, `but the edge does not brake it either: ${s.speed.toFixed(2)} m/s`);
  assert.ok(s.pos.y < 1400, `the nose stayed down: ${s.pos.y.toFixed(0)} m`);
});

test('world edge: in the zone at cruise, heading back toward the centre, full throttle still speeds the plane up', () => {
  // A sea bump on a 'none' step puts the plane back where it was at recoverSpeed, often inside
  // the 1 km zone. Pointing inward, the throttle must work as it does anywhere else (#96, B1):
  // away from the edge the same start reaches about 63 m/s after 10 s.
  const start = flying({ pos: { x: WORLD.halfSize - 500, y: 800, z: 0 }, heading: -90 * DEG, speed: TUNING.recoverSpeed });
  const { s } = flyEdge(start, 10 / DT, () => FULL_THROTTLE);
  assert.ok(s.speed > 62, `speed after 10 s: ${s.speed.toFixed(1)} m/s`);
});

test('world edge: a slow plane that enters the zone and then dives into the corner does not cross 12,000 m', () => {
  // The case that motivated holding the speed while the plane still heads outward (#51): it
  // enters at 60 m/s, where the zone is the fixed 1 km, and the dive during the turn back would
  // otherwise carry it past the edge.
  const corner = WORLD.halfSize - 1500;
  const start = flying({ pos: { x: corner, y: 1500, z: corner }, heading: 45 * DEG, speed: 60 });
  const { far, top } = flyEdge(start, 180 / DT, (_i, p) => (p.pos.y < WORLD.heightAt(p.pos.x, p.pos.z) + 300 ? FULL_THROTTLE : { ...FULL_THROTTLE, pitch: -1 }));
  assert.ok(top > 100, `it dived: top ${top.toFixed(1)} m/s`);
  assert.ok(far < WORLD.halfSize, `stayed inside: furthest ${far.toFixed(0)} m of ${WORLD.halfSize}`);
});

test('world edge: the turn-back margin is the fixed edgeMargin at cruise and grows with speed past it', () => {
  const radius = (/** @type {number} */ v) => v * v / (TUNING.kTurn * TUNING.g * Math.tan(TUNING.maxBankDeg * DEG));
  const rollIn = (/** @type {number} */ v) => v * TUNING.maxBankDeg / TUNING.bankRateDeg;
  for (const v of [TUNING.vMinAir, 60, 80]) assert.equal(edgeZone(v), TUNING.edgeMargin, `${v} m/s`);
  let last = 0;
  for (const v of [90, 100, 110, 120, 130, 140, MAX_SPEED]) {
    const zone = edgeZone(v);
    assert.ok(zone >= radius(v) + rollIn(v), `${v} m/s: ${zone.toFixed(0)} m covers the turn radius and the roll-in`);
    assert.ok(zone > last, `${v} m/s: grows with speed`);
    last = zone;
  }
});

test('world edge: no assist well inside the bounds', () => {
  const s = run(flying({ heading: 90 * DEG }), 10 / DT, () => ({ ...NEUTRAL_INPUT, throttle: 0.6 })).state;
  assert.equal(s.heading, 90 * DEG);
  assert.equal(s.bank, 0);
});

test('ceiling: full climb never exceeds ceiling + 50 m', () => {
  let s = flying({ pos: { x: 0, y: 1300, z: 0 }, speed: 70 });
  let top = 0;
  for (let i = 0; i < 180 / DT; i++) {
    s = AIRPLANE.step(s, FULL_THROTTLE_UP, CTX).state;
    top = Math.max(top, s.pos.y);
  }
  assert.ok(top <= TUNING.ceiling + 50, `topped out at ${top.toFixed(1)} m`);
  assert.ok(top > TUNING.ceiling - 50, `but it did climb to the ceiling: ${top.toFixed(1)} m`);
  assert.ok(s.speed >= TUNING.vMinAir);
});

/**
 * A random airborne start and a new random input every half second.
 * @param {number} seed
 * @returns {{ start: PlaneState; inputAt: (i: number) => ControlInput }}
 */
function fuzzCase(seed) {
  const rand = rng(seed);
  const span = WORLD.halfSize - 200;
  const start = flying({
    pos: { x: span * (2 * rand() - 1), y: 400 + 1100 * rand(), z: span * (2 * rand() - 1) },
    heading: Math.PI * (2 * rand() - 1),
    speed: TUNING.vMinAir + 60 * rand(),
  });
  /** @type {ControlInput} */
  let current = NEUTRAL_INPUT;
  return {
    start,
    inputAt: (i) => {
      if (i % 30 === 0) {
        current = { throttle: rand(), pitch: 2 * rand() - 1, bank: 2 * rand() - 1, flaps: rand() < 0.5, gear: rand() < 0.5 };
      }
      return current;
    },
  };
}

/**
 * The limits every fuzzed state must keep.
 * @param {PlaneState} s
 * @param {string} where
 */
function assertLimits(s, where) {
  for (const v of [s.pos.x, s.pos.y, s.pos.z, s.heading, s.pitch, s.bank, s.speed, s.vs]) assert.ok(Number.isFinite(v), where);
  assert.ok(Math.abs(s.pitch) <= TUNING.maxPitchDeg * DEG + 1e-12, `${where}: pitch ${s.pitch / DEG}°`);
  assert.ok(Math.abs(s.bank) <= TUNING.maxBankDeg * DEG + 1e-12, `${where}: bank ${s.bank / DEG}°`);
  assert.ok(s.pos.y <= TUNING.ceiling + 50, `${where}: altitude ${s.pos.y}`);
  assert.ok(s.pos.y >= WORLD.heightAt(s.pos.x, s.pos.z), `${where}: below the ground`);
  assert.ok(s.speed <= MAX_SPEED + 1e-9, `${where}: speed ${s.speed}`);
  if (!s.onGround) assert.ok(s.speed >= TUNING.vMinAir, `${where}: speed ${s.speed} below the floor`);
}

test('fuzz: 500 seeded random input sequences stay finite and inside the pitch, bank, altitude and speed limits', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { start, inputAt } = fuzzCase(seed);
    run(start, 600, (i, s) => {
      assertLimits(s, `seed ${seed}, tick ${i}`);
      return inputAt(i);
    });
  }
});

/**
 * #51: a random start 2.6 to 4 km inside an edge or a corner, at any airborne speed up to the
 * dive's terminal speed, heading anywhere; then a new random input every half second that
 * mostly keeps the throttle up and the nose down, so the plane reaches the edge fast. A bump
 * (the sea, a hill) resets the plane as free flight does ('none' checkpoint).
 * @param {number} seed
 * @returns {{ start: PlaneState; inputAt: (i: number) => ControlInput }}
 */
function edgeFuzzCase(seed) {
  const rand = rng(seed);
  const inset = 2600 + 1400 * rand();
  const along = (WORLD.halfSize - inset) * (2 * rand() - 1);
  const side = rand() < 0.5 ? -1 : 1;
  const corner = rand() < 0.3;
  const onX = rand() < 0.5;
  const edge = WORLD.halfSize - inset;
  const across = corner ? (rand() < 0.5 ? -edge : edge) : along;
  const x = onX ? side * edge : across;
  const z = onX ? across : side * edge;
  const start = flying({
    pos: { x, y: 600 + 900 * rand(), z },
    heading: Math.PI * (2 * rand() - 1),
    speed: TUNING.vMinAir + (MAX_SPEED - TUNING.vMinAir) * rand(),
  });
  /** @type {ControlInput} */
  let current = NEUTRAL_INPUT;
  return {
    start,
    inputAt: (i) => {
      if (i % 30 === 0) {
        current = { throttle: 0.5 + 0.5 * rand(), pitch: 1.6 * rand() - 1, bank: 2 * rand() - 1, flaps: rand() < 0.5, gear: rand() < 0.5 };
      }
      return current;
    },
  };
}

test('fuzz: 300 seeded fast flights at the world edge stay inside 12,000 m and inside every limit', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { start, inputAt } = edgeFuzzCase(seed);
    let s = start;
    for (let i = 0; i < 90 / DT; i++) {
      const out = AIRPLANE.step(s, inputAt(i), CTX);
      s = out.events.some((e) => e.type === 'bump') ? AIRPLANE.resetAfterBump(out.state, 'none', WORLD) : out.state;
      const where = `seed ${seed}, tick ${i}`;
      assertLimits(s, where);
      assert.ok(Math.max(Math.abs(s.pos.x), Math.abs(s.pos.z)) < WORLD.halfSize, `${where}: outside the world at (${s.pos.x.toFixed(0)}, ${s.pos.z.toFixed(0)})`);
    }
  }
});
