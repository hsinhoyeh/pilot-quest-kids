// guidance.js — the airplane's co-pilot scripts (design doc, component 3). Pure data.
// Step ids, phases, keys and checkpoints are final. Slice 8: the takeoff steps are real.
// Slice 11: the landing steps are real, with go-around as their `back` hook. #58: the cruise
// steps are real, driven by the mission state (target, flownBy, heading home).

import { approachFrame, inApproachCorridor } from '../../world/approach.js';
import { arrow, landmarkById, targetPos } from '../../core/mission.js';
import { WORLD, heightAt } from '../../world/terrain.js';
import { TUNING, atRunway } from './dynamics.js';

/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../../types/contracts.js').StringKey} StringKey */
/** @typedef {import('../../../types/contracts.js').GuidanceStep<PlaneState>} PlaneStep */
/** @typedef {import('../../../types/contracts.js').GuidanceScript<PlaneState>} PlaneScript */

const HINT_AFTER_S = 6;

/**
 * Height above the ground under the plane, in metres.
 * @param {PlaneState} s
 * @returns {number}
 */
const agl = (s) => s.pos.y - heightAt(s.pos.x, s.pos.z);

/** Takeoff thresholds, provisional like TUNING and tuned in playtest. */
export const TAKEOFF_TUNING = Object.freeze({
  throttleFull: 0.9,   // throttleUp is done at or above this throttle
  clearHeight: 25,     // m above the ground: gearUp is done with the gear up and this high
});

/**
 * @param {string} id
 * @param {StringKey} promptKey
 * @param {StringKey} hintKey
 * @param {PlaneStep['done']} done
 * @param {PlaneStep['wrong']} [wrong]
 * @returns {PlaneStep}
 */
function takeoff(id, promptKey, hintKey, done, wrong) {
  const step = { id, phase: /** @type {const} */ ('takeoff'), icon: id, promptKey, hintKey, hintAfterS: HINT_AFTER_S, checkpoint: /** @type {const} */ ('runway-start'), done };
  return wrong ? { ...step, wrong } : step;
}

const TAKEOFF = [
  takeoff('throttleUp', 'cp_throttleUp', 'cp_throttleUp_hint', (s) => s.throttle >= TAKEOFF_TUNING.throttleFull),
  // Pulling up before the speed gauge is green does nothing yet: say so, never fail.
  takeoff('reachGreen', 'cp_reachGreen', 'cp_reachGreen_hint', (s) => s.speed >= TUNING.vRotate,
    (s, input) => (input.pitch > TUNING.pitchInputMin && s.speed < TUNING.vRotate ? 'cp_waitForGreen' : null)),
  takeoff('pullUp', 'cp_pullUp', 'cp_pullUp_hint', (s) => !s.onGround),
  takeoff('gearUp', 'cp_gearUp', 'cp_gearUp_hint', (s) => !s.onGround && !s.gear && agl(s) >= TAKEOFF_TUNING.clearHeight),
];

/** Cruise thresholds (#58), provisional like TUNING and tuned in playtest. */
export const CRUISE_TUNING = Object.freeze({
  turnToTargetDeg: 20,     // turnToTarget is done with the target card's arrow within this of ahead
  flyToTargetRadii: 3,     // flyToTarget is done within this many landmark radii of the target
});

/**
 * @param {string} id
 * @param {StringKey} promptKey
 * @param {StringKey} hintKey
 * @param {PlaneStep['done']} done
 * @returns {PlaneStep}
 */
function cruise(id, promptKey, hintKey, done) {
  return { id, phase: 'cruise', icon: id, promptKey, hintKey, hintAfterS: HINT_AFTER_S, checkpoint: 'none', done };
}

/**
 * Horizontal distance from the plane to the mission's landmark, or Infinity without one.
 * @param {PlaneState} s
 * @param {MissionState} m
 * @returns {number}
 */
function toLandmark(s, m) {
  const lm = landmarkById(m.target);
  return lm === null ? Infinity : Math.hypot(s.pos.x - lm.pos.x, s.pos.z - lm.pos.z);
}

/**
 * A bad landing on or beside the runway while heading home (hard, or gear up; a wrong-way landing,
 * say) starts the approach again, like any other bad landing (#64). A roll off the side edge and a
 * bump anywhere else keep the step.
 * @type {NonNullable<PlaneStep['onBump']>}
 */
const restartApproach = (s, events) =>
  events.some((e) => e.type === 'bump' && (e.reason === 'hard-landing' || e.reason === 'gear-up'))
    && atRunway(s, WORLD) ? 'slowDown' : null;

// A null mission never advances a cruise step. Once the fly-by has fired, every earlier
// cruise step is done, so a child who got there early is never held on a stale prompt: the
// machine catches up one step per tick, with praise for each.
const CRUISE = [
  cruise('turnToTarget', 'cp_turnToTarget', 'cp_turnToTarget_hint', (s, m) => m !== null
    && (m.flownBy || Math.abs(arrow(s, targetPos(m))) <= CRUISE_TUNING.turnToTargetDeg)),
  cruise('flyToTarget', 'cp_flyToTarget', 'cp_flyToTarget_hint', (s, m) => m !== null
    && (m.flownBy || toLandmark(s, m) <= CRUISE_TUNING.flyToTargetRadii * (landmarkById(m.target)?.radius ?? 0))),
  cruise('flyby', 'cp_flyby', 'cp_flyby_hint', (_s, m) => m !== null && m.flownBy),
  // Done on the approach, so the landing steps (and their approach-start checkpoint) begin on
  // the tick the glide path marker shows: the marker and the landing phase agree.
  {
    ...cruise('headHome', 'cp_headHome', 'cp_headHome_hint', (s, m) => m !== null && m.flownBy && inApproachCorridor(s)),
    onBump: restartApproach,
  },
];

/** Landing thresholds, provisional like TUNING and tuned in playtest. */
export const LANDING_TUNING = Object.freeze({
  approachSpeedMax: 50,      // m/s: slowDown is done at or below this (soft limit is 55)
  lineUpAcrossMax: 30,       // m from the centreline
  lineUpHeadingMaxDeg: 10,   // ° from the runway direction
  flareHeight: 15,           // m above the ground: descend hands over to touchdown here
  flareDistanceMax: 600,     // m before the aim point: ...but only this close to the runway
  stopSpeed: 5,              // m/s on the ground counts as stopped
  goAroundThrottle: 0.8,     // throttle above this while climbing is a go-around (design S6)
});

const DEG = Math.PI / 180;

/**
 * Throttle above 0.8 while climbing in the air. Uses the state's throttle, which is the
 * input the step just applied.
 * @param {PlaneState} s
 * @returns {boolean}
 */
const goingAround = (s) => !s.onGround && s.vs > 0 && s.throttle > LANDING_TUNING.goAroundThrottle;

/**
 * Go-around: back to lineUp. The engine ignores it on steps at or before lineUp.
 * @param {PlaneState} s
 * @param {import('../../../types/contracts.js').ControlInput} input
 * @returns {string | null}
 */
const goAround = (s, input) =>
  !s.onGround && s.vs > 0 && input.throttle > LANDING_TUNING.goAroundThrottle ? 'lineUp' : null;

/**
 * @param {string} id
 * @param {StringKey} promptKey
 * @param {StringKey} hintKey
 * @param {PlaneStep['done']} done
 * @param {PlaneStep['back']} [back]
 * @returns {PlaneStep}
 */
function landing(id, promptKey, hintKey, done, back) {
  const step = { id, phase: /** @type {const} */ ('landing'), icon: id, promptKey, hintKey, hintAfterS: HINT_AFTER_S, checkpoint: /** @type {const} */ ('approach-start'), done };
  return back ? { ...step, back } : step;
}

const LANDING = [
  landing('slowDown', 'cp_slowDown', 'cp_slowDown_hint', (s) => s.speed <= LANDING_TUNING.approachSpeedMax),
  landing('gearDown', 'cp_gearDown', 'cp_gearDown_hint', (s) => s.gear),
  landing('flaps', 'cp_flaps', 'cp_flaps_hint', (s) => s.flaps),
  // Not done while the child is still going around, so the prompt holds on lineUp.
  landing('lineUp', 'cp_lineUp', 'cp_lineUp_hint', (s) => {
    const f = approachFrame(s.pos, s.heading);
    return !s.onGround && !goingAround(s) && f.toAim > 0
      && Math.abs(f.across) <= LANDING_TUNING.lineUpAcrossMax
      && Math.abs(f.headingErr) <= LANDING_TUNING.lineUpHeadingMaxDeg * DEG;
  }),
  landing('descend', 'cp_descend', 'cp_descend_hint', (s) =>
    approachFrame(s.pos, s.heading).toAim <= LANDING_TUNING.flareDistanceMax && agl(s) <= LANDING_TUNING.flareHeight,
  goAround),
  landing('touchdown', 'cp_touchdown', 'cp_touchdown_hint', (s) => s.onGround, goAround),
  landing('stop', 'cp_stop', 'cp_stop_hint', (s) => s.onGround && s.speed <= LANDING_TUNING.stopSpeed, goAround),
];

/**
 * Mission: takeoff, cruise, landing. Free fly: takeoff steps only, then silent.
 * @type {PlaneScript}
 */
export const AIRPLANE_GUIDANCE = {
  mission: [...TAKEOFF, ...CRUISE, ...LANDING],
  free: [...TAKEOFF],
};
