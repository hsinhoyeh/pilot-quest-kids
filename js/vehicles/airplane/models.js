// models.js — the airplane's models (docs/architecture/vehicle-models.md, component 2): data
// only. A model may change how the plane feels (PlaneFeel), its views and its paint, never a
// threshold the co-pilot, the gauges or the contact read (Q3). `@satisfies` catches a non-feel
// key only when `feel` is written as a bare object literal (TS2353); `Object.freeze({...})`, as the
// specs below use, or an object built elsewhere passes tsc whatever its keys. The guard that holds
// is the runtime allowlist in test/models.test.js ("feel only"), which fails on any key outside
// PlaneFeel. The first spec is the default: today's box plane, unchanged.

import { A350_CAMERA, A380_CAMERA, AIRPLANE_CAMERA, B747_CAMERA, PROP_CAMERA } from './camera.js';

/** @typedef {import('../../../types/contracts.js').ModelSpec<import('../../../types/contracts.js').AirplaneModelId, import('../../../types/contracts.js').PlaneFeel>} AirplaneSpec */

/** The default airplane: today's box plane, no feel overrides, no operator. */
export const AIRLINER = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'airplane',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_airplane',
  card: 'assets/models/airplane.svg',
  feel: Object.freeze({}),
  camera: AIRPLANE_CAMERA,
  livery: null,
}));

/**
 * The A350-1000 (M1, PRD Story 3): a heavier long-haul twin. It gathers speed and slows down more
 * slowly, pitches and rolls more gently and turns wider; every threshold the co-pilot, the gauges
 * and the contact read stays the default's (Q3), and the golden pilot tuned for the box plane still
 * finishes the mission with it (test/models-golden.test.js). It flies for a made-up airline.
 */
export const A350_1000 = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'a350-1000',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_a350',
  card: 'assets/models/a350-1000.svg',
  feel: Object.freeze({ vMax: 100, speedTau: 24, pitchRateDeg: 8, bankRateDeg: 36, kTurn: 2.6 }),
  camera: A350_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_cloudBunnyAir',
    // White body, sky-blue trim, a pink accent on the tail (a plain shape), dark blue windows.
    // The `window` key is quoted so the core purity scan (test/support/scan.js), which flags the
    // browser global of that name in code, reads it as the Livery field it is.
    colors: Object.freeze({ body: 0xf7f9fc, trim: 0x6ec6f0, accent: 0xff8fb8, 'window': 0x2b4a6f }),
  }),
}));

/**
 * The A380 (#148, PRD "Later phases"): a double-deck four-engine jumbo, bigger than the A350-1000.
 * Its feel starts from the A350-1000's: it rolls in more slowly (bankRateDeg 32 against 36), turns a
 * little wider at the same bank and speed (kTurn 2.55 against 2.6), pitches more gently (7 against
 * 8 °/s) and gathers speed a little more slowly (speedTau 26 against 24), with the same top speed.
 * kTurn cannot go much lower: at 2.5 the world-edge property in test/models-feel.test.js (90 m/s,
 * full throttle, 1,000 m from the corner) carries the plane past the world edge. Every
 * threshold the co-pilot, the gauges and the contact read stays the default's (Q3), and the golden
 * pilot tuned for the box plane still finishes the mission with it (test/models-golden.test.js).
 * It flies for a made-up airline.
 */
export const A380 = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'a380',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_a380',
  card: 'assets/models/a380.svg',
  feel: Object.freeze({ vMax: 100, speedTau: 26, pitchRateDeg: 7, bankRateDeg: 32, kTurn: 2.55 }),
  camera: A380_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_moonWhaleAir',
    // Moon-white body, night-blue trim, a yellow moon on the tail (a plain disc), dark blue windows.
    // The `window` key is quoted for the core purity scan, as on the A350-1000's livery.
    colors: Object.freeze({ body: 0xf5f7ff, trim: 0x3d5a9e, accent: 0xffd24a, 'window': 0x1f2d4f }),
  }),
}));

/**
 * The small propeller plane (#150, PRD later phases): slow and forgiving (owner, Q3 on #202). It
 * gathers speed sooner and so reaches rotate speed on a shorter roll, has a lower top speed, slows
 * down sooner once the throttle is closed (a short roll-out), pitches and rolls gently and turns in
 * wider circles. Every threshold the co-pilot, the gauges and the contact read stays the
 * default's (Q3), and the golden pilot tuned for the box plane still finishes the mission with it
 * (test/models-golden.test.js). It flies for a made-up airline.
 */
export const PROP = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'prop',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_prop',
  card: 'assets/models/prop.svg',
  feel: Object.freeze({ vMax: 75, speedTau: 12, pitchRateDeg: 8, bankRateDeg: 30, kTurn: 2.2 }),
  camera: PROP_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_dandelionAir',
    // Dandelion yellow body, leaf-green trim, a seed-puff white accent on the tail, dark blue windows.
    // 'window' is quoted: the core-purity scan (test/support/scan.js) reads a bare `window` as the browser global.
    colors: Object.freeze({ body: 0xffd23f, trim: 0x4caf50, accent: 0xfdfdf5, 'window': 0x2b4a6f }),
  }),
}));

/**
 * The 747 (#149, PRD "Later phases"): a four-engine jumbo with a hump over its nose, between the
 * A350-1000 and the A380 in size. Its feel starts from the A380's and is a little livelier: it rolls
 * in faster (bankRateDeg 34 against 32), turns more at the same bank and speed (kTurn 2.7 against
 * 2.55), pitches faster (7.5 against 7 °/s) and gathers speed faster (speedTau 25 against 26), with
 * the same top speed; it still gathers speed more slowly than the default plane
 * (test/models-b747.test.js). Every threshold the co-pilot, the gauges and the contact read stays
 * the default's (Q3), and the golden pilot tuned for the box plane still finishes the mission with
 * it (test/models-golden.test.js). It flies for a made-up airline.
 */
export const B747 = Object.freeze(/** @satisfies {AirplaneSpec} */ ({
  id: 'b747',
  vehicle: 'airplane',
  available: true,
  labelKey: 'model_b747',
  card: 'assets/models/b747.svg',
  feel: Object.freeze({ vMax: 100, speedTau: 25, pitchRateDeg: 7.5, bankRateDeg: 34, kTurn: 2.7 }),
  camera: B747_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_puddingHippoAir',
    // Pudding-cream body, hippo-lavender trim, a mint disc on the tail (a plain shape), plum windows.
    // The `window` key is quoted for the core purity scan, as on the A350-1000's livery.
    colors: Object.freeze({ body: 0xfff6e0, trim: 0x8e6cc8, accent: 0x7fd8b6, 'window': 0x3e2f5b }),
  }),
}));


/** Every airplane model, the default first. */
export const AIRPLANE_SPECS = /** @type {readonly AirplaneSpec[]} */ ([AIRLINER, A350_1000, A380, PROP, B747]);
