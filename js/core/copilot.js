// copilot.js — the generic, data-driven co-pilot state machine. No vehicle knowledge. Pure.
//
// Rules (design doc, component 3):
//  - one step is current; it advances, one step per call, when its `done` holds
//  - waiting past `hintAfterS` repeats the prompt with its hint; `hintLevel` caps at 2
//  - a `wrong` detector, watched every tick, gives a corrective hint the tick it turns on (then
//    once a second while it holds), and never moves the step
//  - a bump rewinds to the first step of the run that shares the step's checkpoint; a step's
//    `onBump` hook can name another step instead, and that step's run is rewound to (#64)
//  - a step's `back` hook (go-around) can send the machine back to a named earlier step;
//    it is checked after a bump and before `done`, and anything but an earlier step is ignored
//  - there is no failure transition: nothing here ends, scores or locks the machine
//
// `lines` is what the bubble should show now. It is non-empty on an event (step entered,
// hint level up, bump) and on a refresh each second from entering a step (the first call
// included, so the opening prompt shows); the bubble
// keeps showing the last non-empty batch. Time is counted in vehicle ticks, never a clock.
// Go-around (landing phase) is airplane knowledge: the landing script supplies it as `back`.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').CopilotLine} CopilotLine */
/** @typedef {import('../../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */

import { DT } from './clock.js';

/** Longest the machine stays quiet before it re-shows its current line, in ticks. */
const REFRESH_TICKS = Math.round(1 / DT);
/** @typedef {import('../../types/contracts.js').SimEvent} SimEvent */

/**
 * @param {'mission' | 'free'} mode
 * @param {number} tick the vehicle tick the script starts on
 * @returns {CopilotState}
 */
export function createCopilot(mode, tick) {
  return { mode, stepIndex: 0, enteredTick: tick, hintLevel: 0 };
}

/**
 * @template {BaseVehicleState} S
 * @param {CopilotState} cs
 * @param {import('../../types/contracts.js').GuidanceScript<S>} script
 * @param {S} vehicleState
 * @param {ControlInput} input
 * @param {readonly SimEvent[]} events
 * @param {MissionState | null} mission
 * @returns {{ readonly copilot: CopilotState; readonly lines: readonly CopilotLine[] }}
 */
export function copilotStep(cs, script, vehicleState, input, events, mission) {
  const steps = script[cs.mode];
  const current = steps[cs.stepIndex];
  if (current === undefined) return { copilot: cs, lines: [] }; // finished, or a silent script

  const tick = vehicleState.tick;

  if (events.some((e) => e.type === 'bump')) {
    const named = current.onBump?.(vehicleState, events) ?? null;
    const from = named === null ? -1 : steps.findIndex((s) => s.id === named);
    const index = checkpointStart(steps, from < 0 ? cs.stepIndex : from);
    const target = steps[index] ?? current;
    return {
      copilot: { ...cs, stepIndex: index, enteredTick: tick, hintLevel: 0, wrongKey: null },
      lines: [promptLine(target)],
    };
  }

  const backIndex = earlierIndex(steps, cs.stepIndex, current.back?.(vehicleState, input) ?? null);
  const backTo = backIndex === null ? undefined : steps[backIndex];
  if (backIndex !== null && backTo !== undefined) {
    return {
      copilot: { ...cs, stepIndex: backIndex, enteredTick: tick, hintLevel: 0, wrongKey: null },
      lines: [promptLine(backTo)],
    };
  }

  if (current.done(vehicleState, mission)) {
    const next = steps[cs.stepIndex + 1];
    const copilot = { ...cs, stepIndex: cs.stepIndex + 1, enteredTick: tick, hintLevel: /** @type {const} */ (0), wrongKey: null };
    /** @type {CopilotLine} */
    const praise = { key: 'cp_praise', kind: 'praise' };
    return { copilot, lines: next === undefined ? [praise] : [praise, promptLine(next)] };
  }

  const waited = Math.max(0, tick - cs.enteredTick);
  const level = hintLevelAfter(current.hintAfterS, waited, cs.hintLevel);
  // `wrong` is watched every tick, so an action shorter than a refresh interval is still seen.
  const wrongKey = current.wrong?.(vehicleState, input) ?? null;
  const turned = wrongKey !== (cs.wrongKey ?? null);
  const copilot = level === cs.hintLevel && !turned ? cs : { ...cs, hintLevel: level, wrongKey };

  if (level > cs.hintLevel) return { copilot, lines: currentLines(current, level) };
  if (wrongKey !== null && (turned || waited % REFRESH_TICKS === 0)) {
    return { copilot, lines: [{ key: wrongKey, kind: 'hint' }] };
  }
  if (waited % REFRESH_TICKS === 0) return { copilot, lines: currentLines(current, level) };
  return { copilot, lines: [] };
}

/**
 * The co-pilot after the vehicle hit a building: on the same step (a crash is no bump, so there is
 * no rewind), with its wait and hints started again. `lines` is the step's prompt, or nothing once
 * the script is finished; the caller puts the building's "oops" line before it.
 * @template {BaseVehicleState} S
 * @param {CopilotState} cs
 * @param {import('../../types/contracts.js').GuidanceScript<S>} script
 * @param {number} tick the vehicle tick of the crash
 * @returns {{ readonly copilot: CopilotState; readonly lines: readonly CopilotLine[] }}
 */
export function copilotAfterCrash(cs, script, tick) {
  const current = script[cs.mode][cs.stepIndex];
  return {
    copilot: { ...cs, enteredTick: tick, hintLevel: 0, wrongKey: null },
    lines: current === undefined ? [] : [promptLine(current)],
  };
}

/**
 * The checkpoint a bump resets the vehicle to: the checkpoint of the step the machine is on
 * (call it after `copilotStep` has rewound on the bump; the run it rewinds within shares one
 * checkpoint). A finished script, or a step with none, gives 'none'. The composition root
 * passes this to `VehicleModule.resetAfterBump`, so the plane and the co-pilot cannot disagree.
 * @template {BaseVehicleState} S
 * @param {CopilotState} cs
 * @param {import('../../types/contracts.js').GuidanceScript<S>} script
 * @returns {import('../../types/contracts.js').Checkpoint}
 */
export function bumpCheckpoint(cs, script) {
  return script[cs.mode][cs.stepIndex]?.checkpoint ?? 'none';
}

/**
 * Index of the first step in the contiguous run, ending at `index`, that shares the step's
 * checkpoint. A step with no checkpoint stays where it is.
 * @param {readonly import('../../types/contracts.js').GuidanceStep<any>[]} steps
 * @param {number} index
 * @returns {number}
 */
function checkpointStart(steps, index) {
  const kind = steps[index]?.checkpoint;
  if (kind === undefined || kind === 'none') return index;
  let start = index;
  while (start > 0 && steps[start - 1]?.checkpoint === kind) start--;
  return start;
}

/**
 * Index of the nearest step before `index` whose id is `id`, or null when there is none.
 * @param {readonly import('../../types/contracts.js').GuidanceStep<any>[]} steps
 * @param {number} index
 * @param {string | null} id
 * @returns {number | null}
 */
function earlierIndex(steps, index, id) {
  if (id === null) return null;
  for (let i = index - 1; i >= 0; i--) if (steps[i]?.id === id) return i;
  return null;
}

/**
 * The hint level is monotonic within a step: one level per `hintAfterS` waited, capped at 2.
 * A non-positive `hintAfterS` means the step never hints.
 * @param {number} hintAfterS
 * @param {number} waitedTicks
 * @param {0 | 1 | 2} now
 * @returns {0 | 1 | 2}
 */
function hintLevelAfter(hintAfterS, waitedTicks, now) {
  if (!(hintAfterS > 0)) return now;
  const due = Math.min(2, Math.floor((waitedTicks * DT) / hintAfterS + 1e-9));
  const level = Math.max(now, due);
  return level >= 2 ? 2 : level >= 1 ? 1 : 0;
}

/**
 * @param {import('../../types/contracts.js').GuidanceStep<any>} step
 * @returns {CopilotLine}
 */
function promptLine(step) {
  return { key: step.promptKey, kind: 'prompt' };
}

/**
 * @param {import('../../types/contracts.js').GuidanceStep<any>} step
 * @param {0 | 1 | 2} level
 * @returns {readonly CopilotLine[]}
 */
function currentLines(step, level) {
  return level === 0 ? [promptLine(step)] : [promptLine(step), { key: step.hintKey, kind: 'hint' }];
}
