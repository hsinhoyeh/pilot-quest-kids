// dynamics.js — arcade flight model for the airplane. Pure and deterministic.
// Slice 3: throttle, ground roll, liftoff and pitch-driven climb. Slice 7 adds bank
// and the assists (level, no stall, ceiling, world edge); slice 11 classifies ground
// contact (touchdown and bumps). resetAfterBump is still a stub until then.
//
// Axes: x east, y up, z north (metres). Heading is radians clockwise from north,
// so heading 0 rolls along +z and heading π/2 along +x. Pitch is radians, + = nose up.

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
  g: 9.81,               // m/s²
  speedTau: 20,          // s, time constant of speed toward throttle × vMax (the drag)
  pitchRateDeg: 10,      // °/s of nose movement at full pitch input
  pitchInputMin: 0.1,    // pitch input above this counts as "pulling up" for liftoff
});

const DEG = Math.PI / 180;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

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
  const { dt, world } = ctx;
  const maxPitch = TUNING.maxPitchDeg * DEG;
  const pitchIn = clamp(input.pitch, -1, 1);
  const throttle = clamp(input.throttle, 0, 1);

  /** @type {SimEvent[]} */
  const events = [];
  let onGround = s.onGround;
  let pitch = s.pitch;
  if (onGround) {
    // Liftoff needs rotate speed (checked on the speed entering this step) and nose-up input.
    if (s.speed >= TUNING.vRotate && pitchIn > TUNING.pitchInputMin) {
      onGround = false;
      events.push({ type: 'liftoff' });
      pitch = clamp(pitchIn * TUNING.pitchRateDeg * DEG * dt, 0, maxPitch);
    } else {
      pitch = 0;
    }
  } else {
    pitch = clamp(pitch + pitchIn * TUNING.pitchRateDeg * DEG * dt, -maxPitch, maxPitch);
  }

  const accel = (throttle * TUNING.vMax - s.speed) / TUNING.speedTau - TUNING.g * Math.sin(pitch);
  const speed = Math.max(s.speed + accel * dt, 0);
  const ground = speed * Math.cos(pitch);
  const x = s.pos.x + Math.sin(s.heading) * ground * dt;
  const z = s.pos.z + Math.cos(s.heading) * ground * dt;
  const floor = world.heightAt(x, z);
  let vs = onGround ? 0 : speed * Math.sin(pitch);
  let y = onGround ? floor : s.pos.y + vs * dt;
  if (!onGround && y <= floor) {
    // Back on the ground. Slice 11 classifies this contact (touchdown or bump).
    y = floor;
    vs = 0;
    pitch = 0;
    onGround = true;
  }

  return {
    state: {
      ...s,
      pos: { x, y, z },
      pitch,
      speed,
      vs,
      onGround,
      throttle,
      flaps: input.flaps,
      gear: input.gear,
      tick: s.tick + 1,
    },
    events,
  };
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
