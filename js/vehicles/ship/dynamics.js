// dynamics.js — the ship's fixed-step model (#68, ship slice 2). Pure and deterministic.
// Throttle sets a target speed the ship approaches slowly (first-order lag, no reverse). The
// rudder moves at a slow rate and turns the ship at a slow rate that grows with speed; a
// bow thruster gives a quarter of it when stopped. Waves bob it gently, as a pure function
// of time and position. Nothing fails: a hull point touching land (the shore or a pier, by
// the exact `isWater` test, never `distanceToShore`) is a gentle `bump{shore}`, and
// resetShipAfterBump puts the ship back by the co-pilot's checkpoint (#34). Near the world
// edge an assist turns the bow back toward the centre.
//
// Axes: x east, y up, z north (metres). Heading is radians clockwise from north, so heading
// 0 sails along +z and heading π/2 along +x. The rudder reads the left/right axis
// (`ControlInput.bank`, + = right).

import { WATER_LEVEL, warmShore } from '../../world/terrain.js';

/** @typedef {import('../../../types/contracts.js').Checkpoint} Checkpoint */
/** @typedef {import('../../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').SimEvent} SimEvent */
/** @typedef {import('../../../types/contracts.js').SpawnPoint} SpawnPoint */
/** @typedef {import('../../../types/contracts.js').StepContext} StepContext */
/** @typedef {import('../../../types/contracts.js').WorldQuery} WorldQuery */

/** Every tunable number in one table. Provisional, like the airplane's. */
export const TUNING = Object.freeze({
  vMax: 16,              // m/s at full throttle (about 31 knots)
  speedTau: 8,           // s, time constant of speed toward throttle × vMax
  maxTurnDeg: 6,         // °/s at full rudder and full speed
  steerFloor: 0.25,      // share of maxTurnDeg when stopped (bow thruster); grows linearly to 1 at vMax
  rudderRate: 1.5,       // rudder travel per second (centre to full in 0.67 s)
  heelMaxDeg: 2,         // ° of heel into a full-rudder turn at full speed
  bobAmp: 0.3,           // m, wave bob amplitude
  bobPeriod: 6,          // s, wave bob period
  pitchAmpDeg: 1,        // ° of wave pitch
  rollAmpDeg: 1.5,       // ° of wave roll
  halfLength: 40,        // m, centre to bow (and to stern)
  halfBeam: 10,          // m, centre to either side
  edgeMargin: 800,       // m from the world edge where the assist turns the bow back
  edgeTurnDeg: 45,       // the assist lets go once the bow is this close to the centre bearing
  edgeHard: 100,         // m from the edge the ship can never pass
  openMargin: 40,        // m of sea a reset keeps around the hull: at least SHORE_TOLERANCE
  runMin: 200,           // m of clear sea a reset needs ahead of the bow
  runMax: 600,           // m, longest run a reset measures
  searchStep: 25,        // m between the rings a reset searches
  searchMax: 3000,       // m, furthest a reset in place looks before it sends the ship home
  searchQueries: 16000,  // most world queries a reset in place makes in the frame loop before it sends the ship home (#77)
});

/** A tuning table of TUNING's shape, any numbers: TUNING itself, or a model's merged table. */
/** @typedef {{ readonly [K in keyof typeof TUNING]: number }} ShipTuning */

const DEG = Math.PI / 180;
/** Bearings per ring of the open-water test (48 → every 7.5°). */
const RING_BEARINGS = 48;
/** Spacing of the rings, and of the points along a clear run, in metres. */
const RING_STEP = 20;
/** Headings a reset compares (every 22.5°). */
const RESET_HEADINGS = 16;
/** Most candidate spots a reset tries per search ring. */
const SEARCH_BEARINGS = 32;
/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * An input axis, clamped; anything not finite counts as centred.
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
const axis = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);

/**
 * @param {number} a radians
 * @returns {number} the same angle in (-π, π]
 */
function wrap(a) {
  let w = a % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  if (w <= -Math.PI) w += 2 * Math.PI;
  return w;
}

/**
 * A ship afloat at a spawn point: stopped unless the spawn says otherwise, throttle idle,
 * rudder centred. Samples the shoreline now (warm-up), outside the frame loop, so the first
 * `distanceToShore` call in the loop does not pay for it.
 * @param {SpawnPoint} at
 * @returns {ShipState}
 */
export function spawnShip(at) {
  warmShore();
  return {
    pos: { ...at.pos }, heading: at.heading, pitch: 0, bank: 0,
    speed: at.speed ?? 0, onGround: true, tick: 0, throttle: 0, rudder: 0,
  };
}

/**
 * The ship's fixed-step functions, closed over a tuning table (vehicle models, component 2):
 * today's bodies, reading `tuning` where they read the module's TUNING, the reset search's
 * SPOT_QUERIES included (it depends on the hull). A model passes its merged table (`{ ...TUNING,
 * ...spec.feel, ...spec.hull }`); the exports below are the factory applied to TUNING itself, so
 * the default ship runs exactly the functions it always ran.
 * @param {ShipTuning} tuning
 */
export function createShipDynamics(tuning) {
  /**
   * The most `isWater` queries one candidate spot can cost: the open-water test (the centre and
   * its rings), a clear run for every heading (three points per RING_STEP out to `runMax`) and
   * the hull. A reset starts a spot only while this much of `searchQueries` is left (#77).
   */
  const SPOT_QUERIES = 1
    + Math.ceil((tuning.halfLength + tuning.openMargin) / RING_STEP) * RING_BEARINGS
    + RESET_HEADINGS * 3 * Math.floor(tuning.runMax / RING_STEP)
    + 8;

  /**
   * The gentle wave motion at time `t` (s) and place (x, z): a pure function, so a replay and
   * the view see the same sea. `dy` is metres above the water level, pitch and roll radians.
   * @param {number} t
   * @param {number} x
   * @param {number} z
   * @returns {{ readonly dy: number; readonly pitch: number; readonly roll: number }}
   */
  function waveAt(t, x, z) {
    const w = (2 * Math.PI) / tuning.bobPeriod;
    return {
      dy: tuning.bobAmp * Math.sin(w * t + x * 0.004 + z * 0.003),
      pitch: tuning.pitchAmpDeg * DEG * Math.cos(w * 1.25 * t + x * 0.003 - z * 0.002),
      roll: tuning.rollAmpDeg * DEG * Math.sin(w * 0.77 * t + z * 0.004 + 1),
    };
  }

  /**
   * The points of the hull that must stay on water: bow, stern, both sides amidships and the
   * four quarters, for a ship centred at (x, z) with the given heading.
   * @param {number} x
   * @param {number} z
   * @param {number} heading
   * @returns {Array<readonly [number, number]>}
   */
  function hullPoints(x, z, heading) {
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const L = tuning.halfLength;
    const B = tuning.halfBeam;
    /** @type {ReadonlyArray<readonly [number, number]>} along, across (+ = starboard) */
    const local = [[L, 0], [-L, 0], [0, B], [0, -B], [0.6 * L, B], [0.6 * L, -B], [-0.6 * L, B], [-0.6 * L, -B]];
    return local.map(([a, c]) => /** @type {const} */ ([x + fx * a + fz * c, z + fz * a - fx * c]));
  }

  /**
   * @param {WorldQuery} world
   * @param {number} x
   * @param {number} z
   * @param {number} heading
   * @returns {boolean} every hull point is on water
   */
  function afloat(world, x, z, heading) {
    return hullPoints(x, z, heading).every(([px, pz]) => world.isWater(px, pz));
  }

  /**
   * The rudder the world-edge assist sets within `edgeMargin` of the edge while the bow points
   * more than `edgeTurnDeg` away from the centre, or null to leave the helm alone.
   * @param {ShipState} s
   * @param {WorldQuery} world
   * @returns {number | null}
   */
  function edgeAssist(s, world) {
    const { x, z } = s.pos;
    if (Math.max(Math.abs(x), Math.abs(z)) <= world.halfSize - tuning.edgeMargin) return null;
    const err = wrap(Math.atan2(-x, -z) - s.heading);
    return Math.abs(err) > tuning.edgeTurnDeg * DEG ? Math.sign(err) : null;
  }

  /**
   * One fixed step.
   * @param {ShipState} s
   * @param {ControlInput} input
   * @param {StepContext} ctx
   * @returns {{ readonly state: ShipState; readonly events: readonly SimEvent[] }}
   */
  function stepShip(s, input, ctx) {
    const { world, dt } = ctx;
    const tick = s.tick + 1;
    const throttle = axis(input.throttle, 0, 1);

    const target = edgeAssist(s, world) ?? axis(input.bank, -1, 1);
    const slew = tuning.rudderRate * dt;
    const rudder = Math.abs(target - s.rudder) <= slew ? target : s.rudder + Math.sign(target - s.rudder) * slew;

    const goal = throttle * tuning.vMax;
    const speed = clamp(s.speed + (goal - s.speed) * (1 - Math.exp(-dt / tuning.speedTau)), 0, tuning.vMax);
    const way = Math.min(1, speed / tuning.vMax);
    const turnRate = tuning.maxTurnDeg * DEG * rudder * (tuning.steerFloor + (1 - tuning.steerFloor) * way);
    const heading = wrap(s.heading + turnRate * dt);

    const hard = world.halfSize - tuning.edgeHard;
    const x = clamp(s.pos.x + Math.sin(heading) * speed * dt, -hard, hard);
    const z = clamp(s.pos.z + Math.cos(heading) * speed * dt, -hard, hard);

    if (!afloat(world, x, z, heading)) {
      // A gentle bump: the ship stays where its hull was still afloat, stopped.
      const w = waveAt(tick * dt, s.pos.x, s.pos.z);
      return {
        state: {
          ...s, tick, throttle, rudder: 0, speed: 0,
          pos: { x: s.pos.x, y: WATER_LEVEL + w.dy, z: s.pos.z }, pitch: w.pitch, bank: w.roll,
        },
        events: [{ type: 'bump', reason: 'shore' }],
      };
    }

    const w = waveAt(tick * dt, x, z);
    const heel = tuning.heelMaxDeg * DEG * rudder * way;
    return {
      state: {
        pos: { x, y: WATER_LEVEL + w.dy, z }, heading, pitch: w.pitch, bank: heel + w.roll,
        speed, onGround: true, tick, throttle, rudder,
      },
      events: [],
    };
  }

  /**
   * Open water at (x, z): the centre and rings every RING_STEP metres out to the hull's half
   * length plus `openMargin` are all sea. The outer ring goes first: near the shore it is the
   * one that finds land, in fewer queries (#77).
   * @param {WorldQuery} world
   * @param {number} x
   * @param {number} z
   * @returns {boolean}
   */
  function openAt(world, x, z) {
    if (!world.isWater(x, z)) return false;
    const R = tuning.halfLength + tuning.openMargin;
    const rings = Math.ceil(R / RING_STEP);
    for (let i = 0; i < rings; i++) {
      const r = i === 0 ? R : i * RING_STEP;
      for (let k = 0; k < RING_BEARINGS; k++) {
        const a = (k / RING_BEARINGS) * 2 * Math.PI;
        if (!world.isWater(x + r * Math.sin(a), z + r * Math.cos(a))) return false;
      }
    }
    return true;
  }

  /**
   * Metres of clear sea ahead of (x, z) along `heading`, up to `runMax`: the centre line and
   * both sides, each `halfBeam + openMargin` out, all water.
   * @param {WorldQuery} world
   * @param {number} x
   * @param {number} z
   * @param {number} heading
   * @returns {number}
   */
  function clearRun(world, x, z, heading) {
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const side = tuning.halfBeam + tuning.openMargin;
    let run = 0;
    for (let d = RING_STEP; d <= tuning.runMax; d += RING_STEP) {
      const cx = x + fx * d;
      const cz = z + fz * d;
      if (!world.isWater(cx, cz) || !world.isWater(cx + fz * side, cz - fx * side) || !world.isWater(cx - fz * side, cz + fx * side)) break;
      run = d;
    }
    return run;
  }

  /**
   * The nearest open-water pose to (x, z): a spot with the margin all round and the longest
   * clear run ahead (at least `runMin`), turning as little as possible from facing back the
   * way the ship came. This runs inside the frame loop, so its work is bounded (#77). Null when
   * there is none within `searchMax`, or once fewer than `SPOT_QUERIES` (1,641) of the
   * `searchQueries` budget are left before the next candidate spot: a reset makes at most
   * `searchQueries` queries and may give up as much as 1,640 short of it, so a spot whose search
   * would need more than the queries left after reserving that worst case is not found. Where
   * it finds a spot, it is the same spot and heading as the unbounded search of #68.
   * The headings are tried from the least turn up (ties in the order of #68), so the first one
   * with a full `runMax` run is the best and the rest are skipped.
   * @param {WorldQuery} world
   * @param {number} x
   * @param {number} z
   * @param {number} heading
   * @returns {{ readonly x: number; readonly z: number; readonly heading: number } | null}
   */
  function openPose(world, x, z, heading) {
    let queries = 0;
    /** @type {WorldQuery} */
    const counted = { ...world, isWater: (px, pz) => { queries++; return world.isWater(px, pz); } };
    const back = wrap(heading + Math.PI);
    const headings = Array.from({ length: RESET_HEADINGS }, (_, j) => wrap(back + (j / RESET_HEADINGS) * 2 * Math.PI))
      .map((h, j) => ({ h, j, turn: Math.abs(wrap(h - back)) }))
      .sort((a, b) => a.turn - b.turn || a.j - b.j)
      .map((e) => e.h);
    for (let r = 0; r <= tuning.searchMax; r += tuning.searchStep) {
      const n = r === 0 ? 1 : Math.min(SEARCH_BEARINGS, Math.max(8, Math.ceil((2 * Math.PI * r) / tuning.searchStep)));
      for (let k = 0; k < n; k++) {
        if (queries + SPOT_QUERIES > tuning.searchQueries) return null;
        const a = back + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * ((2 * Math.PI) / n);
        const cx = x + r * Math.sin(a);
        const cz = z + r * Math.cos(a);
        if (!openAt(counted, cx, cz)) continue;
        let best = null;
        let bestRun = 0;
        for (const h of headings) {
          const run = clearRun(counted, cx, cz, h);
          if (run > bestRun) {
            best = h;
            bestRun = run;
            if (run >= tuning.runMax) break;
          }
        }
        if (best !== null && bestRun >= tuning.runMin && afloat(counted, cx, cz, best)) return { x: cx, z: cz, heading: best };
      }
    }
    return null;
  }

  /**
   * A calm ship after a bump, at the co-pilot's checkpoint (#34). 'none' keeps it where it
   * was, moved the least distance to open water and turned toward the longest clear run; when
   * there is none within `searchMax`, or fewer than the worst case of one more candidate spot
   * are left of the search's `searchQueries` budget (#77, see openPose), it is the home
   * checkpoint too. Any other checkpoint is the home checkpoint: the world's harbor spawn. (`dock-approach`, the
   * docking steps' checkpoint, is the module's: index.js puts the ship at a dock's approach
   * start, #70, and comes here only when there are no docks.) Stopped, throttle idle,
   * rudder centred, level; the tick carries on.
   * @param {ShipState} s
   * @param {Checkpoint} checkpoint
   * @param {WorldQuery} world
   * @returns {ShipState}
   */
  function resetShipAfterBump(s, checkpoint, world) {
    const calm = { pitch: 0, bank: 0, speed: 0, throttle: 0, rudder: 0, onGround: true, tick: s.tick };
    const pose = checkpoint === 'none' ? openPose(world, s.pos.x, s.pos.z, s.heading) : null;
    if (pose) return { ...s, ...calm, pos: { x: pose.x, y: WATER_LEVEL, z: pose.z }, heading: pose.heading };
    const home = world.harborSpawn;
    return { ...s, ...calm, pos: { ...home.pos }, heading: home.heading };
  }

  return { waveAt, hullPoints, step: stepShip, resetAfterBump: resetShipAfterBump };
}

export const { waveAt, hullPoints, step: stepShip, resetAfterBump: resetShipAfterBump } = createShipDynamics(TUNING);
