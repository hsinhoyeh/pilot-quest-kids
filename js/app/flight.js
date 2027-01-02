// flight.js — one fixed step of the flight: the vehicle, then the co-pilot, then the bump
// reset (design doc, main loop steps 3 and 4). Pure: the composition root owns the loop and
// the DOM, this owns the order, so the plane and the co-pilot cannot disagree on a bump.
// Slice 12: stepMission is the mission's part of the same step (fly-by, then stamp award).
// #72: flightOver says when the vehicle has stopped, so a flight with a stamp can end.

import { bumpCheckpoint, copilotStep } from '../core/copilot.js';
import { NEUTRAL_INPUT } from '../core/input-map.js';
import { flybyLandmark, missionStep, stampAward } from '../core/mission.js';
import { LANDING_TUNING } from '../vehicles/airplane/guidance.js';
import { DOCKING_TUNING } from '../vehicles/ship/guidance.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').CopilotLine} CopilotLine */
/** @typedef {import('../../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../../types/contracts.js').CrashHit} CrashHit */
/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').SimEvent} SimEvent */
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
 *   readonly lines: readonly CopilotLine[]; readonly bumped: boolean; readonly events: readonly SimEvent[];
 *   readonly crash: { readonly hit: CrashHit; readonly pose: BaseVehicleState } | null;
 * }} `events` are the vehicle's events for this step; on a bump the vehicle is reset to the co-pilot's checkpoint and the held input is let go.
 *   `crash` is the building hit in this step and the last pose clear of it (building-crash.md); null until slice C4 adds the check
 */
export function stepFlight(module, state, copilot, input, ctx, mission) {
  const out = module.step(state, input, ctx);
  const co = copilotStep(copilot, module.guidance, out.state, input, out.events, mission);
  if (!out.events.some((e) => e.type === 'bump')) {
    return { state: out.state, copilot: co.copilot, input, lines: co.lines, bumped: false, events: out.events, crash: null };
  }
  const checkpoint = bumpCheckpoint(co.copilot, module.guidance);
  return {
    state: module.resetAfterBump(out.state, checkpoint, ctx.world, mission),
    copilot: co.copilot,
    input: NEUTRAL_INPUT,
    lines: co.lines,
    bumped: true,
    events: out.events,
    crash: null,
  };
}

/**
 * The mission's part of one fixed step, after `stepFlight` (design doc, main loop steps 3
 * and 5): the fly-by, then the stamp, awarded once (`stampAward`: a soft touchdown after the
 * fly-by, or the ship's soft dock at the target).
 * Free fly (a null mission) does nothing. Saving the award is the caller's (it is IO).
 * @param {MissionState | null} mission
 * @param {BaseVehicleState} state the vehicle after the step
 * @param {readonly SimEvent[]} events the vehicle's events in the step
 * @returns {{ readonly mission: MissionState | null; readonly flyby: Landmark | null; readonly award: LandmarkId | null }}
 *   `flyby` the landmark just flown by, `award` the landmark just stamped
 */
export function stepMission(mission, state, events) {
  if (mission === null) return { mission, flyby: null, award: null };
  const next = missionStep(mission, state);
  const award = stampAward(next, events);
  return { mission: award === null ? next : { ...next, awarded: award }, flyby: flybyLandmark(mission, next), award };
}

/**
 * Whether the vehicle has come to a stop, the end of a flight once its stamp is won (main
 * loop step 5): the airplane on the ground at its stop step's speed, the ship at its stop
 * step's speed (#72; it is always afloat, and it stops in the berth after a soft dock).
 * @param {VehicleModule} module
 * @param {BaseVehicleState} state
 * @returns {boolean}
 */
export function flightOver(module, state) {
  if (module.id === 'ship') return state.speed <= DOCKING_TUNING.stopSpeed;
  return state.onGround && state.speed <= LANDING_TUNING.stopSpeed;
}
