// dynamics.js — arcade flight model for the airplane. Pure and deterministic.
// Slice 3: throttle, ground roll, liftoff and pitch-driven climb. Slice 7: bank turns
// the heading, and the assists: level (released controls decay to level), no stall (an
// airborne speed floor with the nose lowering near it), ceiling and world edge. Slice 11: classifyContact
// turns a landing contact into touchdown{soft} or a bump, and resetAfterBump returns
// the calm checkpoint state, keyed by the co-pilot's checkpoint (#34). Slice 8: rolling
// off the runway on the ground is a bump too. #271: on the ground the heading eases back to the
// runway direction by itself, so a slightly crooked landing stays on the runway.
//
// Axes: x east, y up, z north (metres). Heading is radians clockwise from north,
// so heading 0 rolls along +z and heading π/2 along +x. Pitch is radians, + = nose up.

import { approachStart } from '../../world/approach.js';
import { HOME_RUNWAY_START, WATER_LEVEL } from '../../world/terrain.js';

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
  edgeMargin: 1000,      // m from the world edge where assist turns back, at least; more when fast (edgeZone)
  softSinkMax: 3,        // m/s
  softSpeedMax: 55,      // m/s
  g: 9.81,               // m/s²
  speedTau: 20,          // s, time constant of speed toward throttle × vMax (the drag)
  pitchRateDeg: 10,      // °/s of nose movement at full pitch input
  pitchInputMin: 0.1,    // pitch input above this counts as "pulling up" for liftoff
  recoverHeight: 300,    // m above the ground where a bump on a no-checkpoint (cruise) step resumes
  recoverMargin: 50,     // m above world.maxHeight (no ground is higher) that the same reset never goes below
  recoverSpeed: 46,      // m/s there: slow, but well above the no-stall floor
  runwaySideMargin: 10,  // m past the runway's side edges where a no-checkpoint bump still counts as on the runway (#46)
  bankRateDeg: 45,       // °/s of roll at full bank input
  kTurn: 3,              // yaw rate = kTurn·g·tan(bank)/speed: full bank turns 16°/s at 60 m/s
  levelInputMin: 0.05,   // |pitch| or |bank| input at or below this counts as released (level assist)
  stallMargin: 6,        // m/s above vMinAir where the nose-up limit starts shrinking to level
  noseDownRateDeg: 5,    // °/s the nose lowers by itself (no stall, ceiling)
  ceilingBand: 100,      // m above the ceiling where the nose-up limit reaches -maxPitch
  edgeTurnDeg: 45,       // heading error to the centre that gets full assist bank near the edge
  edgeSpare: 100,        // m the fastest turn back still leaves before the world edge (#51)
  rolloutTau: 1,         // s, time constant of the heading easing back to the runway direction on the ground (#271)
  rolloutRateDeg: 10,    // °/s, the fastest that easing turns
});

/** A tuning table of TUNING's shape, any numbers: TUNING itself, or a model's merged table. */
/** @typedef {{ readonly [K in keyof typeof TUNING]: number }} PlaneTuning */

const DEG = Math.PI / 180;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * @param {number} a radians
 * @returns {number} the same angle in (-π, π]; unchanged when already in range
 */
function wrap(a) {
  if (a > Math.PI) return a - 2 * Math.PI;
  if (a <= -Math.PI) return a + 2 * Math.PI;
  return a;
}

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
 * The airplane's fixed-step functions, closed over a tuning table (vehicle models, component 2):
 * today's bodies, reading `tuning` where they read the module's TUNING. A model passes its merged
 * table (`{ ...TUNING, ...spec.feel }`); the exports below are the factory applied to TUNING
 * itself, so the default airplane runs exactly the functions it always ran.
 * @param {PlaneTuning} tuning
 */
export function createPlaneDynamics(tuning) {
  /**
   * One step of an attitude angle: driven by the input, or decaying to level when the input is
   * released (level assist, time constant `levelTau`), then clamped to ±max.
   * @param {number} angle radians
   * @param {number} input -1..1
   * @param {number} rate radians per second at full input
   * @param {number} max radians
   * @param {number} dt
   * @returns {number}
   */
  function attitude(angle, input, rate, max, dt) {
    const next = Math.abs(input) > tuning.levelInputMin
      ? angle + input * rate * dt
      : angle * Math.exp(-dt / tuning.levelTau);
    return clamp(next, -max, max);
  }

  /**
   * The highest the nose may point (radians) at this speed and altitude: level at the no-stall
   * floor, rising to full over `stallMargin`, and below level above the ceiling.
   * @param {number} speed
   * @param {number} y
   * @returns {number}
   */
  function noseLimit(speed, y) {
    const maxPitch = tuning.maxPitchDeg * DEG;
    const stall = maxPitch * clamp((speed - tuning.vMinAir) / tuning.stallMargin, 0, 1);
    const ceiling = -maxPitch * clamp((y - tuning.ceiling) / tuning.ceilingBand, 0, 1);
    return Math.min(stall, y > tuning.ceiling ? ceiling : maxPitch);
  }

  /**
   * How far in from the world edge the assist starts turning back at this speed (#51). At
   * full assist bank the plane turns on a circle of radius R = v²/(kTurn·g·tan(maxBank)), so
   * R grows with the square of the speed: about 480 m at 90 m/s, 1,170 m at the 141 m/s a
   * sustained dive reaches. The worst case is heading straight into a corner: the centre is
   * then right behind, and the half circle back carries the plane (1 + √½)·R further out
   * along one axis. Add the straight run while the bank rolls in (a full roll over, from the
   * opposite bank, at bankRate) and `edgeSpare`. Never less than `edgeMargin`, so at cruise
   * and below (up to about 88 m/s) the zone is the fixed 1 km it always was.
   * @param {number} speed m/s
   * @returns {number} metres in from the edge
   */
  function edgeZone(speed) {
    const maxBank = tuning.maxBankDeg * DEG;
    const radius = speed * speed / (tuning.kTurn * tuning.g * Math.tan(maxBank));
    const rollIn = speed * 2 * tuning.maxBankDeg / tuning.bankRateDeg;
    return Math.max(tuning.edgeMargin, (1 + Math.SQRT1_2) * radius + rollIn + tuning.edgeSpare);
  }

  /**
   * The bank input the world-edge assist gives within `edgeZone(speed)` of the edge, turning
   * the plane toward the centre; null farther in, where the pilot's input stands.
   * @param {PlaneState} s
   * @param {WorldQuery} world
   * @returns {number | null}
   */
  function edgeAssist(s, world) {
    const { x, z } = s.pos;
    if (Math.max(Math.abs(x), Math.abs(z)) <= world.halfSize - edgeZone(s.speed)) return null;
    const err = wrap(Math.atan2(-x, -z) - s.heading);
    return clamp(err / (tuning.edgeTurnDeg * DEG), -1, 1);
  }

  /**
   * The heading on the ground after one step (#271): eased back to the runway direction, whichever
   * way along the runway is nearer (a landing from the north rolls out south), by at most
   * `rolloutRateDeg`. The pilot's bank input plays no part. The plane is only ever rolling after a
   * takeoff start, which faces along the runway already (no turn at all), or a soft touchdown: any
   * other contact is a bump and a reset.
   * @param {number} heading
   * @param {number} dt
   * @returns {number}
   */
  function rolloutHeading(heading, dt) {
    let off = wrap(heading - HOME_RUNWAY_START.heading);
    if (Math.abs(off) > Math.PI / 2) off = wrap(off - Math.PI);
    const most = tuning.rolloutRateDeg * DEG * dt;
    return wrap(heading - clamp(off * (1 - Math.exp(-dt / tuning.rolloutTau)), -most, most));
  }

  /**
   * One fixed step. Never mutates its arguments.
   * @param {PlaneState} s
   * @param {ControlInput} input
   * @param {StepContext} ctx
   * @returns {{ readonly state: PlaneState; readonly events: readonly SimEvent[] }}
   */
  function stepPlane(s, input, ctx) {
    const { dt, world } = ctx;
    const maxPitch = tuning.maxPitchDeg * DEG;
    const pitchIn = clamp(input.pitch, -1, 1);
    const throttle = clamp(input.throttle, 0, 1);

    /** @type {SimEvent[]} */
    const events = [];
    let onGround = s.onGround;
    let pitch = s.pitch;
    let bank = 0;
    let heading = s.heading;
    /** @type {number | null} */
    let edge = null;
    if (onGround) {
      // Liftoff needs rotate speed (checked on the speed entering this step) and nose-up input.
      if (s.speed >= tuning.vRotate && pitchIn > tuning.pitchInputMin) {
        onGround = false;
        events.push({ type: 'liftoff' });
        pitch = clamp(pitchIn * tuning.pitchRateDeg * DEG * dt, 0, maxPitch);
      } else {
        pitch = 0;
        heading = rolloutHeading(heading, dt);
      }
    } else {
      pitch = attitude(s.pitch, pitchIn, tuning.pitchRateDeg * DEG, maxPitch, dt);
      // No stall and ceiling: the nose cannot rise past the limit, and above it lowers gently.
      const limit = noseLimit(s.speed, s.pos.y);
      if (pitch > limit) pitch = Math.min(pitch, Math.max(limit, s.pitch - tuning.noseDownRateDeg * DEG * dt));
      edge = edgeAssist(s, world);
      const bankIn = edge ?? clamp(input.bank, -1, 1);
      bank = attitude(s.bank, bankIn, tuning.bankRateDeg * DEG, tuning.maxBankDeg * DEG, dt);
    }

    let accel = (throttle * tuning.vMax - s.speed) / tuning.speedTau - tuning.g * Math.sin(pitch);
    // In the edge zone, while the plane still heads outward (its velocity has a component away
    // from the centre), it does not speed up: a dive holds its speed, so the turn back it started
    // at this speed stays inside the edgeZone it started from (#51). Once it points inward again
    // the throttle works as anywhere else (#96).
    if (edge !== null && Math.sin(s.heading) * s.pos.x + Math.cos(s.heading) * s.pos.z > 0) accel = Math.min(accel, 0);
    // No stall: in the air the speed never falls below vMinAir.
    const speed = Math.max(s.speed + accel * dt, onGround ? 0 : tuning.vMinAir);
    if (!onGround) heading = wrap(heading + tuning.kTurn * tuning.g * Math.tan(bank) / speed * dt);
    const ground = speed * Math.cos(pitch);
    const x = s.pos.x + Math.sin(heading) * ground * dt;
    const z = s.pos.z + Math.cos(heading) * ground * dt;
    // Contact is at the drawn water over the sea (WATER_LEVEL, -1 m), not at the sea floor under it (#82).
    const floor = Math.max(world.heightAt(x, z), WATER_LEVEL);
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
      bank = 0;
      onGround = true;
    }

    return {
      state: {
        ...s,
        pos: { x, y, z },
        heading,
        pitch,
        bank,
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
  function classifyContact(c) {
    if (!c.airborne) return c.onRunway ? null : { type: 'bump', reason: 'off-runway' };
    if (c.sink > tuning.softSinkMax || c.speed > tuning.softSpeedMax) return { type: 'bump', reason: 'hard-landing' };
    if (!c.gear) return { type: 'bump', reason: 'gear-up' };
    if (!c.onRunway) return { type: 'bump', reason: 'terrain' };
    return { type: 'touchdown', soft: true };
  }

  /**
   * Whether the plane is on the runway or beside it: along its length and at most
   * `runwaySideMargin` past a side edge. Asked through `world.runwayAt`, so a world with no
   * runway has no such place.
   * @param {PlaneState} s
   * @param {WorldQuery} world
   * @returns {boolean}
   */
  function atRunway(s, world) {
    const { x, z } = s.pos;
    const inward = Math.sign(x) * Math.max(0, Math.abs(x) - tuning.runwaySideMargin);
    return world.runwayAt(inward, z) !== null;
  }

  /**
   * A calm state after a bump: level, gear down and slow. Keyed by the checkpoint the co-pilot
   * rewound to (`bumpCheckpoint`), not by the bump reason, so plane and co-pilot agree (#34):
   * - 'runway-start' (takeoff steps): back on the runway start, stopped
   * - 'approach-start' (landing steps): the start of the approach, airborne
   * - 'none' (cruise steps, or a finished script): the co-pilot stays on its step. On or beside the
   *   runway (within its length and `runwaySideMargin` of its side edges: rolling off the side edge
   *   after a landing, or a hard landing on it) the plane is back on the runway start, stopped, as
   *   for 'runway-start'; it is never lifted into the air from there (#46). (A hard or gear-up
   *   landing there on headHome does not come here: the co-pilot has moved to the landing steps,
   *   #64.) Anywhere else the plane
   *   stays where it was, facing the same way, airborne again `recoverHeight` above the ground, and
   *   never below `maxHeight + recoverMargin` so a ridge ahead cannot catch it again (#40)
   * Ticks keep counting.
   * @param {PlaneState} s
   * @param {Checkpoint} checkpoint
   * @param {WorldQuery} world
   * @returns {PlaneState}
   */
  function resetAfterBump(s, checkpoint, world) {
    /** @type {SpawnPoint} */
    let at;
    if (checkpoint === 'runway-start' || (checkpoint === 'none' && atRunway(s, world))) {
      const { x, z } = HOME_RUNWAY_START.pos;
      at = { ...HOME_RUNWAY_START, pos: { x, y: world.heightAt(x, z), z } };
    } else if (checkpoint === 'approach-start') {
      at = approachStart(world);
    } else {
      const { x, z } = s.pos;
      // Absolute clearance: a level plane that is only 300 m above the foot of a ridge hits the slope.
      const y = Math.max(world.heightAt(x, z) + tuning.recoverHeight, world.maxHeight + tuning.recoverMargin);
      at = { pos: { x, y, z }, heading: s.heading, airborne: true, speed: tuning.recoverSpeed };
    }
    return { ...spawnPlane(at), tick: s.tick };
  }

  return { step: stepPlane, edgeZone, classifyContact, atRunway, resetAfterBump };
}

export const { step: stepPlane, edgeZone, classifyContact, atRunway, resetAfterBump } = createPlaneDynamics(TUNING);
