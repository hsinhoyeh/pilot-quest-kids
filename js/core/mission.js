// mission.js — target choice, direction arrow, fly-by and stamp award. Pure.
// Free fly never creates a MissionState (design doc, component 4), so a null mission is
// the whole of "no goal, no failure": every function here treats null as "nothing to do".

import { APPROACH, approachFrame, inApproachCorridor } from '../world/approach.js';
import { LANDMARKS } from '../world/landmarks.js';
import { RUNWAY } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */

/** The home runway's middle: where the arrow points once the fly-by is done. */
export const HOME_POS = /** @type {const} */ ({ x: 0, y: 0, z: 0 });

/**
 * The far end of the approach corridor: on the extended centreline, `corridorLength` before
 * the aim point. Home, the arrow points here until the plane is on the approach (#60): in the
 * corridor, or above or on the runway strip from the aim point to the north end (see
 * `onApproach`). So it leads a child coming in from a fly-by to the corridor first, to join
 * the one-way approach from the south.
 */
export const APPROACH_FAR_END = Object.freeze({
  x: 0,
  y: 0,
  // toAim from z = 0 is the aim point's z.
  z: approachFrame(HOME_POS, APPROACH.heading).toAim - APPROACH.corridorLength,
});

/**
 * @param {LandmarkId} target
 * @returns {MissionState}
 */
export function createMission(target) {
  return { target, flownBy: false, heading: 'landmark', awarded: null };
}

/**
 * The first landmark in `order` without a stamp. When every landmark has a stamp it
 * loops to the next one (by how many stamps there are), which celebrates but adds nothing.
 * @param {readonly string[]} stamps
 * @param {readonly LandmarkId[]} order
 * @returns {LandmarkId}
 */
export function pickTarget(stamps, order) {
  const fresh = order.find((id) => !stamps.includes(id));
  if (fresh !== undefined) return fresh;
  return order[stamps.length % Math.max(order.length, 1)] ?? 'taipei101';
}

/**
 * @param {LandmarkId} id
 * @returns {Landmark | null}
 */
export function landmarkById(id) {
  return LANDMARKS.find((l) => l.id === id) ?? null;
}

/**
 * Where the mission wants the pilot to go now: the landmark, then home.
 * @param {MissionState} mission
 * @returns {Vec3}
 */
export function targetPos(mission) {
  if (mission.heading === 'home') return HOME_POS;
  return landmarkById(mission.target)?.pos ?? HOME_POS;
}

/**
 * Bearing to the target relative to the heading, in degrees (-180..180):
 * 0 ahead, +90 to the right, -90 to the left, 180 behind. Heading 0 faces +z and
 * heading π/2 faces +x, as in the flight model.
 * @param {BaseVehicleState} state
 * @param {Vec3} target
 * @returns {number}
 */
export function arrow(state, target) {
  const bearing = Math.atan2(target.x - state.pos.x, target.z - state.pos.z);
  let rel = ((bearing - state.heading) * 180) / Math.PI;
  rel = ((rel % 360) + 360) % 360; // 0..360
  return rel > 180 ? rel - 360 : rel;
}

/**
 * Whether the plane is on the approach or past it over the runway: in the approach corridor,
 * or above or on the runway itself between the aim point (where the corridor ends) and the
 * runway's north end, so the arrow does not swing back to the corridor's far end during the
 * flare and the rollout. Only the runway's own width counts: a plane over the field but off
 * the runway is not lined up, and pointing it at the runway middle would keep it circling
 * there instead of leading it to the corridor (#65 review, B1).
 * @param {BaseVehicleState} state
 * @returns {boolean}
 */
function onApproach(state) {
  if (inApproachCorridor(state)) return true;
  const f = approachFrame(state.pos, state.heading);
  return f.toAim <= 0 && f.toAim >= -(RUNWAY.length - APPROACH.aimAlong)
    && Math.abs(f.across) <= RUNWAY.width / 2;
}

/**
 * Where the target card's arrow points (#60): the landmark, then home. Home it points at the
 * far end of the approach corridor until the plane is on the approach, then at the runway,
 * because landing is one way only (from the south) and the landing steps start in the corridor.
 * @param {MissionState} mission
 * @param {BaseVehicleState} state
 * @returns {Vec3}
 */
export function arrowTarget(mission, state) {
  if (mission.heading === 'home' && !onApproach(state)) return APPROACH_FAR_END;
  return targetPos(mission);
}

/**
 * The arrow for the HUD, or null in free fly (no mission, so no arrow). `targetOf` says where
 * it points: the airplane's `arrowTarget` by default; the ship passes its own, which leads to
 * the target landmark's dock (#70).
 * @param {MissionState | null} mission
 * @param {BaseVehicleState} state
 * @param {(mission: MissionState, state: BaseVehicleState) => Vec3} [targetOf]
 * @returns {number | null}
 */
export function missionArrow(mission, state, targetOf = arrowTarget) {
  return mission === null ? null : arrow(state, targetOf(mission, state));
}

/**
 * Fires the fly-by once: in the air, inside the landmark's radius and below its
 * `flybyAltMax`, the mission turns to the home runway. Anything else changes nothing.
 * @param {MissionState} mission
 * @param {BaseVehicleState} state
 * @returns {MissionState}
 */
export function missionStep(mission, state) {
  if (mission.flownBy || mission.heading !== 'landmark' || state.onGround) return mission;
  const lm = landmarkById(mission.target);
  if (lm === null) return mission;
  const dist = Math.hypot(state.pos.x - lm.pos.x, state.pos.z - lm.pos.z);
  const alt = state.pos.y - lm.pos.y;
  if (dist > lm.radius || alt > lm.flybyAltMax) return mission;
  return { ...mission, flownBy: true, heading: 'home' };
}

/**
 * The landmark just flown by between two mission states, for the celebration and fact.
 * @param {MissionState | null} before
 * @param {MissionState | null} after
 * @returns {Landmark | null}
 */
export function flybyLandmark(before, after) {
  if (before === null || after === null || before.flownBy || !after.flownBy) return null;
  return landmarkById(after.target);
}

/**
 * The landmark to stamp, once per flight, and null in free fly. The airplane: after a soft
 * touchdown that follows a fly-by. The ship (#72): on a soft dock at the target's ship pad,
 * `docked{at}` with `at` the mission's target; the ship fires `docked` on every soft berth
 * entry at any pad, so a dock at another pad awards nothing.
 * @param {MissionState | null} mission
 * @param {readonly SimEvent[]} events
 * @returns {LandmarkId | null}
 */
export function stampAward(mission, events) {
  if (mission === null || mission.awarded !== null) return null;
  if (events.some((e) => e.type === 'docked' && e.at === mission.target)) return mission.target;
  if (!mission.flownBy) return null;
  return events.some((e) => e.type === 'touchdown') ? mission.target : null;
}
