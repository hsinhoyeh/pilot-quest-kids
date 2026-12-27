// dynamics.js — arcade flight model for the airplane. Pure and deterministic.
// STUB (slice 1): TUNING holds the design doc's provisional numbers; step returns the
// state unchanged with no events. Slice 3 implements ground roll and liftoff,
// slice 7 the assists, slice 11 ground contact.

/** @typedef {import('../../../types/contracts.js').BumpReason} BumpReason */
/** @typedef {import('../../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */
/** @typedef {import('../../../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../../types/contracts.js').StepContext} StepContext */
/** @typedef {import('../../../types/contracts.js').WorldQuery} WorldQuery */

/** Every tunable number in one table (design doc, component 2). Provisional. */
export const TUNING = Object.freeze({
  vMax: 90,              // m/s at full throttle
  vRotate: 40,           // m/s, liftoff possible from here
  vMinAir: 32,           // m/s, airborne speed floor (no stall)
  maxPitchDeg: 15,
  maxBankDeg: 30,
  levelTau: 0.8,         // s, level-assist time constant
  ceiling: 1500,         // m
  edgeMargin: 1000,      // m from the world edge where assist turns back
  softSinkMax: 3,        // m/s
  softSpeedMax: 55,      // m/s
});

/**
 * @param {SpawnPoint} at
 * @returns {PlaneState}
 */
export function spawnPlane(at) {
  return {
    pos: at.pos,
    heading: at.heading,
    pitch: 0,
    bank: 0,
    speed: at.speed ?? 0,
    onGround: !at.airborne,
    tick: 0,
    vs: 0,
    throttle: 0,
    flaps: false,
    gear: true,
  };
}

/**
 * One fixed step. Never mutates its arguments.
 * @param {PlaneState} s
 * @param {ControlInput} input
 * @param {StepContext} ctx
 * @returns {{ readonly state: PlaneState; readonly events: readonly SimEvent[] }}
 */
export function stepPlane(s, input, ctx) {
  void input; void ctx;
  return { state: s, events: [] };
}

/**
 * A calm checkpoint state after a bump.
 * @param {PlaneState} s
 * @param {BumpReason} reason
 * @param {WorldQuery} world
 * @returns {PlaneState}
 */
export function resetAfterBump(s, reason, world) {
  void reason; void world;
  return s;
}
