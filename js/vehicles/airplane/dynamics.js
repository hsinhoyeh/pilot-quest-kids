// dynamics.js — arcade flight model for the airplane. Pure and deterministic.
// Slice 3: throttle, ground roll, liftoff and pitch-driven climb. Slice 7 adds bank
// and the assists (level, no stall, ceiling, world edge). Slice 11: classifyContact
// turns a landing contact into touchdown{soft} or a bump, and resetAfterBump returns
// the calm checkpoint state, keyed by the co-pilot's checkpoint (#34). Slice 8: rolling
// off the runway on the ground is a bump too.
//
// Axes: x east, y up, z north (metres). Heading is radians clockwise from north,
// so heading 0 rolls along +z and heading π/2 along +x. Pitch is radians, + = nose up.

import { approachStart } from '../../world/approach.js';
import { HOME_RUNWAY_START } from '../../world/terrain.js';

/** @typedef {import('../../../types/contracts.js').Checkpoint} Checkpoint */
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
  recoverHeight: 300,    // m above the ground where a bump on a no-checkpoint (cruise) step resumes
  recoverMargin: 50,     // m above the world's highest ground that the same reset never goes below
  recoverSpeed: 46,      // m/s there: slow, but well above the no-stall floor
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
  if (s.onGround && onGround && world.runwayAt(x, z) === null && world.runwayAt(0, z) !== null) {
    // Still rolling, but off the runway's side edge (the centreline at this z is on it): a
    // gentle bump. Rolling past either end is not one yet, see the open question on #11.
    const roll = classifyContact({ airborne: false, sink: 0, gear: input.gear, onRunway: false, speed });
    if (roll) events.push(roll);
  }
  let vs = onGround ? 0 : speed * Math.sin(pitch);
  let y = onGround ? floor : s.pos.y + vs * dt;
  if (!onGround && y <= floor) {
    // Back on the ground: a touchdown or a bump, judged on the sink rate before the contact.
    const contact = classifyContact({
      airborne: true, sink: Math.max(0, -vs), gear: input.gear, onRunway: world.runwayAt(x, z) !== null, speed,
    });
    if (contact) events.push(contact);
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
 * Ground contact, classified (design doc, component 2). The first matching row wins:
 *
 * | Contact                                                        | Result               |
 * |----------------------------------------------------------------|----------------------|
 * | landing on the runway, gear down, sink ≤ 3 m/s, speed ≤ 55 m/s | `touchdown{soft}`    |
 * | landing with the sink rate (or the speed) too high             | `bump{hard-landing}` |
 * | landing with the gear up                                       | `bump{gear-up}`      |
 * | landing off the runway                                         | `bump{terrain}`      |
 * | rolling off the runway on the ground                           | `bump{off-runway}`   |
 * | rolling on the runway                                          | no event             |
 *
 * @param {{ readonly airborne: boolean; readonly sink: number; readonly gear: boolean; readonly onRunway: boolean; readonly speed: number }} c
 *   `airborne`: the wheels were off the ground before this contact; `sink` m/s downward.
 * @returns {SimEvent | null}
 */
export function classifyContact(c) {
  if (!c.airborne) return c.onRunway ? null : { type: 'bump', reason: 'off-runway' };
  if (c.sink > TUNING.softSinkMax || c.speed > TUNING.softSpeedMax) return { type: 'bump', reason: 'hard-landing' };
  if (!c.gear) return { type: 'bump', reason: 'gear-up' };
  if (!c.onRunway) return { type: 'bump', reason: 'terrain' };
  return { type: 'touchdown', soft: true };
}

/**
 * A calm state after a bump: level, gear down and slow. Keyed by the checkpoint the co-pilot
 * rewound to (`bumpCheckpoint`), not by the bump reason, so plane and co-pilot agree (#34):
 * - 'runway-start' (takeoff steps): back on the runway start, stopped
 * - 'approach-start' (landing steps): the start of the approach, airborne
 * - 'none' (cruise steps, or a finished script): the co-pilot stays on its step, so the plane
 *   stays where it was, facing the same way, airborne again `recoverHeight` above the ground, and never below `maxHeight + recoverMargin`
 *   so a ridge ahead cannot catch it again (#40)
 * Ticks keep counting.
 * @param {PlaneState} s
 * @param {Checkpoint} checkpoint
 * @param {WorldQuery} world
 * @returns {PlaneState}
 */
export function resetAfterBump(s, checkpoint, world) {
  /** @type {SpawnPoint} */
  let at;
  if (checkpoint === 'runway-start') {
    const { x, z } = HOME_RUNWAY_START.pos;
    at = { ...HOME_RUNWAY_START, pos: { x, y: world.heightAt(x, z), z } };
  } else if (checkpoint === 'approach-start') {
    at = approachStart(world);
  } else {
    const { x, z } = s.pos;
    // Absolute clearance: a level plane that is only 300 m above the foot of a ridge hits the slope.
    const y = Math.max(world.heightAt(x, z) + TUNING.recoverHeight, world.maxHeight + TUNING.recoverMargin);
    at = { pos: { x, y, z }, heading: s.heading, airborne: true, speed: TUNING.recoverSpeed };
  }
  return { ...spawnPlane(at), tick: s.tick };
}
