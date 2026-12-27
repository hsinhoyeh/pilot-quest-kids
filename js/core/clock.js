// clock.js — the fixed-timestep accumulator and render interpolation. Pure.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */

/** Fixed simulation timestep, in seconds. */
export const DT = 1 / 60;
/** Most fixed steps run per frame, so a slow tablet slows down instead of spiralling. */
export const MAX_STEPS_PER_FRAME = 5;
/** Longest frame time accepted, in seconds. */
export const MAX_FRAME_DT = 0.1;

/** Tolerance so a frame of exactly n·DT counts as n steps despite rounding. */
const EPS = 1e-9;

/**
 * How many fixed steps to run this frame, and the time carried to the next one.
 * The frame time is clamped to [0, MAX_FRAME_DT]; past MAX_STEPS_PER_FRAME the
 * backlog is dropped (the game slows down) and only the sub-step fraction carries.
 * @param {number} acc seconds carried over from the last frame
 * @param {number} frameDt seconds since the last frame
 * @returns {{ readonly steps: number; readonly acc: number }}
 */
export function accumulate(acc, frameDt) {
  const total = acc + Math.min(Math.max(frameDt, 0), MAX_FRAME_DT);
  const n = Math.floor(total / DT + EPS);
  const rest = Math.max(total - n * DT, 0);
  if (n > MAX_STEPS_PER_FRAME) return { steps: MAX_STEPS_PER_FRAME, acc: rest };
  return { steps: n, acc: rest };
}

/**
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
const mix = (a, b, t) => a + (b - a) * t;

/**
 * The state drawn between two fixed steps. Heading takes the short way across ±π;
 * fields that are not continuous (tick, onGround, ...) come from `next`.
 * @template {BaseVehicleState} S
 * @param {S} prev
 * @param {S} next
 * @param {number} alpha 0..1
 * @returns {S}
 */
export function lerpState(prev, next, alpha) {
  let dh = next.heading - prev.heading;
  dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
  return {
    ...next,
    pos: {
      x: mix(prev.pos.x, next.pos.x, alpha),
      y: mix(prev.pos.y, next.pos.y, alpha),
      z: mix(prev.pos.z, next.pos.z, alpha),
    },
    heading: prev.heading + dh * alpha,
    pitch: mix(prev.pitch, next.pitch, alpha),
    bank: mix(prev.bank, next.bank, alpha),
    speed: mix(prev.speed, next.speed, alpha),
  };
}
