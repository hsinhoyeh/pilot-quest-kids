// flight.js — one fixed step of the flight: the vehicle, then the co-pilot, then the bump
// reset (design doc, main loop steps 3 and 4). Pure: the composition root owns the loop and
// the DOM, this owns the order, so the plane and the co-pilot cannot disagree on a bump.

import { bumpCheckpoint, copilotStep } from '../core/copilot.js';
import { NEUTRAL_INPUT } from '../core/input-map.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').CopilotLine} CopilotLine */
/** @typedef {import('../../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').StepContext} StepContext */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */

/**
 * @param {VehicleModule} module
 * @param {BaseVehicleState} state
 * @param {CopilotState} copilot
 * @param {ControlInput} input
 * @param {StepContext} ctx
 * @param {MissionState | null} mission
 * @returns {{
 *   readonly state: BaseVehicleState; readonly copilot: CopilotState; readonly input: ControlInput;
 *   readonly lines: readonly CopilotLine[]; readonly bumped: boolean;
 * }} on a bump the vehicle is reset to the co-pilot's checkpoint and the held input is let go
 */
export function stepFlight(module, state, copilot, input, ctx, mission) {
  const out = module.step(state, input, ctx);
  const co = copilotStep(copilot, module.guidance, out.state, input, out.events, mission);
  if (!out.events.some((e) => e.type === 'bump')) {
    return { state: out.state, copilot: co.copilot, input, lines: co.lines, bumped: false };
  }
  const checkpoint = bumpCheckpoint(co.copilot, module.guidance);
  return {
    state: module.resetAfterBump(out.state, checkpoint, ctx.world),
    copilot: co.copilot,
    input: NEUTRAL_INPUT,
    lines: co.lines,
    bumped: true,
  };
}
