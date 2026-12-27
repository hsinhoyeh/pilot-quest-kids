// Co-pilot engine tests (design doc, Test strategy §3, the "engine:" rows). They run on a
// fake 3-step script so the engine is proven with no airplane knowledge in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { copilotStep, createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} S */
/** @typedef {import('../types/contracts.js').GuidanceStep<S>} Step */
/** @typedef {import('../types/contracts.js').GuidanceScript<S>} Script */
/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

/** @type {ControlInput} */
const INPUT = { throttle: 0, pitch: 0, bank: 0, flaps: false, gear: false };

/**
 * @param {number} tick
 * @param {number} speed
 * @returns {S}
 */
function state(tick, speed = 0) {
  return { pos: { x: 0, y: 0, z: 0 }, heading: 0, pitch: 0, bank: 0, speed, onGround: true, tick };
}

/**
 * @param {string} id
 * @param {number} speedNeeded the step is done once speed reaches this
 * @param {Step['checkpoint']} checkpoint
 * @param {Pick<Step, 'promptKey' | 'hintKey'>} keys
 * @param {Partial<Step>} [extra]
 * @returns {Step}
 */
function step(id, speedNeeded, checkpoint, keys, extra = {}) {
  return {
    id, phase: 'takeoff', icon: id, hintAfterS: 2, checkpoint, ...keys,
    done: (s) => s.speed >= speedNeeded,
    ...extra,
  };
}

// The fake script borrows three real string keys: the type only accepts real ones.
/** @type {Script} */
const FAKE = {
  free: [],
  mission: [
    step('x', 10, 'runway-start', { promptKey: 'cp_throttleUp', hintKey: 'cp_throttleUp_hint' }),
    step('y', 20, 'runway-start', { promptKey: 'cp_reachGreen', hintKey: 'cp_reachGreen_hint' }),
    step('z', 30, 'none', { promptKey: 'cp_pullUp', hintKey: 'cp_pullUp_hint' }, {
      wrong: (s) => (s.speed < 25 ? 'cp_waitForGreen' : null),
      // The backward-transition hook (#23): full throttle sends the machine back to y.
      back: (_s, input) => (input.throttle > 0.8 ? 'y' : null),
    }),
  ],
};

/** @param {readonly { key: string }[]} lines */
const keys = (lines) => lines.map((l) => l.key);

test('engine: starts on step 0 and shows its prompt', () => {
  const cs = createCopilot('mission', 0);
  const out = copilotStep(cs, FAKE, state(0), INPUT, [], null);
  assert.equal(out.copilot.stepIndex, 0);
  assert.deepEqual(keys(out.lines), ['cp_throttleUp']);
  assert.equal(out.lines[0]?.kind, 'prompt');
});

test('engine: a step advances only when its done predicate holds', () => {
  let cs = createCopilot('mission', 0);
  for (let tick = 1; tick <= 5; tick++) {
    cs = copilotStep(cs, FAKE, state(tick, 9.9), INPUT, [], null).copilot;
    assert.equal(cs.stepIndex, 0, 'not done, not advanced');
  }
  const out = copilotStep(cs, FAKE, state(6, 10), INPUT, [], null);
  assert.equal(out.copilot.stepIndex, 1);
  assert.equal(out.copilot.enteredTick, 6);
  assert.equal(out.copilot.hintLevel, 0);
  assert.deepEqual(out.lines.map((l) => l.kind), ['praise', 'prompt']);
  assert.equal(out.lines[1]?.key, 'cp_reachGreen');
});

test('engine: one step per call, in order, through the whole script, then silent', () => {
  let cs = createCopilot('mission', 0);
  const seen = [];
  for (let tick = 1; tick <= 6; tick++) {
    const out = copilotStep(cs, FAKE, state(tick, 100), INPUT, [], null);
    cs = out.copilot;
    seen.push(cs.stepIndex);
  }
  assert.deepEqual(seen, [1, 2, 3, 3, 3, 3]);
  const after = copilotStep(cs, FAKE, state(500, 100), INPUT, [], null);
  assert.deepEqual(after.lines, [], 'finished script says nothing');
  assert.equal(after.copilot.stepIndex, 3);
});

test('engine: waiting past hintAfterS repeats the prompt as a hint and caps hintLevel at 2', () => {
  let cs = createCopilot('mission', 0);
  const secondsToTick = (/** @type {number} */ s) => Math.round(s / DT);
  const probe = (/** @type {number} */ seconds) => {
    const out = copilotStep(cs, FAKE, state(secondsToTick(seconds)), INPUT, [], null);
    cs = out.copilot;
    return out;
  };
  assert.equal(probe(1.9).copilot.hintLevel, 0);
  const first = probe(2.0);
  assert.equal(first.copilot.hintLevel, 1);
  assert.deepEqual(keys(first.lines), ['cp_throttleUp', 'cp_throttleUp_hint']);
  assert.equal(first.lines[1]?.kind, 'hint');
  assert.equal(probe(3.0).copilot.hintLevel, 1);
  assert.equal(probe(4.0).copilot.hintLevel, 2);
  assert.equal(probe(60).copilot.hintLevel, 2, 'capped at 2');
  assert.equal(cs.stepIndex, 0, 'waiting never moves the step');
});

test('engine: a wrong action gives its corrective hint and never moves the step', () => {
  const cs = { ...createCopilot('mission', 0), stepIndex: 2 };
  const out = copilotStep(cs, FAKE, state(60, 24), INPUT, [], null); // z is wrong below speed 25
  assert.deepEqual(keys(out.lines), ['cp_waitForGreen']);
  assert.equal(out.lines[0]?.kind, 'hint');
  assert.equal(out.copilot.stepIndex, 2);
});

test('engine: bump rewinds to the first step of the checkpoint run and repeats its prompt', () => {
  let cs = createCopilot('mission', 0);
  cs = copilotStep(cs, FAKE, state(1, 15), INPUT, [], null).copilot; // on y (runway-start)
  assert.equal(cs.stepIndex, 1);
  /** @type {SimEvent[]} */
  const bump = [{ type: 'bump', reason: 'off-runway' }];
  const out = copilotStep(cs, FAKE, state(200, 0), INPUT, bump, null);
  assert.equal(out.copilot.stepIndex, 0, 'back to the start of the runway-start run');
  assert.equal(out.copilot.enteredTick, 200);
  assert.equal(out.copilot.hintLevel, 0);
  assert.deepEqual(keys(out.lines), ['cp_throttleUp']);
  assert.equal(out.lines[0]?.kind, 'prompt');
});

test('engine: bump on a step with no checkpoint stays on that step and repeats its prompt', () => {
  const cs = { ...createCopilot('mission', 0), stepIndex: 2, hintLevel: /** @type {const} */ (2) };
  /** @type {SimEvent[]} */
  const bump = [{ type: 'bump', reason: 'terrain' }];
  const out = copilotStep(cs, FAKE, state(300, 0), INPUT, bump, null);
  assert.equal(out.copilot.stepIndex, 2);
  assert.equal(out.copilot.hintLevel, 0);
  assert.deepEqual(keys(out.lines), ['cp_pullUp']);
});

test('engine: no transition anywhere leads to failure', () => {
  /** @type {SimEvent[]} */
  const events = [
    { type: 'liftoff' }, { type: 'touchdown', soft: true },
    { type: 'bump', reason: 'off-runway' }, { type: 'bump', reason: 'hard-landing' },
    { type: 'bump', reason: 'gear-up' }, { type: 'bump', reason: 'terrain' },
  ];
  const speeds = [0, 12, 22, 28, 40];
  const ticks = [0, 1, 119, 120, 121, 240, 241, 100000];
  /** @type {ControlInput[]} */
  const inputs = [INPUT, { ...INPUT, throttle: 1 }];
  const total = FAKE.mission.length;
  for (let stepIndex = 0; stepIndex <= total; stepIndex++) {
    for (const hintLevel of /** @type {const} */ ([0, 1, 2])) {
      for (const ev of events) {
        for (const speed of speeds) {
          for (const tick of ticks) {
            for (const input of inputs) {
            for (const mission of [null, { target: /** @type {const} */ ('fuji'), flownBy: false, heading: /** @type {const} */ ('landmark'), awarded: null }]) {
              const cs = { mode: /** @type {const} */ ('mission'), stepIndex, enteredTick: 0, hintLevel };
              const out = copilotStep(cs, FAKE, state(tick, speed), input, [ev], mission);
              const where = `step ${stepIndex} hint ${hintLevel} ${JSON.stringify(ev)} speed ${speed} tick ${tick}`;
              assert.equal(out.copilot.mode, 'mission', where);
              assert.ok(Number.isInteger(out.copilot.stepIndex), where);
              assert.ok(out.copilot.stepIndex >= 0 && out.copilot.stepIndex <= total, `${where}: step in range`);
              assert.ok([0, 1, 2].includes(out.copilot.hintLevel), `${where}: hint level`);
              assert.ok(out.lines.every((l) => l.kind === 'prompt' || l.kind === 'hint' || l.kind === 'praise'), where);
              if (out.copilot.stepIndex < stepIndex) {
                // Backwards only on a bump, or when the step's own back hook names an earlier step.
                const back = FAKE.mission[stepIndex]?.back?.(state(tick, speed), input) ?? null;
                const backIndex = FAKE.mission.findIndex((st) => st.id === back);
                assert.ok(
                  ev.type === 'bump' || (back !== null && out.copilot.stepIndex === backIndex),
                  `${where} throttle ${input.throttle}: only a bump or a back hook moves the machine backwards`,
                );
              }
            }
            }
          }
        }
      }
    }
  }
});

test('free mode with an empty script is silent forever', () => {
  const cs = createCopilot('free', 0);
  const out = copilotStep(cs, FAKE, state(10, 100), INPUT, [{ type: 'bump', reason: 'terrain' }], null);
  assert.deepEqual(out.lines, []);
  assert.equal(out.copilot.stepIndex, 0);
});

test('engine: periodic refresh re-shows the current line, wrong hint over the prompt', () => {
  const cs = { ...createCopilot('mission', 0), stepIndex: 2 };
  const quiet = copilotStep(cs, FAKE, state(1, 28), INPUT, [], null);
  assert.deepEqual(quiet.lines, [], 'no event, no refresh tick: nothing new to show');
  const refresh = copilotStep(cs, FAKE, state(60, 28), INPUT, [], null);
  assert.deepEqual(keys(refresh.lines), ['cp_pullUp'], 'refresh one second after entering');
  const refreshWrong = copilotStep(cs, FAKE, state(60, 20), INPUT, [], null);
  assert.deepEqual(keys(refreshWrong.lines), ['cp_waitForGreen']);
});

test('engine: a wrong action held for under a second still gives its hint on the first tick, then stays quiet until the refresh', () => {
  let cs = { ...createCopilot('mission', 0), stepIndex: 2 };
  /** @type {Record<number, string[]>} */
  const seen = {};
  for (let tick = 1; tick <= 180; tick++) {
    const speed = tick >= 70 && tick <= 99 ? 20 : 28; // z is wrong below 25: held for ticks 70-99 only
    const out = copilotStep(cs, FAKE, state(tick, speed), INPUT, [], null);
    cs = out.copilot;
    if (out.lines.length > 0) seen[tick] = keys(out.lines);
  }
  assert.deepEqual(seen[70], ['cp_waitForGreen'], 'hint on the first tick the detector turns non-null');
  assert.equal(seen[71], undefined, 'no repeat before the refresh');
  assert.equal(seen[99], undefined);
  assert.deepEqual(seen[60], ['cp_pullUp'], 'refresh shows the prompt while the action is right');
  assert.deepEqual(seen[180], ['cp_pullUp', 'cp_pullUp_hint'], 'at 180 the step is on hint level 1, shown on refresh');
  assert.equal(cs.stepIndex, 2, 'wrong never moves the step');
});

test('engine: a wrong action that persists is refreshed once a second (before the first hint level), and re-fires when it turns again', () => {
  let cs = { ...createCopilot('mission', 0), stepIndex: 2 };
  /** @type {number[]} */
  const ticks = [];
  for (let tick = 1; tick <= 119; tick++) {
    const speed = tick <= 100 ? 20 : tick <= 110 ? 28 : 20;
    const out = copilotStep(cs, FAKE, state(tick, speed), INPUT, [], null);
    cs = out.copilot;
    if (out.lines.some((l) => l.key === 'cp_waitForGreen')) ticks.push(tick);
  }
  assert.deepEqual(ticks, [1, 60, 111]);
});

test('engine: a back hook moves the machine back to the named earlier step and repeats its prompt (#23)', () => {
  const cs = { ...createCopilot('mission', 0), stepIndex: 2, hintLevel: /** @type {const} */ (2) };
  const out = copilotStep(cs, FAKE, state(400, 28), { ...INPUT, throttle: 1 }, [], null);
  assert.equal(out.copilot.stepIndex, 1, 'back to y');
  assert.equal(out.copilot.enteredTick, 400);
  assert.equal(out.copilot.hintLevel, 0);
  assert.deepEqual(keys(out.lines), ['cp_reachGreen']);
  assert.equal(out.lines[0]?.kind, 'prompt');
});

test('engine: a back hook wins over done on the same tick, and a bump wins over the back hook', () => {
  const cs = { ...createCopilot('mission', 0), stepIndex: 2 };
  const both = copilotStep(cs, FAKE, state(10, 100), { ...INPUT, throttle: 1 }, [], null);
  assert.equal(both.copilot.stepIndex, 1, 'z is done at speed 100, but the back hook fires first');
  /** @type {SimEvent[]} */
  const bump = [{ type: 'bump', reason: 'hard-landing' }];
  const bumped = copilotStep(cs, FAKE, state(10, 100), { ...INPUT, throttle: 1 }, bump, null);
  assert.equal(bumped.copilot.stepIndex, 2, 'bump on a no-checkpoint step stays, the back hook is not consulted');
});

test('engine: a back hook naming the current, a later or an unknown step is ignored', () => {
  /** @type {Script} */
  const odd = {
    free: [],
    mission: [
      step('a', 10, 'none', { promptKey: 'cp_throttleUp', hintKey: 'cp_throttleUp_hint' }, { back: () => 'c' }),
      step('b', 20, 'none', { promptKey: 'cp_reachGreen', hintKey: 'cp_reachGreen_hint' }, { back: () => 'b' }),
      step('c', 30, 'none', { promptKey: 'cp_pullUp', hintKey: 'cp_pullUp_hint' }, { back: () => 'nope' }),
    ],
  };
  for (const stepIndex of [0, 1, 2]) {
    const cs = { ...createCopilot('mission', 0), stepIndex };
    const out = copilotStep(cs, odd, state(5, 0), INPUT, [], null);
    assert.equal(out.copilot.stepIndex, stepIndex, `step ${stepIndex} stays`);
  }
});
