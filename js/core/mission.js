// mission.js — target choice, direction arrow, fly-by and stamp award. Pure.
// STUB (slice 1): neutral values only. Slice 10 implements the mission.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */

/**
 * @param {LandmarkId} target
 * @returns {MissionState}
 */
export function createMission(target) {
  return { target, flownBy: false, heading: 'landmark', awarded: null };
}

/**
 * The first landmark in `order` without a stamp, looping when all are stamped.
 * @param {readonly string[]} stamps
 * @param {readonly LandmarkId[]} order
 * @returns {LandmarkId}
 */
export function pickTarget(stamps, order) {
  void stamps;
  return order[0] ?? 'taipei101';
}

/**
 * Bearing to the target relative to the heading, in degrees (-180..180).
 * @param {BaseVehicleState} state
 * @param {Vec3} targetPos
 * @returns {number}
 */
export function arrow(state, targetPos) {
  void state; void targetPos;
  return 0;
}

/**
 * @param {MissionState} mission
 * @param {BaseVehicleState} state
 * @returns {MissionState}
 */
export function missionStep(mission, state) {
  void state;
  return mission;
}

/**
 * The landmark to stamp, only after a soft touchdown that follows a fly-by.
 * @param {MissionState | null} mission
 * @param {readonly SimEvent[]} events
 * @returns {LandmarkId | null}
 */
export function stampAward(mission, events) {
  void mission; void events;
  return null;
}
