// guidance.js — the airplane's co-pilot scripts (design doc, component 3). Pure data.
// STUB (slice 1): step ids, phases, keys and checkpoints are final; every `done`
// predicate is false and `wrong` detects nothing. Slices 8 and 10 fill in takeoff and
// cruise. Slice 11: the landing steps are real, with go-around as their `back` hook.

import { approachFrame } from '../../world/approach.js';
import { heightAt } from '../../world/terrain.js';

/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').Phase} Phase */
/** @typedef {import('../../../types/contracts.js').StringKey} StringKey */
/** @typedef {import('../../../types/contracts.js').GuidanceStep<PlaneState>} PlaneStep */
/** @typedef {import('../../../types/contracts.js').GuidanceScript<PlaneState>} PlaneScript */

const HINT_AFTER_S = 6;

/**
 * @param {string} id
 * @param {Phase} phase
 * @param {StringKey} promptKey
 * @param {StringKey} hintKey
 * @param {PlaneStep['checkpoint']} checkpoint
 * @returns {PlaneStep}
 */
function stub(id, phase, promptKey, hintKey, checkpoint) {
  return {
    id, phase, icon: id, promptKey, hintKey, hintAfterS: HINT_AFTER_S, checkpoint,
    done: () => false,
    wrong: () => null,
  };
}

const TAKEOFF = [
  stub('throttleUp', 'takeoff', 'cp_throttleUp', 'cp_throttleUp_hint', 'runway-start'),
  stub('reachGreen', 'takeoff', 'cp_reachGreen', 'cp_reachGreen_hint', 'runway-start'),
  stub('pullUp', 'takeoff', 'cp_pullUp', 'cp_pullUp_hint', 'runway-start'),
  stub('gearUp', 'takeoff', 'cp_gearUp', 'cp_gearUp_hint', 'runway-start'),
];

const CRUISE = [
  stub('turnToTarget', 'cruise', 'cp_turnToTarget', 'cp_turnToTarget_hint', 'none'),
  stub('flyToTarget', 'cruise', 'cp_flyToTarget', 'cp_flyToTarget_hint', 'none'),
  stub('flyby', 'cruise', 'cp_flyby', 'cp_flyby_hint', 'none'),
  stub('headHome', 'cruise', 'cp_headHome', 'cp_headHome_hint', 'none'),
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

/**
 * Height above the ground under the plane, in metres.
 * @param {PlaneState} s
 * @returns {number}
 */
const agl = (s) => s.pos.y - heightAt(s.pos.x, s.pos.z);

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
