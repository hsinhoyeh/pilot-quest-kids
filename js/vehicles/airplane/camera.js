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

/**
 * The A350-1000's camera offsets (vehicle models, M1). Its mesh (js/view/models/a350-mesh.js) is
 * about twice the box plane's size, so the outside views stand farther back and the eye sits just
 * above the nose, as the box plane's eye sits just above its fuselage.
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
export const A350_CAMERA = Object.freeze({
  cockpit: Object.freeze({ x: 0, y: 3.4, z: -6.4 }),
  chase: Object.freeze({ distance: 36, azimuthDeg: 180, elevationDeg: 12, lookUp: 5 }),
  side: Object.freeze({ distance: 34, azimuthDeg: -90, elevationDeg: 8, lookUp: 2 }),
  topDown: Object.freeze({ distance: 90, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  // The A350-1000 mesh: 16 m wing span, nose to tail -8 .. 8 m, wheels at y = 0, fin top 7 m.
  bounds: Object.freeze({ min: Object.freeze({ x: -8, y: 0, z: -8 }), max: Object.freeze({ x: 8, y: 7, z: 8 }) }),
});

/**
 * The A380's camera offsets (#148). Its mesh (js/view/models/a380-mesh.js) is about 1.25 times the
 * A350-1000's length and span, so the outside views stand that much farther back; the eye sits
 * just above the nose, as the A350-1000's does.
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
export const A380_CAMERA = Object.freeze({
  cockpit: Object.freeze({ x: 0, y: 4.6, z: -8.2 }),
  chase: Object.freeze({ distance: 45, azimuthDeg: 180, elevationDeg: 12, lookUp: 6 }),
  side: Object.freeze({ distance: 42, azimuthDeg: -90, elevationDeg: 8, lookUp: 2.5 }),
  topDown: Object.freeze({ distance: 112, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  // The A380 mesh: 20 m wing span, nose to tail -10 .. 10 m, wheels at y = 0, fin top 9 m.
  bounds: Object.freeze({ min: Object.freeze({ x: -10, y: 0, z: -10 }), max: Object.freeze({ x: 10, y: 9, z: 10 }) }),
});

/**
 * The propeller plane's camera offsets (#150). Its mesh (js/view/models/prop-mesh.js) is about the
 * box plane's size, so the side and top-down views stand where the box plane's do; the chase view
 * stands 2 m farther back, which its 11 m wing needs to stay in frame when the plane banks. The eye
 * sits just above the nose, in front of the high wing.
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
export const PROP_CAMERA = Object.freeze({
  cockpit: Object.freeze({ x: 0, y: 2.2, z: -2.2 }),
  chase: Object.freeze({ ...AIRPLANE_CAMERA.chase, distance: 22 }),
  side: AIRPLANE_CAMERA.side,
  topDown: AIRPLANE_CAMERA.topDown,
  // The propeller plane mesh: 11 m wing span, spinner tip to tail -4.5 .. 4 m, wheels at y = 0, fin top 2.9 m.
  bounds: Object.freeze({ min: Object.freeze({ x: -5.5, y: 0, z: -4.5 }), max: Object.freeze({ x: 5.5, y: 2.9, z: 4 }) }),
});

/**
 * The 747's camera offsets (#149). Its mesh (js/view/models/b747-mesh.js) is 18 m long and 18 m
 * across; the outside views stand back far enough to keep all of it in frame
 * (test/camera-pose.test.js, e2e/models.spec.js), and the eye sits up on the hump over the nose,
 * where the 747's flight deck is.
 * @type {Readonly<import('../../../types/contracts.js').CameraOffsets>}
 */
export const B747_CAMERA = Object.freeze({
  cockpit: Object.freeze({ x: 0, y: 4.3, z: -7.4 }),
  chase: Object.freeze({ distance: 41, azimuthDeg: 180, elevationDeg: 12, lookUp: 5.5 }),
  side: Object.freeze({ distance: 38, azimuthDeg: -90, elevationDeg: 8, lookUp: 2.2 }),
  topDown: Object.freeze({ distance: 101, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  // The 747 mesh: 18 m wing span, nose to tail -9 .. 9 m, wheels at y = 0, fin top 8 m.
  bounds: Object.freeze({ min: Object.freeze({ x: -9, y: 0, z: -9 }), max: Object.freeze({ x: 9, y: 8, z: 9 }) }),
});
