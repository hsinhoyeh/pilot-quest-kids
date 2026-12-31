// models.js — the ship's models (docs/architecture/vehicle-models.md, component 2): data only.
// A model may change how the ship feels (ShipFeel), shrink its hull (never grow it past the
// default's 40 × 10 half sizes), and set its views and paint; never a threshold the co-pilot, the
// gauges, the docking contact or the reset budget read (Q3). `@satisfies` catches a non-feel or
// non-hull key only when `feel` or `hull` is written as a bare object literal (TS2353);
// `Object.freeze({...})`, as the specs below use, or an object built elsewhere passes tsc whatever
// its keys. The guards that hold are the runtime allowlists in test/models.test.js ("feel only":
// ShipFeel keys and the two Hull sizes) and createShip, which takes only the hull's sizes. The
// first spec is the default: today's cruise ship, unchanged.

import { SHIP_CAMERA } from './camera.js';

/** @typedef {import('../../../types/contracts.js').ModelSpec<import('../../../types/contracts.js').ShipModelId, import('../../../types/contracts.js').ShipFeel>} ShipSpec */

/** The default ship: today's cruise ship, no feel overrides, the default hull, no operator. */
export const CRUISE_SHIP = Object.freeze(/** @satisfies {ShipSpec} */ ({
  id: 'ship',
  vehicle: 'ship',
  available: true,
  labelKey: 'model_ship',
  card: 'assets/models/ship.svg',
  feel: Object.freeze({}),
  camera: SHIP_CAMERA,
  livery: null,
}));

/** The ferry's hull, half sizes in metres: a 60 m × 16 m ferry (the design's 30 × 8). */
const FERRY_HULL = Object.freeze({ halfLength: 30, halfBeam: 8 });

/**
 * The ferry's views, from its hull: the cruise ship's views (camera.js) scaled by the ratio of
 * the hulls' half lengths (30 / 40), and the mesh bounds the hull's sides, bow and stern, keel
 * 3 m down and mast top 22 m up (js/view/models/ferry-mesh.js).
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
const FERRY_CAMERA = (() => {
  const k = FERRY_HULL.halfLength / 40;
  /** @param {import('../../../types/contracts.js').OrbitOffset} o @returns {import('../../../types/contracts.js').OrbitOffset} */
  const scaled = (o) => Object.freeze({ ...o, distance: o.distance * k, lookUp: o.lookUp * k });
  return Object.freeze({
    /** The captain's eye on the ferry's bridge, behind the bridge windows. */
    cockpit: Object.freeze({ x: 0, y: 15.5, z: -10 }),
    chase: scaled(SHIP_CAMERA.chase),
    side: scaled(SHIP_CAMERA.side),
    topDown: scaled(SHIP_CAMERA.topDown),
    bounds: Object.freeze({
      min: Object.freeze({ x: -FERRY_HULL.halfBeam, y: -3, z: -FERRY_HULL.halfLength }),
      max: Object.freeze({ x: FERRY_HULL.halfBeam, y: 22, z: FERRY_HULL.halfLength }),
    }),
  });
})();

/**
 * The ferry (M2, Story 4): a small, quick ferry. It speeds up quicker, has a higher top speed
 * and a quicker rudder than the cruise ship, and turns faster once it is above about 3.35 m/s
 * (7 against 6 °/s at full speed). At docking speed (≤ 3 m/s) it turns about as fast as the
 * cruise ship (1.4 against 1.5 °/s stopped, 2.33 against 2.34 °/s at 3 m/s). The same co-pilot,
 * gauge zones and docks. The design's first numbers (maxTurnDeg 8, steerFloor 0.3) turned it so
 * fast at docking speed that the scripted child came into a berth at too steep an angle. It
 * sails for the made-up "Bubble Ferry 泡泡渡輪" (white hull, sea-green trim, yellow funnel bands).
 */
export const FERRY = Object.freeze(/** @satisfies {ShipSpec} */ ({
  id: 'ferry',
  vehicle: 'ship',
  available: true,
  labelKey: 'model_ferry',
  card: 'assets/models/ferry.svg',
  feel: Object.freeze({ vMax: 18, speedTau: 6, maxTurnDeg: 7, steerFloor: 0.2, rudderRate: 2, heelMaxDeg: 3 }),
  hull: FERRY_HULL,
  camera: FERRY_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_bubbleFerry',
    // 'window' is quoted: the core-purity scan (test/support/scan.js) reads a bare `window` as the browser global.
    colors: Object.freeze({ body: 0xf8f9fa, trim: 0x2a9d8f, accent: 0xffd166, 'window': 0x264653 }),
  }),
}));

/** The container ship's hull, half sizes in metres: 76 m × 18 m, no longer and no wider than the cruise ship (owner, #216). */
const CONTAINER_HULL = Object.freeze({ halfLength: 38, halfBeam: 9 });

/**
 * The container ship's views, from its hull: the cruise ship's views (camera.js) scaled by the
 * ratio of the hulls' half lengths (38 / 40), and the mesh bounds the hull's sides, bow and stern,
 * keel 3.5 m down and mast top 24 m up (js/view/models/container-mesh.js). The bridge is aft, as
 * on a real container ship, so the captain's eye looks forward over the stacked boxes.
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
const CONTAINER_CAMERA = (() => {
  const k = CONTAINER_HULL.halfLength / 40;
  /** @param {import('../../../types/contracts.js').OrbitOffset} o @returns {import('../../../types/contracts.js').OrbitOffset} */
  const scaled = (o) => Object.freeze({ ...o, distance: o.distance * k, lookUp: o.lookUp * k });
  return Object.freeze({
    /** The captain's eye in the bridge aft, above the container stacks. */
    cockpit: Object.freeze({ x: 0, y: 19.5, z: 22 }),
    chase: scaled(SHIP_CAMERA.chase),
    side: scaled(SHIP_CAMERA.side),
    topDown: scaled(SHIP_CAMERA.topDown),
    bounds: Object.freeze({
      min: Object.freeze({ x: -CONTAINER_HULL.halfBeam, y: -3.5, z: -CONTAINER_HULL.halfLength }),
      max: Object.freeze({ x: CONTAINER_HULL.halfBeam, y: 24, z: CONTAINER_HULL.halfLength }),
    }),
  });
})();

/**
 * The container ship (P1, #151): slow and steady. Next to the cruise ship it has the same top
 * speed (16 m/s), gathers way and loses it more slowly (speedTau 10 against 8), turns more slowly
 * at full speed (5 against 6 °/s) and heels less (1° against 2°); stopped, its bow thruster turns
 * it a little faster (1.6 against 1.5 °/s). Its hull (76 m × 18 m) is shorter and narrower than the
 * cruise ship's. The same co-pilot, gauge zones and docks. A lower top speed (14 or 15 m/s) was
 * tried first: the ship fuzz then met the shore too rarely to pass its "not vacuous" floors
 * (test/ship-fuzz.test.js), so the top speed stays the cruise ship's. It sails for the made-up "Crayon Turtle Cargo 蠟筆龜貨運" (a purple hull, a cream
 * bridge, a yellow rail and funnel band, boxes in plain crayon colours with no text on them).
 */
export const CONTAINER_SHIP = Object.freeze(/** @satisfies {ShipSpec} */ ({
  id: 'container',
  vehicle: 'ship',
  available: true,
  labelKey: 'model_container',
  card: 'assets/models/container.svg',
  feel: Object.freeze({ speedTau: 10, maxTurnDeg: 5, steerFloor: 0.32, heelMaxDeg: 1 }),
  hull: CONTAINER_HULL,
  camera: CONTAINER_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_crayonTurtleCargo',
    // 'window' is quoted: the core-purity scan (test/support/scan.js) reads a bare `window` as the browser global.
    colors: Object.freeze({ body: 0xfdf6e3, trim: 0x6c4ab6, accent: 0xffc93c, 'window': 0x2d2a4a }),
  }),
}));

/** The tugboat's hull, half sizes in metres: a small, stout 30 m × 12 m tug. */
const TUG_HULL = Object.freeze({ halfLength: 15, halfBeam: 6 });

/**
 * The tugboat's views: the cruise ship's views (camera.js) scaled by 0.6, not by the ratio of
 * the hulls' half lengths (15 / 40) as the ferry's are, because every ship view keeps at least
 * 60 m from the ship (test/camera-pose.test.js) and 0.375 would bring the chase camera to 41 m.
 * The mesh bounds are the hull's sides, bow and stern, keel 2.5 m down and mast top 13 m up
 * (js/view/models/tug-mesh.js).
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
const TUG_CAMERA = (() => {
  const k = 0.6;
  /** @param {import('../../../types/contracts.js').OrbitOffset} o @returns {import('../../../types/contracts.js').OrbitOffset} */
  const scaled = (o) => Object.freeze({ ...o, distance: o.distance * k, lookUp: o.lookUp * k });
  return Object.freeze({
    /** The skipper's eye in the tug's wheelhouse, behind its front windows. */
    cockpit: Object.freeze({ x: 0, y: 8, z: -5.5 }),
    chase: scaled(SHIP_CAMERA.chase),
    side: scaled(SHIP_CAMERA.side),
    topDown: scaled(SHIP_CAMERA.topDown),
    bounds: Object.freeze({
      min: Object.freeze({ x: -TUG_HULL.halfBeam, y: -2.5, z: -TUG_HULL.halfLength }),
      max: Object.freeze({ x: TUG_HULL.halfBeam, y: 13, z: TUG_HULL.halfLength }),
    }),
  });
})();

/**
 * The tugboat (P1, #153): small, stout and nimble. It is as fast as the cruise ship (16 m/s), no
 * faster; slower than the ferry (18). It turns faster at full speed (8 against 6 °/s, so a
 * tighter circle) and has a quicker rudder (centre to full in 0.5 s against 0.67 s). The same co-pilot, gauge
 * zones and docks. A lower top speed was tried (11 to 15 m/s): with this small hull, each left
 * one seed of the shared ship fuzz (test/ship-fuzz.test.js) without a single shore bump, so
 * its "not vacuous" floor failed; and turning faster at docking speed than this made the
 * scripted child come into some berths too steeply.
 * It sails for the made-up "Pumpkin Tugs 南瓜拖船" (pumpkin-orange hull, leaf-green trim, a cream
 * wheelhouse, navy windows).
 */
export const TUG = Object.freeze(/** @satisfies {ShipSpec} */ ({
  id: 'tug',
  vehicle: 'ship',
  available: true,
  labelKey: 'model_tug',
  card: 'assets/models/tug.svg',
  feel: Object.freeze({ maxTurnDeg: 8, steerFloor: 0.2, rudderRate: 2 }),
  hull: TUG_HULL,
  camera: TUG_CAMERA,
  livery: Object.freeze({
    nameKey: 'livery_pumpkinTugs',
    // 'window' is quoted: the core-purity scan (test/support/scan.js) reads a bare `window` as the browser global.
    colors: Object.freeze({ body: 0xf28c28, trim: 0x2d6a4f, accent: 0xfff1d0, 'window': 0x1d3557 }),
  }),
}));

/** Every ship model, the default first. */
export const SHIP_SPECS = /** @type {readonly ShipSpec[]} */ ([CRUISE_SHIP, FERRY, CONTAINER_SHIP, TUG]);
