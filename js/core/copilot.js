// copilot.js — the generic, data-driven co-pilot state machine. No vehicle knowledge. Pure.
// STUB (slice 1): never advances and says nothing. Slice 5 implements the engine.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').CopilotLine} CopilotLine */
/** @typedef {import('../../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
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
  void script; void vehicleState; void input; void events; void mission;
  return { copilot: cs, lines: [] };
}
