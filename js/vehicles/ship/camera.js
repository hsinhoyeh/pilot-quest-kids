// camera.js — the ship's camera offsets (#106), declared on the module next to its modelId.
// Pure data. The bridge eye is the one place the view reads today's bridge camera from
// (js/view/ship-mesh.js BRIDGE_EYE). Local frame: x right, y up, the bow along -z, the
// waterline at y = 0. #108 tunes the outside views for the harbor and the docks.

import { TUNING } from './dynamics.js';

/** @type {Readonly<import('../../../types/contracts.js').CameraOffsets>} */
export const SHIP_CAMERA = Object.freeze({
  /** Where the captain's eye sits on the bridge, in metres. */
  cockpit: Object.freeze({ x: 0, y: 17.5, z: -11.5 }),
  // Chase: 110 m behind and 12° up, looking 26 m above the keel line, so the 80 m hull stands
  // in the lower third of the picture (its origin about 70% down, the whole hull in frame).
  chase: Object.freeze({ distance: 110, azimuthDeg: 180, elevationDeg: 12, lookUp: 26 }),
  side: Object.freeze({ distance: 120, azimuthDeg: -90, elevationDeg: 10, lookUp: 8 }),
  topDown: Object.freeze({ distance: 260, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  // The hull (80 m × 20 m, the dynamics' TUNING), keel at -4 m, mast top at 25 m (ship-mesh.js).
  bounds: Object.freeze({
    min: Object.freeze({ x: -TUNING.halfBeam, y: -4, z: -TUNING.halfLength }),
    max: Object.freeze({ x: TUNING.halfBeam, y: 25, z: TUNING.halfLength }),
  }),
});
