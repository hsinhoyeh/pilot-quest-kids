// guidance.js — the airplane's co-pilot scripts (design doc, component 3). Pure data.
// STUB (slice 1): step ids, phases, keys and checkpoints are final; every `done`
// predicate is false and `wrong` detects nothing. Slices 8, 10 and 11 fill them in.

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

const LANDING = [
  stub('slowDown', 'landing', 'cp_slowDown', 'cp_slowDown_hint', 'approach-start'),
  stub('gearDown', 'landing', 'cp_gearDown', 'cp_gearDown_hint', 'approach-start'),
  stub('flaps', 'landing', 'cp_flaps', 'cp_flaps_hint', 'approach-start'),
  stub('lineUp', 'landing', 'cp_lineUp', 'cp_lineUp_hint', 'approach-start'),
  stub('descend', 'landing', 'cp_descend', 'cp_descend_hint', 'approach-start'),
  stub('touchdown', 'landing', 'cp_touchdown', 'cp_touchdown_hint', 'approach-start'),
  stub('stop', 'landing', 'cp_stop', 'cp_stop_hint', 'approach-start'),
];

/**
 * Mission: takeoff, cruise, landing. Free fly: takeoff steps only, then silent.
 * @type {PlaneScript}
 */
export const AIRPLANE_GUIDANCE = {
  mission: [...TAKEOFF, ...CRUISE, ...LANDING],
  free: [...TAKEOFF],
};
