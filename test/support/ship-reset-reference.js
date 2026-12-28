// The ship's reset-in-place search as it was before #77, frozen here as the tests' reference:
// an equivalent copy (not verbatim: constants as literals, hullPoints inlined) of the
// unbounded search of #68 (js/vehicles/ship/dynamics.js at e97b68b/d3366ad). #77 bounds the
// work the search may do inside the frame loop and must keep every pose it finds the same, so
// the bounded search is compared against this copy, never against itself. The numbers are
// written out as literals so a change to dynamics.js TUNING does not move the reference.

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

const HALF_LENGTH = 40;
const HALF_BEAM = 10;
const OPEN_MARGIN = 40;
const RUN_MIN = 200;
const RUN_MAX = 600;
const SEARCH_STEP = 25;
const SEARCH_MAX = 3000;
const RING_BEARINGS = 48;
const RING_STEP = 20;
const RESET_HEADINGS = 16;
const SEARCH_BEARINGS = 32;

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
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {boolean}
 */
function afloat(world, x, z, heading) {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const L = HALF_LENGTH;
  const B = HALF_BEAM;
  /** @type {ReadonlyArray<readonly [number, number]>} */
  const local = [[L, 0], [-L, 0], [0, B], [0, -B], [0.6 * L, B], [0.6 * L, -B], [-0.6 * L, B], [-0.6 * L, -B]];
  return local.every(([a, c]) => world.isWater(x + fx * a + fz * c, z + fz * a - fx * c));
}

/**
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @returns {boolean}
 */
function openAt(world, x, z) {
  if (!world.isWater(x, z)) return false;
  const R = HALF_LENGTH + OPEN_MARGIN;
  for (let step = 1; step * RING_STEP < R + RING_STEP; step++) {
    const r = Math.min(R, step * RING_STEP);
    for (let k = 0; k < RING_BEARINGS; k++) {
      const a = (k / RING_BEARINGS) * 2 * Math.PI;
      if (!world.isWater(x + r * Math.sin(a), z + r * Math.cos(a))) return false;
    }
  }
  return true;
}

/**
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {number}
 */
function clearRun(world, x, z, heading) {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const side = HALF_BEAM + OPEN_MARGIN;
  let run = 0;
  for (let d = RING_STEP; d <= RUN_MAX; d += RING_STEP) {
    const cx = x + fx * d;
    const cz = z + fz * d;
    if (!world.isWater(cx, cz) || !world.isWater(cx + fz * side, cz - fx * side) || !world.isWater(cx - fz * side, cz + fx * side)) break;
    run = d;
  }
  return run;
}

/**
 * The pose the pre-#77 reset in place picked for a ship at (x, z, heading), or null when it
 * found none within 3 km (the ship then went home).
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @param {number} heading
 * @returns {{ readonly x: number; readonly z: number; readonly heading: number } | null}
 */
export function referenceOpenPose(world, x, z, heading) {
  const back = wrap(heading + Math.PI);
  for (let r = 0; r <= SEARCH_MAX; r += SEARCH_STEP) {
    const n = r === 0 ? 1 : Math.min(SEARCH_BEARINGS, Math.max(8, Math.ceil((2 * Math.PI * r) / SEARCH_STEP)));
    for (let k = 0; k < n; k++) {
      const a = back + (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * ((2 * Math.PI) / n);
      const cx = x + r * Math.sin(a);
      const cz = z + r * Math.cos(a);
      if (!openAt(world, cx, cz)) continue;
      let best = null;
      let bestRun = 0;
      let bestTurn = Infinity;
      for (let j = 0; j < RESET_HEADINGS; j++) {
        const h = wrap(back + (j / RESET_HEADINGS) * 2 * Math.PI);
        const run = clearRun(world, cx, cz, h);
        const turn = Math.abs(wrap(h - back));
        if (run > bestRun || (run === bestRun && turn < bestTurn)) {
          best = h;
          bestRun = run;
          bestTurn = turn;
        }
      }
      if (best !== null && bestRun >= RUN_MIN && afloat(world, cx, cz, best)) return { x: cx, z: cz, heading: best };
    }
  }
  return null;
}
