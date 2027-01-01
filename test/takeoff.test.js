// Guided takeoff (slice 8, design doc Test strategy §2, §3): the real airplane takeoff script,
// the wait-for-green hint, gauge zones, the off-runway bump with its reset, the HUD, and a
// scripted child taking off inside two minutes. Everything is the real core: no mocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { GAUGE_TUNING } from '../js/vehicles/airplane/gauges.js';
import { TAKEOFF_TUNING } from '../js/vehicles/airplane/guidance.js';
import { copilotStep, createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { stepFlight } from '../js/app/flight.js';
import { renderHud } from '../js/ui/hud.js';
import { HOME_RUNWAY_START, RUNWAY, WORLD } from '../js/world/terrain.js';

/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const HIGH = { x: 0, y: TAKEOFF_TUNING.clearHeight, z: 0 };
const CTX = { world: WORLD, dt: DT };
const SCRIPT = AIRPLANE.guidance;
const FREE = SCRIPT.free;

/** @param {CopilotState} cs */
const stepId = (cs) => FREE[cs.stepIndex]?.id ?? 'end';

/**
 * @param {Partial<PlaneState>} over
 * @returns {PlaneState}
 */
const plane = (over) => ({ ...AIRPLANE.spawn(HOME_RUNWAY_START), tick: 100, ...over });

/**
 * The step the free-fly co-pilot is on after seeing `s`, starting from `from`.
 * @param {string} from
 * @param {PlaneState} s
 * @param {ControlInput} [input]
 */
function afterOne(from, s, input = NEUTRAL_INPUT) {
  const cs = { ...createCopilot('free', 0), stepIndex: FREE.findIndex((x) => x.id === from) };
  return copilotStep(cs, SCRIPT, s, input, [], null);
}

test('takeoff script: throttleUp → reachGreen → pullUp → gearUp over scripted states', () => {
  /** @type {Array<[string, Partial<PlaneState>, string]>} */
  const rows = [
    ['throttleUp', { throttle: 0.3 }, 'throttleUp'],
    ['throttleUp', { throttle: 0.95 }, 'reachGreen'],
    ['reachGreen', { throttle: 1, speed: TUNING.vRotate - 1 }, 'reachGreen'],
    ['reachGreen', { throttle: 1, speed: TUNING.vRotate }, 'pullUp'],
    ['pullUp', { throttle: 1, speed: 50 }, 'pullUp'],
    ['pullUp', { throttle: 1, speed: 50, onGround: false, vs: 3 }, 'gearUp'],
    ['gearUp', { throttle: 1, speed: 50, onGround: false, gear: true, pos: HIGH }, 'gearUp'],
    ['gearUp', { throttle: 1, speed: 50, onGround: false, gear: false, pos: { x: 0, y: TAKEOFF_TUNING.clearHeight - 1, z: 0 } }, 'gearUp'],
    ['gearUp', { throttle: 1, speed: 50, onGround: false, gear: false, pos: HIGH }, 'end'],
    ['gearUp', { throttle: 1, speed: 50, onGround: true, gear: false }, 'gearUp'],
  ];
  for (const [from, over, expected] of rows) {
    const out = afterOne(from, plane(over));
    assert.equal(stepId(out.copilot), expected, `${from} + ${JSON.stringify(over)}`);
  }
});

test('takeoff script: the first step is throttleUp, and every step rewinds to the runway start', () => {
  assert.deepEqual(FREE.map((s) => s.id), ['throttleUp', 'reachGreen', 'pullUp', 'gearUp']);
  assert.deepEqual(SCRIPT.mission.slice(0, 4).map((s) => s.id), FREE.map((s) => s.id));
  for (const step of FREE) {
    assert.equal(step.phase, 'takeoff');
    assert.equal(step.checkpoint, 'runway-start');
  }
});

test('takeoff script: pulling up before the green zone gives the wait-for-green hint', () => {
  const slow = plane({ throttle: 1, speed: TUNING.vRotate - 10 });
  const early = afterOne('reachGreen', slow, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 });
  assert.deepEqual(early.lines, [{ key: 'cp_waitForGreen', kind: 'hint' }]);
  assert.equal(stepId(early.copilot), 'reachGreen', 'the step does not move');

  const calm = afterOne('reachGreen', slow, { ...NEUTRAL_INPUT, throttle: 1 });
  assert.ok(!calm.lines.some((l) => l.key === 'cp_waitForGreen'), 'no hint without pulling up');
});

test('takeoff script: waiting repeats the prompt with its hint, and nothing fails', () => {
  let cs = createCopilot('free', 0);
  /** @type {string[]} */
  const keys = [];
  for (let tick = 0; tick <= 14 * 60; tick++) {
    const out = copilotStep(cs, SCRIPT, plane({ tick }), NEUTRAL_INPUT, [], null);
    cs = out.copilot;
    keys.push(...out.lines.map((l) => l.key));
  }
  assert.equal(stepId(cs), 'throttleUp', 'an idle child stays on the first step');
  assert.ok(keys.includes('cp_throttleUp_hint'), 'the hint came');
  assert.equal(cs.hintLevel, 2);
});

test('gauges: speed zones by phase, altitude zones near the ceiling', () => {
  /** @type {Array<[import('../types/contracts.js').Phase, number, string]>} */
  const speed = [
    ['takeoff', 0, 'red'],
    ['takeoff', TUNING.vRotate * GAUGE_TUNING.takeoffYellowFrac - 0.1, 'red'],
    ['takeoff', TUNING.vRotate * GAUGE_TUNING.takeoffYellowFrac, 'yellow'],
    ['takeoff', TUNING.vRotate - 0.1, 'yellow'],
    ['takeoff', TUNING.vRotate, 'green'],
    ['takeoff', 70, 'green'],
    ['landing', 46, 'green'],
    ['landing', 50, 'green'],
    ['landing', 53, 'yellow'],
    ['landing', 55, 'yellow'],
    ['landing', 60, 'red'],
    ['cruise', 60, 'green'],
  ];
  for (const [phase, v, zone] of speed) {
    const g = AIRPLANE.gauges(plane({ speed: v }), phase).find((x) => x.kind === 'speed');
    assert.equal(g?.zone, zone, `${phase} at ${v} m/s`);
    assert.equal(g?.value, v);
    assert.equal(g?.max, TUNING.vMax);
  }
  /** @type {Array<[number, string]>} */
  const altitude = [[0, 'green'], [1000, 'green'], [TUNING.ceiling - GAUGE_TUNING.ceilingYellow, 'yellow'], [TUNING.ceiling - GAUGE_TUNING.ceilingRed, 'red']];
  for (const [y, zone] of altitude) {
    const s = plane({ pos: { x: 0, y, z: 0 }, onGround: false });
    assert.equal(AIRPLANE.gauges(s, 'cruise').find((x) => x.kind === 'altitude')?.zone, zone, `${y} m`);
  }
});

test('rolling off the runway edge emits bump off-runway', () => {
  const edge = RUNWAY.width / 2;
  const s = plane({ pos: { x: edge - 0.05, y: 0, z: 0 }, heading: Math.PI / 2, speed: 20, throttle: 0.5 });
  const out = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 0.5 }, CTX);
  assert.deepEqual(out.events, [{ type: 'bump', reason: 'off-runway' }]);
});

test('rolling past the far end of the runway is not a bump (open question on #11)', () => {
  const s = plane({ pos: { x: 0, y: 0, z: RUNWAY.length / 2 - 0.1 }, speed: 30, throttle: 1 });
  const out = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, CTX);
  assert.ok(out.state.pos.z > RUNWAY.length / 2, 'rolled past the end');
  assert.deepEqual(out.events, []);
});

test('rolling on the runway, and lifting off, emit no bump', () => {
  const along = plane({ pos: { x: 0, y: 0, z: -100 }, speed: 30, throttle: 1 });
  assert.deepEqual(AIRPLANE.step(along, { ...NEUTRAL_INPUT, throttle: 1 }, CTX).events, []);
  const liftoff = plane({ pos: { x: 0, y: 0, z: RUNWAY.length / 2 - 5 }, speed: 45, throttle: 1 });
  assert.deepEqual(AIRPLANE.step(liftoff, { ...NEUTRAL_INPUT, throttle: 1, pitch: 1 }, CTX).events, [{ type: 'liftoff' }]);
});

test('bump reset on takeoff: off the runway puts plane, input and co-pilot back at the start', () => {
  let state = plane({ throttle: 1, speed: 20, pos: { x: 0, y: 0, z: -400 }, heading: Math.PI / 2 });
  let cs = { ...createCopilot('free', state.tick), stepIndex: 1 }; // reachGreen
  /** @type {ControlInput} */
  let input = { ...NEUTRAL_INPUT, throttle: 1 };
  let bumped = false;
  let lines = /** @type {readonly import('../types/contracts.js').CopilotLine[]} */ ([]);
  for (let i = 0; i < 600 && !bumped; i++) {
    const out = stepFlight(AIRPLANE, state, cs, input, CTX, null);
    ({ copilot: cs, input, lines } = out);
    state = /** @type {PlaneState} */ (out.state);
    bumped = out.bumped;
  }
  assert.ok(bumped, 'ran off the runway side');
  assert.equal(state.pos.x, HOME_RUNWAY_START.pos.x);
  assert.equal(state.pos.z, HOME_RUNWAY_START.pos.z);
  assert.equal(state.speed, 0);
  assert.equal(state.throttle, 0);
  assert.ok(state.onGround && state.gear);
  assert.equal(stepId(cs), 'throttleUp', 'the co-pilot rewound to the first takeoff step');
  assert.deepEqual(input, NEUTRAL_INPUT, 'the held throttle is let go');
  assert.deepEqual(lines.map((l) => l.key), ['cp_throttleUp'], 'the prompt repeats');
  // The same child is not bumped again on the next tick.
  assert.equal(stepFlight(AIRPLANE, state, cs, input, CTX, null).bumped, false);
});

test('bump reset: a landing-phase bump goes to the approach start, not the runway', () => {
  const landingIndex = SCRIPT.mission.findIndex((s) => s.id === 'touchdown');
  const cs = { ...createCopilot('mission', 0), stepIndex: landingIndex };
  // Diving at the ground off the runway: a bump on the landing step.
  const low = plane({ pos: { x: 500, y: WORLD.heightAt(500, 0) + 0.05, z: 0 }, onGround: false, pitch: -0.25, speed: 45, tick: 10 });
  const out = stepFlight(AIRPLANE, low, cs, NEUTRAL_INPUT, CTX, null);
  assert.ok(out.bumped);
  assert.notEqual(out.state.pos.z, HOME_RUNWAY_START.pos.z);
  assert.equal(out.state.onGround, false, 'back in the air on the approach');
});

test('a scripted child follows the prompts and takes off within two minutes', () => {
  let state = AIRPLANE.spawn(HOME_RUNWAY_START);
  let cs = createCopilot('free', state.tick);
  let input = NEUTRAL_INPUT;
  /** @type {string[]} */
  const seen = [stepId(cs)];
  /** @type {SimEvent[]} */
  const events = [];
  let ticks = 0;
  for (; ticks < 120 / DT && stepId(cs) !== 'end'; ticks++) {
    const id = stepId(cs);
    input = {
      throttle: 1,
      pitch: id === 'pullUp' || id === 'gearUp' ? 1 : 0, // pulls up only once told to
      bank: 0,
      flaps: false,
      gear: id === 'gearUp' ? false : true,
    };
    const out = AIRPLANE.step(state, input, CTX);
    events.push(...out.events);
    state = out.state;
    cs = copilotStep(cs, SCRIPT, state, input, out.events, null).copilot;
    if (seen[seen.length - 1] !== stepId(cs)) seen.push(stepId(cs));
  }
  assert.deepEqual(seen, ['throttleUp', 'reachGreen', 'pullUp', 'gearUp', 'end']);
  assert.ok(ticks * DT < 120, `took off in ${(ticks * DT).toFixed(1)} s`);
  assert.deepEqual(events.filter((e) => e.type === 'bump'), [], 'no bump on the runway');
  assert.ok(events.some((e) => e.type === 'liftoff'));
});

/** A tiny fake DOM: the HUD only creates elements, sets classes and attributes, and replaces children. */
function fakeHud() {
  let created = 0;
  const doc = {
    createElement: () => {
      created++;
      const el = {
        className: '', children: /** @type {unknown[]} */ ([]), attrs: /** @type {Record<string, string>} */ ({}),
        style: /** @type {Record<string, string>} */ ({}),
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
        replaceChildren(/** @type {unknown[]} */ ...c) { this.children = c; },
      };
      return el;
    },
  };
  const root = {
    ownerDocument: doc, children: /** @type {any[]} */ ([]),
    replaceChildren(/** @type {any[]} */ ...c) { this.children = c; },
    get created() { return created; },
  };
  return root;
}

test('hud: draws each gauge with its zone class and fill, and redraws nothing when unchanged', () => {
  const root = fakeHud();
  const gauges = AIRPLANE.gauges(plane({ speed: 10 }), 'takeoff');
  renderHud(/** @type {any} */ (root), gauges, null);
  assert.deepEqual(root.children.map((c) => c.className), ['gauge gauge-speed gauge-red', 'gauge gauge-altitude gauge-green']);
  const meter = root.children[0];
  assert.equal(meter.attrs['role'], 'meter');
  assert.equal(meter.attrs['aria-valuenow'], '10');

  const made = root.created;
  renderHud(/** @type {any} */ (root), gauges, null);
  assert.equal(root.created, made, 'same readings, no DOM work');

  renderHud(/** @type {any} */ (root), AIRPLANE.gauges(plane({ speed: TUNING.vRotate + 5 }), 'takeoff'), null);
  assert.equal(root.children[0].className, 'gauge gauge-speed gauge-green', 'zone follows the reading');
});

test('hud: aria-valuenow follows every reading, even when the fill and zone do not change', () => {
  const root = fakeHud();
  const draw = (/** @type {number} */ value, max = 1500) =>
    renderHud(/** @type {any} */ (root), [{ kind: 'altitude', value, max, zone: 'green' }], null);
  draw(300);
  const meter = root.children[0];
  const made = root.created;

  draw(307); // 7 m of 1500 m: same rounded percent, same zone
  assert.equal(meter.attrs['aria-valuenow'], '307');
  assert.equal(root.children[0], meter, 'the gauge is updated in place');
  assert.equal(root.created, made, 'no element is rebuilt');

  draw(307, 1510); // same percent against a new maximum
  assert.equal(root.children[0].attrs['aria-valuemax'], '1510');
});
