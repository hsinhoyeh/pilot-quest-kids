// Guided landing (slice 11, design doc Test strategy §3): the real airplane landing script,
// go-around through the guidance back hook (#23), and the golden pilot landing softly from
// an approach spawn across seeds. Everything here is the real core: no mocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { LANDING_TUNING } from '../js/vehicles/airplane/guidance.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { bumpCheckpoint, copilotStep, createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { APPROACH, approachFrame, approachStart, glidePathAltitude, glidePathMarkers, inApproachCorridor } from '../js/world/approach.js';
import { RUNWAY, WORLD } from '../js/world/terrain.js';
import { landingPilot, spawnOnApproach } from './support/golden-pilot.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const CTX = { world: WORLD, dt: DT };
const SCRIPT = AIRPLANE.guidance;
const LANDING_IDS = ['slowDown', 'gearDown', 'flaps', 'lineUp', 'descend', 'touchdown', 'stop'];

/** @param {string} id */
function indexOf(id) {
  const i = SCRIPT.mission.findIndex((s) => s.id === id);
  assert.ok(i >= 0, `mission script has step ${id}`);
  return i;
}

/** @param {CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';

/**
 * A copilot sitting on the landing step `id`.
 * @param {string} id
 * @param {number} tick
 * @returns {CopilotState}
 */
const copilotAt = (id, tick = 0) => ({ ...createCopilot('mission', tick), stepIndex: indexOf(id) });

/**
 * A plane `toAim` metres before the aim point, on the glide path unless told otherwise.
 * @param {{ toAim?: number; x?: number; dy?: number; speed?: number; gear?: boolean; flaps?: boolean; heading?: number; vs?: number; onGround?: boolean; tick?: number }} o
 * @returns {PlaneState}
 */
function plane({ toAim = 2000, x = 0, dy = 0, speed = 46, gear = true, flaps = true, heading = 0, vs = 0, onGround = false, tick = 100 }) {
  const z = approachStart(WORLD).pos.z + APPROACH.startDistance - toAim;
  const y = onGround ? WORLD.heightAt(x, z) : glidePathAltitude(WORLD, toAim) + dy;
  return { ...AIRPLANE.spawn({ pos: { x, y, z }, heading, airborne: !onGround, speed }), gear, flaps, vs, tick };
}

test('landing script: the mission ends with slowDown → gearDown → flaps → lineUp → descend → touchdown → stop', () => {
  const tail = SCRIPT.mission.slice(-LANDING_IDS.length);
  assert.deepEqual(tail.map((s) => s.id), LANDING_IDS);
  for (const s of tail) {
    assert.equal(s.phase, 'landing', `${s.id} is a landing step`);
    assert.equal(s.checkpoint, 'approach-start', `${s.id} rewinds to the approach start`);
  }
});

// Scripted state snapshots → the step the co-pilot is on after one call.
const SCRIPT_CASES = [
  { name: 'fast: slowDown waits', from: 'slowDown', s: plane({ speed: 70, gear: false, flaps: false }), want: 'slowDown' },
  { name: 'slow enough: slowDown done', from: 'slowDown', s: plane({ speed: LANDING_TUNING.approachSpeedMax, gear: false, flaps: false }), want: 'gearDown' },
  { name: 'gear still up: gearDown waits', from: 'gearDown', s: plane({ gear: false, flaps: false }), want: 'gearDown' },
  { name: 'gear down: gearDown done', from: 'gearDown', s: plane({ flaps: false }), want: 'flaps' },
  { name: 'flaps up: flaps waits', from: 'flaps', s: plane({ flaps: false }), want: 'flaps' },
  { name: 'flaps down: flaps done', from: 'flaps', s: plane({}), want: 'lineUp' },
  { name: 'off to the side: lineUp waits', from: 'lineUp', s: plane({ x: 200 }), want: 'lineUp' },
  { name: 'pointing away: lineUp waits', from: 'lineUp', s: plane({ heading: Math.PI / 4 }), want: 'lineUp' },
  { name: 'past the runway: lineUp waits', from: 'lineUp', s: plane({ toAim: -2000 }), want: 'lineUp' },
  { name: 'on the centreline, facing the runway: lineUp done', from: 'lineUp', s: plane({}), want: 'descend' },
  { name: 'far out: descend waits', from: 'descend', s: plane({ toAim: 2000 }), want: 'descend' },
  { name: 'low but far from the runway: descend waits', from: 'descend', s: plane({ toAim: 3000, dy: -150 }), want: 'descend' },
  { name: 'short final, below flare height: descend done', from: 'descend', s: plane({ toAim: 100 }), want: 'touchdown' },
  { name: 'still flying: touchdown waits', from: 'touchdown', s: plane({ toAim: 20 }), want: 'touchdown' },
  { name: 'wheels on the ground: touchdown done', from: 'touchdown', s: plane({ toAim: -50, onGround: true, speed: 42 }), want: 'stop' },
  { name: 'still rolling: stop waits', from: 'stop', s: plane({ toAim: -300, onGround: true, speed: 20 }), want: 'stop' },
  { name: 'stopped: stop done, script finished', from: 'stop', s: plane({ toAim: -700, onGround: true, speed: LANDING_TUNING.stopSpeed }), want: 'end' },
];
for (const c of SCRIPT_CASES) {
  test(`landing script: ${c.name}`, () => {
    const out = copilotStep(copilotAt(c.from), SCRIPT, c.s, NEUTRAL_INPUT, [], null);
    assert.equal(stepId(out.copilot), c.want);
  });
}

test('landing script: a hard landing rewinds to slowDown and repeats its prompt', () => {
  /** @type {SimEvent[]} */
  const events = [{ type: 'bump', reason: 'hard-landing' }];
  for (const from of ['descend', 'touchdown', 'stop']) {
    const out = copilotStep(copilotAt(from), SCRIPT, plane({ onGround: true, toAim: 0 }), NEUTRAL_INPUT, events, null);
    assert.equal(stepId(out.copilot), 'slowDown', `from ${from}`);
    assert.deepEqual(out.lines.map((l) => l.key), ['cp_slowDown']);
  }
});

/** @type {ControlInput} */
const GO_AROUND = { ...NEUTRAL_INPUT, throttle: 1, pitch: 1, gear: true, flaps: true };

const GO_AROUND_CASES = [
  { name: 'full throttle while climbing on descend → lineUp', from: 'descend', s: plane({ vs: 2 }), input: GO_AROUND, want: 'lineUp' },
  { name: 'full throttle while climbing on touchdown → lineUp', from: 'touchdown', s: plane({ toAim: 50, vs: 2 }), input: GO_AROUND, want: 'lineUp' },
  { name: 'touch-and-go: climbing away on stop → lineUp', from: 'stop', s: plane({ toAim: -400, vs: 1 }), input: GO_AROUND, want: 'lineUp' },
  { name: 'full throttle while still descending is not a go-around', from: 'descend', s: plane({ vs: -2 }), input: GO_AROUND, want: 'descend' },
  { name: 'climbing at throttle 0.8 is not a go-around', from: 'descend', s: plane({ vs: 2 }), input: { ...GO_AROUND, throttle: 0.8 }, want: 'descend' },
  { name: 'full throttle on the ground (take-off roll after landing) is not a go-around yet', from: 'stop', s: plane({ toAim: -300, onGround: true, speed: 30 }), input: GO_AROUND, want: 'stop' },
  { name: 'climbing at full throttle before lineUp moves nothing', from: 'flaps', s: plane({ flaps: false, vs: 2 }), input: { ...GO_AROUND, flaps: false }, want: 'flaps' },
];
for (const c of GO_AROUND_CASES) {
  test(`go-around: ${c.name}`, () => {
    const out = copilotStep(copilotAt(c.from, 10), SCRIPT, c.s, c.input, [], null);
    assert.equal(stepId(out.copilot), c.want);
    if (c.want === 'lineUp') {
      assert.deepEqual(out.lines.map((l) => l.key), ['cp_lineUp'], 'repeats the lineUp prompt');
      assert.equal(out.copilot.hintLevel, 0);
      assert.equal(out.copilot.enteredTick, c.s.tick);
    }
  });
}

/**
 * Flies the sim and the co-pilot together, the main loop's order: step, co-pilot, bump reset.
 * @param {PlaneState} s
 * @param {CopilotState} cs
 * @param {(s: PlaneState, id: string, i: number) => ControlInput} pilot
 * @param {number} maxSteps
 */
function fly(s, cs, pilot, maxSteps) {
  /** @type {SimEvent[]} */
  const events = [];
  const visited = [stepId(cs)];
  let minAirSpeed = Infinity;
  let i = 0;
  for (; i < maxSteps && stepId(cs) !== 'end'; i++) {
    const input = pilot(s, stepId(cs), i);
    const out = AIRPLANE.step(s, input, CTX);
    events.push(...out.events);
    cs = copilotStep(cs, SCRIPT, out.state, input, out.events, null).copilot;
    s = out.state;
    const bump = out.events.find((e) => e.type === 'bump');
    if (bump?.type === 'bump') s = AIRPLANE.resetAfterBump(s, bumpCheckpoint(cs, SCRIPT), WORLD);
    if (!s.onGround) minAirSpeed = Math.min(minAirSpeed, s.speed);
    if (visited[visited.length - 1] !== stepId(cs)) visited.push(stepId(cs));
  }
  return { s, cs, events, visited, minAirSpeed, seconds: i * DT };
}

for (const seed of [1, 2, 3]) {
  test(`golden pilot lands softly from an approach spawn: seed ${seed}`, () => {
    const start = spawnOnApproach(seed);
    const run = fly(start, copilotAt('slowDown'), landingPilot, 180 / DT);
    assert.deepEqual(run.visited, [...LANDING_IDS, 'end'], 'every landing step in order, then finished');
    assert.deepEqual(run.events, [{ type: 'touchdown', soft: true }], 'one soft touchdown and no bump');
    assert.equal(run.s.onGround, true);
    assert.ok(WORLD.runwayAt(run.s.pos.x, run.s.pos.z), `stopped on the runway (z=${run.s.pos.z.toFixed(0)})`);
    assert.ok(run.s.speed <= LANDING_TUNING.stopSpeed, `stopped (${run.s.speed.toFixed(1)} m/s)`);
    // Never leans on an airborne plane hanging at a low speed: slice 7's vMinAir floor and
    // its nose-down assist stay out of the way of this pilot.
    assert.ok(run.minAirSpeed >= TUNING.vMinAir + 5, `lowest airborne speed ${run.minAirSpeed.toFixed(1)} m/s`);
    assert.ok(run.seconds < 180, `landed and stopped in ${run.seconds.toFixed(0)} s`);
  });
}

// #193: the landing pilot fed its steering straight into the bank rate and weaved ±14 m and ±19°
// down the approach. The plane has no steering on the ground, so a touchdown on the wrong half of
// the weave rolled off the side of the runway.
for (const { x, headingDeg } of [{ x: 25, headingDeg: 8 }, { x: -25, headingDeg: -8 }]) {
  test(`golden pilot settles on the centreline without weaving: ${x} m off, ${headingDeg}° heading (#193)`, () => {
    const start = plane({ toAim: 2000, x, heading: (headingDeg * Math.PI) / 180 });
    let touchdownErrDeg = Infinity;
    const run = fly(start, copilotAt('descend'), (s, id) => {
      if (!s.onGround) touchdownErrDeg = Math.abs(approachFrame(s.pos, s.heading).headingErr) * 180 / Math.PI;
      return landingPilot(s, id);
    }, 180 / DT);
    assert.deepEqual(run.events, [{ type: 'touchdown', soft: true }], 'one soft touchdown, no bump');
    assert.ok(touchdownErrDeg < 1.5, `heading error at touchdown ${touchdownErrDeg.toFixed(1)}°`);
    assert.ok(WORLD.runwayAt(run.s.pos.x, run.s.pos.z), `stopped on the runway (x=${run.s.pos.x.toFixed(1)})`);
  });
}

test('golden pilot: the same seed flies the same landing, bit for bit', () => {
  const a = fly(spawnOnApproach(2), copilotAt('slowDown'), landingPilot, 180 / DT);
  const b = fly(spawnOnApproach(2), copilotAt('slowDown'), landingPilot, 180 / DT);
  assert.deepEqual(b.s, a.s);
  assert.notDeepEqual(spawnOnApproach(1), spawnOnApproach(2), 'seeds give different approaches');
});

test('go-around: climbing away from short final returns to lineUp, and the golden pilot then lands softly', () => {
  const start = { ...spawnOnApproach(1), gear: true, flaps: true };
  /** @type {string[]} */
  const seenAtGoAround = [];
  const GO_AROUND_S = 6;
  // On descend, the child pushes full throttle and pulls up for a few seconds, then lets the
  // golden pilot fly again. The go-around must land on lineUp, never on a failure.
  const run = fly(start, copilotAt('descend'), (s, id, i) => {
    if (i * DT < GO_AROUND_S) {
      if (i * DT > 1 && seenAtGoAround.length === 0) seenAtGoAround.push(id);
      return GO_AROUND;
    }
    return landingPilot(s, id);
  }, 240 / DT);
  assert.equal(seenAtGoAround[0], 'lineUp', 'the go-around sent the co-pilot back to lineUp');
  assert.deepEqual(run.visited.slice(0, 2), ['descend', 'lineUp']);
  assert.deepEqual(run.visited.slice(-5), ['lineUp', 'descend', 'touchdown', 'stop', 'end']);
  assert.deepEqual(run.events, [{ type: 'touchdown', soft: true }]);
});

test('approach geometry: distance to the aim point, cross-track and heading error', () => {
  const at = approachStart(WORLD);
  const f = approachFrame(at.pos, at.heading);
  assert.ok(Math.abs(f.toAim - APPROACH.startDistance) < 1e-9);
  assert.equal(f.across, 0);
  assert.equal(f.headingErr, 0);
  const g = approachFrame({ x: 30, y: 0, z: at.pos.z }, -0.2);
  assert.equal(g.across, 30, 'east of the centreline is positive');
  assert.ok(Math.abs(g.headingErr + 0.2) < 1e-12);
  assert.ok(Math.abs(approachFrame(at.pos, 2 * Math.PI - 0.1).headingErr + 0.1) < 1e-9, 'wrapped to ±π');
});

test('glide path marker shows only for an airborne plane in the approach corridor', () => {
  const CASES = [
    { name: 'on the glide path', s: plane({}), want: true },
    { name: 'at the approach start', s: { ...plane({}), ...AIRPLANE.spawn(approachStart(WORLD)) }, want: true },
    { name: 'rolling on the runway', s: plane({ toAim: -100, onGround: true }), want: false },
    { name: 'past the aim point', s: plane({ toAim: -100 }), want: false },
    { name: 'far out', s: plane({ toAim: APPROACH.corridorLength + 100 }), want: false },
    { name: 'well off to the side', s: plane({ x: APPROACH.corridorHalfWidth + 1 }), want: false },
    { name: 'flying away from the runway', s: plane({ heading: Math.PI }), want: false },
  ];
  for (const c of CASES) assert.equal(inApproachCorridor(c.s), c.want, c.name);
});

test('the aim point is on the runway, past the threshold', () => {
  const z = approachStart(WORLD).pos.z + APPROACH.startDistance;
  const on = WORLD.runwayAt(0, z);
  assert.ok(on, 'aim point is on the runway');
  assert.ok(on.along > 0 && on.along < RUNWAY.length / 2, `along ${on.along} m`);
});

test('glide path markers run down the glide path toward the aim point', () => {
  const pts = glidePathMarkers(WORLD);
  assert.ok(pts.length >= 10, `${pts.length} markers`);
  for (let k = 0; k < pts.length; k++) {
    const p = /** @type {import('../types/contracts.js').Vec3} */ (pts[k]);
    const f = approachFrame(p, 0);
    assert.equal(f.across, 0, 'on the centreline');
    assert.ok(f.toAim > 0 && f.toAim <= APPROACH.corridorLength, 'inside the corridor');
    assert.ok(Math.abs(p.y - glidePathAltitude(WORLD, f.toAim)) < 1e-9, 'on the glide path');
    if (k > 0) assert.ok(p.y < /** @type {import('../types/contracts.js').Vec3} */ (pts[k - 1]).y, 'descending toward the runway');
  }
});
