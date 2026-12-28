// camera.js — the airplane's camera offsets (#106), declared on the module next to its modelId.
// Pure data. The cockpit eye is the one place the view reads today's cockpit camera from
// (js/view/aircraft-mesh.js COCKPIT_EYE). Local frame: x right, y up, the nose along -z.

/** @type {Readonly<import('../../../types/contracts.js').CameraOffsets>} */
export const AIRPLANE_CAMERA = Object.freeze({
  /** Where the pilot's eye sits, in metres. */
  cockpit: Object.freeze({ x: 0, y: 2.5, z: -2.6 }),
  chase: Object.freeze({ distance: 20, azimuthDeg: 180, elevationDeg: 12, lookUp: 4 }),
  side: Object.freeze({ distance: 18, azimuthDeg: -90, elevationDeg: 8, lookUp: 1 }),
  topDown: Object.freeze({ distance: 60, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  // The box plane (aircraft-mesh.js): 10 m wing, nose to tail -5 .. 4.1 m, wheels at y = 0, fin top 3.3 m.
  bounds: Object.freeze({ min: Object.freeze({ x: -5, y: 0, z: -5 }), max: Object.freeze({ x: 5, y: 3.3, z: 4.1 }) }),
});
