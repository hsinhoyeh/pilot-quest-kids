// Mission cruise co-pilot (#58): turnToTarget → flyToTarget → flyby → headHome have real
// `done` checks driven by the mission state, so a mission flows from takeoff through the
// cruise steps into the landing script. Everything is the real core: no mocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { CRUISE_TUNING } from '../js/vehicles/airplane/guidance.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { bumpCheckpoint, copilotStep, createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { createMission, landmarkById, missionArrow, missionStep, stampAward } from '../js/core/mission.js';
import { stepFlight } from '../js/app/flight.js';
import { APPROACH, approachFrame, approachStart, glidePathAltitude, inApproachCorridor } from '../js/world/approach.js';
import { HOME_RUNWAY_START, WORLD } from '../js/world/terrain.js';
import { landingPilot } from './support/golden-pilot.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const DEG = Math.PI / 180;
const CTX = { world: WORLD, dt: DT };
const SCRIPT = AIRPLANE.guidance;
const CRUISE_IDS = ['turnToTarget', 'flyToTarget', 'flyby', 'headHome'];
const MISSION_IDS = SCRIPT.mission.map((s) => s.id);

const TARGET = landmarkById('taipei101');
assert.ok(TARGET, 'taipei101 is a landmark');
const LM = TARGET;

/** @param {string} id */
function indexOf(id) {
  const i = SCRIPT.mission.findIndex((s) => s.id === id);
  assert.ok(i >= 0, `mission script has step ${id}`);
  return i;
}

/** @param {CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';

/**
 * @param {string} id
 * @param {number} [tick]
 * @returns {CopilotState}
 */
const copilotAt = (id, tick = 0) => ({ ...createCopilot('mission', tick), stepIndex: indexOf(id) });

/** @type {MissionState} */
const OUTBOUND = createMission('taipei101');
/** @type {MissionState} */
const HOMEBOUND = { ...OUTBOUND, flownBy: true, heading: 'home' };

/**
 * An airborne plane at (x, z), `agl` m above the ground. Heading from `facing`: a point to
 * face, or radians.
 * @param {{ x: number; z: number; agl?: number; facing?: { x: number; z: number } | number; offDeg?: number; tick?: number }} o
 * @returns {PlaneState}
 */
function air({ x, z, agl = 200, facing = 0, offDeg = 0, tick = 100 }) {
  const toward = typeof facing === 'number' ? facing : Math.atan2(facing.x - x, facing.z - z);
  const pos = { x, y: WORLD.heightAt(x, z) + agl, z };
  return { ...AIRPLANE.spawn({ pos, heading: toward + offDeg * DEG, airborne: true, speed: 55 }), gear: false, tick };
}

/** Just past takeoff: north of the runway, climbing out, facing north. */
const CLIMB_OUT = { x: 0, z: 1500 };
/** A point `d` metres from the landmark, on the side facing the runway. */
const nearLm = (/** @type {number} */ d) => {
  const k = d / Math.hypot(LM.pos.x, LM.pos.z);
  return { x: LM.pos.x * (1 - k), z: LM.pos.z * (1 - k) };
};
/** On the extended centreline, `toAim` m before the aim point. */
const onFinal = (/** @type {number} */ toAim) => ({ x: 0, z: approachStart(WORLD).pos.z + APPROACH.startDistance - toAim });

const FLY_NEAR = CRUISE_TUNING.flyToTargetRadii * LM.radius;

// Scripted state snapshots and mission states → the step the co-pilot is on after one call.
const STEP_CASES = [
  { name: 'turnToTarget: target behind, waits', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos, offDeg: 180 }), m: OUTBOUND, want: 'turnToTarget' },
  { name: 'turnToTarget: target off to the side, waits', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos, offDeg: 90 }), m: OUTBOUND, want: 'turnToTarget' },
  { name: 'turnToTarget: just outside the arrow window, waits', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos, offDeg: CRUISE_TUNING.turnToTargetDeg + 1 }), m: OUTBOUND, want: 'turnToTarget' },
  { name: 'turnToTarget: arrow at the window edge (left), done', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos, offDeg: CRUISE_TUNING.turnToTargetDeg - 0.01 }), m: OUTBOUND, want: 'flyToTarget' },
  { name: 'turnToTarget: arrow at the window edge (right), done', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos, offDeg: -CRUISE_TUNING.turnToTargetDeg + 0.01 }), m: OUTBOUND, want: 'flyToTarget' },
  { name: 'turnToTarget: facing the landmark, done', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos }), m: OUTBOUND, want: 'flyToTarget' },
  { name: 'turnToTarget: no mission, waits', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos }), m: null, want: 'turnToTarget' },
  { name: 'turnToTarget: already flown by, done (catch up)', from: 'turnToTarget', s: air({ ...CLIMB_OUT, facing: 0 }), m: HOMEBOUND, want: 'flyToTarget' },
  { name: 'flyToTarget: far away, waits', from: 'flyToTarget', s: air({ ...CLIMB_OUT, facing: LM.pos }), m: OUTBOUND, want: 'flyToTarget' },
  { name: 'flyToTarget: just outside 3 radii, waits', from: 'flyToTarget', s: air({ ...nearLm(FLY_NEAR + 1), facing: LM.pos }), m: OUTBOUND, want: 'flyToTarget' },
  { name: 'flyToTarget: within 3 radii, done', from: 'flyToTarget', s: air({ ...nearLm(FLY_NEAR - 1), facing: LM.pos }), m: OUTBOUND, want: 'flyby' },
  { name: 'flyToTarget: within 3 radii but facing away, done (near is near)', from: 'flyToTarget', s: air({ ...nearLm(FLY_NEAR - 1), facing: LM.pos, offDeg: 180 }), m: OUTBOUND, want: 'flyby' },
  { name: 'flyToTarget: no mission, waits', from: 'flyToTarget', s: air({ ...nearLm(10), facing: LM.pos }), m: null, want: 'flyToTarget' },
  { name: 'flyToTarget: already flown by, done (catch up)', from: 'flyToTarget', s: air({ ...CLIMB_OUT }), m: HOMEBOUND, want: 'flyby' },
  { name: 'flyby: over the landmark but not flown by yet, waits', from: 'flyby', s: air({ ...nearLm(10), facing: LM.pos }), m: OUTBOUND, want: 'flyby' },
  { name: 'flyby: no mission, waits', from: 'flyby', s: air({ ...nearLm(10), facing: LM.pos }), m: null, want: 'flyby' },
  { name: 'flyby: flown by, done', from: 'flyby', s: air({ ...nearLm(10), facing: LM.pos }), m: HOMEBOUND, want: 'headHome' },
  { name: 'headHome: far from home, waits', from: 'headHome', s: air({ ...nearLm(500), facing: { x: 0, z: 0 } }), m: HOMEBOUND, want: 'headHome' },
  { name: 'headHome: over the runway from the north (wrong way), waits', from: 'headHome', s: air({ x: 0, z: 2000, facing: Math.PI }), m: HOMEBOUND, want: 'headHome' },
  { name: 'headHome: south of the runway but flying away, waits', from: 'headHome', s: air({ ...onFinal(2000), facing: Math.PI }), m: HOMEBOUND, want: 'headHome' },
  { name: 'headHome: beside the corridor, waits', from: 'headHome', s: air({ x: APPROACH.corridorHalfWidth + 50, z: onFinal(2000).z, facing: 0 }), m: HOMEBOUND, want: 'headHome' },
  { name: 'headHome: in the approach corridor before the fly-by, waits', from: 'headHome', s: air({ ...onFinal(3000), facing: 0 }), m: OUTBOUND, want: 'headHome' },
  { name: 'headHome: no mission, waits', from: 'headHome', s: air({ ...onFinal(3000), facing: 0 }), m: null, want: 'headHome' },
  { name: 'headHome: in the approach corridor, done → landing script', from: 'headHome', s: air({ ...onFinal(3000), facing: 0 }), m: HOMEBOUND, want: 'slowDown' },
  { name: 'headHome: corridor far end, angled in, done', from: 'headHome', s: air({ x: -400, z: onFinal(APPROACH.corridorLength - 10).z, facing: 30 * DEG }), m: HOMEBOUND, want: 'slowDown' },
];
for (const c of STEP_CASES) {
  test(`cruise script: ${c.name}`, () => {
    const out = copilotStep(copilotAt(c.from), SCRIPT, c.s, NEUTRAL_INPUT, [], c.m);
    assert.equal(stepId(out.copilot), c.want);
    if (c.want !== c.from) {
      const next = SCRIPT.mission[indexOf(c.want)];
      assert.deepEqual(out.lines.map((l) => l.key), ['cp_praise', next?.promptKey], 'praise, then the next prompt');
    }
  });
}

test('cruise script: the four cruise steps sit between takeoff and landing, phase cruise, checkpoint none', () => {
  const at = indexOf('gearUp') + 1;
  assert.deepEqual(MISSION_IDS.slice(at, at + 4), CRUISE_IDS);
  for (const id of CRUISE_IDS) {
    const step = SCRIPT.mission[indexOf(id)];
    assert.equal(step?.phase, 'cruise', `${id} is a cruise step`);
    assert.equal(step?.checkpoint, 'none', `${id} stays put on a bump`);
    assert.equal(step?.back, undefined, `${id} has no go-around`);
  }
  assert.equal(SCRIPT.mission[indexOf('headHome') + 1]?.id, 'slowDown', 'headHome hands over to the landing script');
});

// The table tests above read their windows from CRUISE_TUNING, so changing a value there
// would fail none of them. This pins the thresholds #58 proposed: change them here on purpose.
test('cruise script: the thresholds are the ones #58 proposed (arrow within 20°, 3 landmark radii)', () => {
  assert.deepEqual({ ...CRUISE_TUNING }, { turnToTargetDeg: 20, flyToTargetRadii: 3 });
});

test('cruise script: free fly stays takeoff only, with no cruise steps', () => {
  assert.deepEqual(SCRIPT.free.map((s) => s.id), ['throttleUp', 'reachGreen', 'pullUp', 'gearUp']);
});

test('cruise script: a bump on a cruise step keeps the step and the none checkpoint', () => {
  /** @type {SimEvent[]} */
  const events = [{ type: 'bump', reason: 'terrain' }];
  for (const id of CRUISE_IDS) {
    const out = copilotStep(copilotAt(id), SCRIPT, air({ ...nearLm(5000) }), NEUTRAL_INPUT, events, OUTBOUND);
    assert.equal(stepId(out.copilot), id);
    assert.equal(bumpCheckpoint(out.copilot, SCRIPT), 'none');
  }
});

test('cruise → landing: once headHome is done, a hard landing in a mission resets to the approach start', () => {
  const cs = copilotStep(copilotAt('headHome'), SCRIPT, air({ ...onFinal(3000) }), NEUTRAL_INPUT, [], HOMEBOUND).copilot;
  assert.equal(stepId(cs), 'slowDown');
  // Diving at the runway from short final, the flight step judges the contact a hard landing.
  const s = { ...air({ ...onFinal(60), agl: 0.1 }), pitch: -15 * DEG, speed: 70, gear: true };
  const flight = stepFlight(AIRPLANE, s, cs, { ...NEUTRAL_INPUT, throttle: 1, pitch: -1, gear: true }, CTX, HOMEBOUND);
  assert.equal(flight.bumped, true);
  assert.equal(stepId(flight.copilot), 'slowDown');
  assert.equal(bumpCheckpoint(flight.copilot, SCRIPT), 'approach-start');
  assert.deepEqual(flight.state.pos, approachStart(WORLD).pos, 'back at the approach start, not lifted in place');
  assert.equal(flight.state.onGround, false);
});

// #64: a hard landing on the runway while still on headHome (for example from the north, the wrong
// way) goes back to the start of the approach, like the other hard landings on the way home.
const HARD_ON_HOME = [
  { name: 'diving in from the north', x: 0, z: 300, heading: 180 * DEG, gear: true, pitch: -15 * DEG, speed: 70, reason: 'hard-landing' },
  { name: 'gear up from the north', x: 0, z: 300, heading: 180 * DEG, gear: false, pitch: -2 * DEG, speed: 45, reason: 'gear-up' },
  { name: 'diving across the runway', x: 5, z: 0, heading: 90 * DEG, gear: true, pitch: -15 * DEG, speed: 70, reason: 'hard-landing' },
  { name: 'just beside the runway, inside the side margin', x: 30, z: 0, heading: 180 * DEG, gear: true, pitch: -15 * DEG, speed: 70, reason: 'hard-landing' },
];
/** @param {{ x: number; z: number; heading: number; gear: boolean; pitch: number; speed: number }} c */
const touching = (c) => ({ ...air({ x: c.x, z: c.z, agl: 0.01, facing: c.heading }), pitch: c.pitch, speed: c.speed, gear: c.gear });
/** @param {PlaneState} s @param {CopilotState} cs */
const flyStep = (s, cs) => stepFlight(AIRPLANE, s, cs, { ...NEUTRAL_INPUT, throttle: 0.5, gear: s.gear }, CTX, HOMEBOUND);

for (const c of HARD_ON_HOME) {
  test(`headHome: a ${c.reason} on the runway (${c.name}) restarts the approach`, () => {
    const flight = flyStep(touching(c), copilotAt('headHome'));
    assert.deepEqual(flight.events, [{ type: 'bump', reason: c.reason }], 'the bump this case is about');
    assert.equal(stepId(flight.copilot), 'slowDown');
    assert.deepEqual(flight.lines, [{ key: 'cp_slowDown', kind: 'prompt' }]);
    assert.deepEqual(flight.state.pos, approachStart(WORLD).pos, 'at the approach start, not lifted in place');
    assert.equal(flight.state.heading, APPROACH.heading, 'lined up with the runway');
    assert.equal(flight.state.onGround, false);
  });
}

const STAYS_ON_HOME = [
  { name: 'a hard landing in the hills', x: 3000, z: 4000, heading: 1.2, gear: true, pitch: -15 * DEG, speed: 70 },
  { name: 'a hard landing past the north end of the runway', x: 0, z: 700, heading: 180 * DEG, gear: true, pitch: -15 * DEG, speed: 70 },
];
for (const c of STAYS_ON_HOME) {
  test(`headHome: ${c.name} keeps the step and resets in place`, () => {
    const flight = flyStep(touching(c), copilotAt('headHome'));
    assert.equal(flight.bumped, true);
    assert.equal(stepId(flight.copilot), 'headHome');
    assert.equal(bumpCheckpoint(flight.copilot, SCRIPT), 'none');
    assert.ok(Math.abs(flight.state.pos.z - c.z) < 5, 'where it hit, not at the approach start');
  });
}

test('a cruise step before headHome keeps its step on a hard landing on the runway', () => {
  const flight = flyStep(touching({ x: 0, z: 300, heading: Math.PI, gear: true, pitch: -15 * DEG, speed: 70 }), copilotAt('flyToTarget'));
  assert.equal(flight.bumped, true);
  assert.equal(stepId(flight.copilot), 'flyToTarget');
});

test('cruise → landing: the landing phase begins on the tick the glide path marker first shows', () => {
  // Flying south of the runway, eastward and across the extended centreline, then turning in:
  // the marker shows (inApproachCorridor) on exactly the tick the co-pilot enters slowDown.
  let s = air({ x: -2000, z: onFinal(4000).z, facing: 90 * DEG });
  let cs = copilotAt('headHome');
  /** @type {number | null} */
  let markerTick = null;
  /** @type {number | null} */
  let landingTick = null;
  for (let i = 0; i < 120 / DT && landingTick === null; i++) {
    const f = approachFrame(s.pos, s.heading);
    const heading = f.across < -800 ? 90 * DEG : APPROACH.heading - clamp(0.002 * f.across, -0.7, 0.7);
    const out = AIRPLANE.step(s, holdCourse(s, heading, s.pos.y, 55), CTX);
    s = out.state;
    cs = copilotStep(cs, SCRIPT, s, NEUTRAL_INPUT, out.events, HOMEBOUND).copilot;
    if (markerTick === null && inApproachCorridor(s)) markerTick = s.tick;
    const phase = SCRIPT.mission[cs.stepIndex]?.phase;
    if (phase === 'landing') landingTick = s.tick;
    else assert.equal(inApproachCorridor(s), false, 'no glide path marker while still on the cruise phase');
  }
  assert.notEqual(markerTick, null, 'the plane reached the approach corridor');
  assert.equal(landingTick, markerTick);
});

test('cruise script: no failure: random states never end, skip or rewind the cruise steps', () => {
  const rand = rng(58);
  const missions = [OUTBOUND, HOMEBOUND, null];
  for (let k = 0; k < 400; k++) {
    const from = CRUISE_IDS[Math.floor(rand() * CRUISE_IDS.length)] ?? 'turnToTarget';
    const s = air({ x: -11000 + 22000 * rand(), z: -11000 + 22000 * rand(), agl: 50 + 500 * rand(), facing: 2 * Math.PI * rand() });
    const m = missions[Math.floor(rand() * missions.length)] ?? null;
    const out = copilotStep(copilotAt(from), SCRIPT, s, NEUTRAL_INPUT, [], m);
    const moved = out.copilot.stepIndex - indexOf(from);
    assert.ok(moved === 0 || moved === 1, `one step at most, never back (${from} → ${stepId(out.copilot)})`);
    assert.notEqual(stepId(out.copilot), 'end');
    if (m === null) assert.equal(moved, 0, 'no mission: the cruise steps wait, never advance');
  }
});

// ── A scripted mission flown end to end in the real sim ──────────────────────────────────

/** Cruise speed and heights of the scripted child. */
const CHILD = Object.freeze({
  speed: 58,         // m/s
  clearance: 150,    // m above the highest ground ahead
  lookahead: 1500,   // m of ground ahead that sets the height
  flybyAlt: 200,     // m above the landmark on the fly-by (under its flybyAltMax)
  turnGain: 1.5,     // bank wanted per radian of heading error
  joinOut: 7500,     // m before the aim point where the child joins the extended centreline (past the corridor)
});

/**
 * @param {number} a
 * @returns {number}
 */
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Highest ground within `range` m ahead on `heading`.
 * @param {PlaneState} s
 * @param {number} heading
 * @param {number} range
 */
function groundAhead(s, heading, range) {
  let top = WORLD.heightAt(s.pos.x, s.pos.z);
  for (let d = 100; d <= range; d += 100) {
    top = Math.max(top, WORLD.heightAt(s.pos.x + Math.sin(heading) * d, s.pos.z + Math.cos(heading) * d));
  }
  return top;
}

/**
 * Bank, pitch and throttle that steer to `heading` at `alt` and `speed`.
 * @param {PlaneState} s
 * @param {number} heading
 * @param {number} alt
 * @param {number} speed
 * @returns {ControlInput}
 */
function holdCourse(s, heading, alt, speed) {
  const bankWanted = clamp(CHILD.turnGain * wrap(heading - s.heading), -25 * DEG, 25 * DEG);
  const bank = clamp((bankWanted - s.bank) / (TUNING.bankRateDeg * DEG * 0.3), -1, 1);
  const vs = clamp(0.1 * (alt - s.pos.y), -6, 8);
  const pitchWanted = Math.asin(clamp(vs / Math.max(s.speed, 1), -1, 1));
  const pitch = clamp((pitchWanted - s.pitch) / (TUNING.pitchRateDeg * DEG * 0.25), -1, 1);
  const throttle = clamp(speed / TUNING.vMax + 0.05 * (speed - s.speed) + Math.sin(s.pitch), 0, 0.75);
  return { throttle, pitch, bank, flaps: false, gear: false };
}

/**
 * The scripted child: does what the co-pilot's current step says, steering by the target
 * card's arrow (the HUD's `missionArrow`), never by which leg the mission is on. Home, this
 * child flies out to the extended centreline and turns in, the way a pattern joins an
 * approach; getting there by the arrow alone (#60) is test/mission-home-arrow.test.js.
 * @param {PlaneState} s
 * @param {string} stepId
 * @param {number | null} arrowDeg the target card's arrow, degrees
 * @returns {ControlInput}
 */
function child(s, stepId, arrowDeg) {
  switch (stepId) {
    case 'throttleUp': case 'reachGreen':
      return { ...NEUTRAL_INPUT, throttle: 1, gear: true };
    case 'pullUp':
      return { ...NEUTRAL_INPUT, throttle: 1, pitch: 0.6, gear: true };
    case 'gearUp':
      return { ...holdCourse(s, s.heading, groundAhead(s, s.heading, CHILD.lookahead) + CHILD.clearance, CHILD.speed), throttle: 1 };
    case 'turnToTarget': case 'flyToTarget': case 'flyby': {
      const heading = s.heading + (arrowDeg ?? 0) * DEG;
      const dist = Math.hypot(LM.pos.x - s.pos.x, LM.pos.z - s.pos.z);
      const alt = dist < 2500 ? LM.pos.y + CHILD.flybyAlt : groundAhead(s, heading, Math.min(CHILD.lookahead, dist)) + CHILD.clearance;
      return holdCourse(s, heading, Math.max(alt, LM.pos.y + CHILD.flybyAlt), CHILD.speed);
    }
    case 'headHome': {
      // Out to a point on the extended centreline beyond the corridor, then turn in along it.
      const f = approachFrame(s.pos, s.heading);
      const join = onFinal(CHILD.joinOut);
      const onCentreline = f.toAim > 0 && Math.abs(f.across) <= APPROACH.corridorHalfWidth && Math.abs(f.headingErr) <= 60 * DEG;
      const heading = onCentreline || Math.hypot(join.x - s.pos.x, join.z - s.pos.z) < 400
        ? APPROACH.heading - clamp(0.003 * f.across, -0.6, 0.6)
        : Math.atan2(join.x - s.pos.x, join.z - s.pos.z);
      const alt = Math.max(groundAhead(s, heading, CHILD.lookahead) + CHILD.clearance, glidePathAltitude(WORLD, f.toAim));
      return holdCourse(s, heading, alt, CHILD.speed);
    }
    default:
      return landingPilot(s, stepId);
  }
}

test('scripted mission: takeoff → turn → fly to target → fly-by → home → every landing step → stamp, in the real sim', () => {
  let s = AIRPLANE.spawn(HOME_RUNWAY_START);
  let cs = createCopilot('mission', s.tick);
  /** @type {MissionState} */
  let mission = createMission('taipei101');
  /** @type {SimEvent[]} */
  const events = [];
  const visited = [stepId(cs)];
  /** @type {string[]} */
  const phases = [];
  /** @type {string | null} */
  let stamp = null;
  for (let i = 0; i < 900 / DT && stepId(cs) !== 'end'; i++) {
    const input = child(s, stepId(cs), missionArrow(mission, s));
    // The main loop's order: vehicle, co-pilot, bump reset, then the mission and the stamp.
    const out = AIRPLANE.step(s, input, CTX);
    events.push(...out.events);
    assert.ok(out.events.every((e) => e.type !== 'bump'), `no bump (on ${stepId(cs)} at ${(i * DT).toFixed(0)} s)`);
    cs = copilotStep(cs, SCRIPT, out.state, input, out.events, mission).copilot;
    s = out.state;
    stamp = stampAward(mission, out.events) ?? stamp;
    mission = missionStep(mission, s);
    if (visited[visited.length - 1] !== stepId(cs)) {
      visited.push(stepId(cs));
      phases.push(SCRIPT.mission[cs.stepIndex]?.phase ?? 'done');
    }
  }
  assert.deepEqual(visited, [...MISSION_IDS, 'end'], 'every mission step in order, then finished');
  assert.ok(phases.indexOf('landing') > phases.lastIndexOf('cruise'), 'cruise, then landing');
  assert.equal(mission.flownBy, true, 'the fly-by fired');
  assert.deepEqual(events, [{ type: 'liftoff' }, { type: 'touchdown', soft: true }], 'one liftoff, one soft touchdown, no bump');
  assert.equal(stamp, 'taipei101', 'the stamp is awarded on the touchdown after the fly-by');
  assert.equal(s.onGround, true);
  assert.ok(WORLD.runwayAt(s.pos.x, s.pos.z), `stopped on the runway (x=${s.pos.x.toFixed(0)}, z=${s.pos.z.toFixed(0)})`);
});
