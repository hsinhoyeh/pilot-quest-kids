// sun.js — sun direction, sky colours and the day clock. Pure.
// Axes: x east, y up, z north. The sun rises in the east at 06:00, stands highest (to
// the south) at noon and sets in the west at 18:00.
//
// The day clock runs 06:00 → 18:30 in 350 s, then wraps back to 06:00 through a 10 s
// twilight, so one cycle is 6 minutes (design doc, component 5). Sky colours depend
// only on the sun's height and stop at a dusk floor once it is down, so the sky is
// never darker than dusk and there is no night (night is P1).

/** @typedef {import('../../types/contracts.js').SkyState} SkyState */

/** Hours the sun icon jumps to (S4), in the order a tap cycles through them. */
export const SUN_PRESETS = /** @type {const} */ ({ morning: 7, noon: 12, sunset: 18 });

/** Where the daylight part of the clock starts and ends, in hours. */
export const DAY_START = 6;
export const DAY_END = 18.5;
/** Seconds of daylight (06:00 → 18:30) and of the twilight wrap back to 06:00. */
const DAYLIGHT_SECONDS = 350;
const TWILIGHT_SECONDS = 10;
/** Seconds in one full cycle: about a 6-minute day. */
export const DAY_SECONDS = DAYLIGHT_SECONDS + TWILIGHT_SECONDS;
const NIGHT_HOURS = 24 - (DAY_END - DAY_START);

/** Full daylight colours and light. */
const DAY = { skyTop: 0x4a90e2, skyHorizon: 0xbfe3ff, sunColor: 0xfff6e0, sunIntensity: 1, ambient: 0.6 };

/** The darkest the sky and light ever get: the sun on or under the horizon. */
export const DUSK_FLOOR = /** @type {const} */ ({
  skyTop: 0x5a5f9a,
  skyHorizon: 0xffa66b,
  sunColor: 0xffb070,
  sunIntensity: 0.45,
  ambient: 0.35,
});

/**
 * How far south the sun's arc leans. It is kept low so the sun stays in the cockpit
 * view (60° vertical FOV, so 30° above the nose in level flight): noon elevation is
 * atan(1 / SOUTH_TILT), about 24.4°.
 */
const SOUTH_TILT = 2.2;
/** The sun height (sunDir.y, about 17.5°) above which the sky is in full daylight colours. */
const FULL_DAY_Y = 0.3;

/**
 * Per-channel blend of two 0xRRGGBB colours.
 * @param {number} a
 * @param {number} b
 * @param {number} t 0 gives a, 1 gives b
 * @returns {number}
 */
function mixHex(a, b, t) {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const ca = (a >> shift) & 255;
    const cb = (b >> shift) & 255;
    out |= Math.round(ca + (cb - ca) * t) << shift;
  }
  return out;
}

/**
 * Sky and light at a time of day.
 * @param {number} hours any number; read modulo 24
 * @returns {SkyState}
 */
export function sunAt(hours) {
  // One turn of the sun's circle per 24 h, starting on the eastern horizon at 06:00.
  const t = ((((hours - DAY_START) % 24) + 24) % 24) / 12 * Math.PI;
  const s = Math.sin(t);
  const raw = { x: Math.cos(t), y: s, z: -SOUTH_TILT * s };
  const len = Math.hypot(raw.x, raw.y, raw.z);
  const sunDir = { x: raw.x / len, y: raw.y / len, z: raw.z / len };
  const dusk = 1 - Math.min(1, Math.max(0, sunDir.y / FULL_DAY_Y));
  return {
    sunDir,
    skyTop: mixHex(DAY.skyTop, DUSK_FLOOR.skyTop, dusk),
    skyHorizon: mixHex(DAY.skyHorizon, DUSK_FLOOR.skyHorizon, dusk),
    sunColor: mixHex(DAY.sunColor, DUSK_FLOOR.sunColor, dusk),
    sunIntensity: DAY.sunIntensity + (DUSK_FLOOR.sunIntensity - DAY.sunIntensity) * dusk,
    ambient: DAY.ambient + (DUSK_FLOOR.ambient - DAY.ambient) * dusk,
  };
}

/**
 * Seconds into the cycle (0 at 06:00) for a time of day.
 * @param {number} hours
 * @returns {number}
 */
function cycleSeconds(hours) {
  const h = ((hours % 24) + 24) % 24;
  if (h >= DAY_START && h < DAY_END) return ((h - DAY_START) / (DAY_END - DAY_START)) * DAYLIGHT_SECONDS;
  const intoNight = (((h - DAY_END) % 24) + 24) % 24;
  return DAYLIGHT_SECONDS + (intoNight / NIGHT_HOURS) * TWILIGHT_SECONDS;
}

/**
 * Moves the day clock forward by `dt` seconds: 06:00 → 18:30 in 350 s, then the night
 * hours pass in a 10 s twilight and the clock is back at 06:00.
 * @param {number} hours
 * @param {number} dt seconds
 * @returns {number} the new time of day in hours, in [0, 24)
 */
export function advanceClock(hours, dt) {
  const sec = (((cycleSeconds(hours) + dt) % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;
  const h = sec < DAYLIGHT_SECONDS
    ? DAY_START + (sec / DAYLIGHT_SECONDS) * (DAY_END - DAY_START)
    : DAY_END + ((sec - DAYLIGHT_SECONDS) / TWILIGHT_SECONDS) * NIGHT_HOURS;
  return h % 24;
}

/**
 * Where a tap on the sun icon jumps the clock: the next preset after now, looping from
 * sunset back to morning.
 * @param {number} hours
 * @returns {number}
 */
export function nextSunPreset(hours) {
  const order = [SUN_PRESETS.morning, SUN_PRESETS.noon, SUN_PRESETS.sunset];
  return order.find((p) => p > hours + 1e-9) ?? SUN_PRESETS.morning;
}
