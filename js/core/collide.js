// collide.js — does a vehicle's body touch a solid building (docs/architecture/building-crash.md,
// decision 2)? Pure, and generic over what it tests: anything with a place, a bounding cylinder
// and solids. Contract slice C0: the signatures are final, `firstHit` never hits; C2 builds the
// broad phase, the separating-axis test and the turned body.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').Building} Building */
/** @typedef {import('../../types/contracts.js').CameraOffsets} CameraOffsets */
/** @typedef {import('../../types/contracts.js').Solid} Solid */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */

/**
 * What a body can hit: a building, or later anything else with these three.
 * @typedef {Pick<Building, 'pos' | 'bound' | 'solids'>} Collidable
 */

/**
 * A vehicle's body: an oriented box in sim axes (x east, y up, z north), metres.
 * @typedef {object} Body
 * @property {Vec3} c its centre in the world
 * @property {readonly [Vec3, Vec3, Vec3]} axes its unit axes: the mesh's right, up and nose
 * @property {Vec3} half its half sizes along `axes`, in that order
 */

/**
 * The work one or more `firstHit` calls did, added up (the per-step budget is counted, not timed).
 * @typedef {object} HitCount
 * @property {number} broad buildings checked by their bounding cylinder
 * @property {number} axes axes a solid was projected on
 */

/**
 * The model's declared mesh box (`cameraOffsets.bounds`: x right, y up, the nose along -z) where
 * the vehicle is. C0: the box is not turned yet; C2 turns it by heading, pitch and bank exactly
 * as the view turns the mesh.
 * STUB until #262: the axes are always the world's.
 * @param {CameraOffsets['bounds']} bounds
 * @param {BaseVehicleState} state
 * @returns {Body}
 */
export function bodyOf(bounds, state) {
  const { min, max } = bounds;
  return {
    c: {
      x: state.pos.x + (min.x + max.x) / 2,
      y: state.pos.y + (min.y + max.y) / 2,
      z: state.pos.z - (min.z + max.z) / 2,
    },
    axes: [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }],
    half: { x: (max.x - min.x) / 2, y: (max.y - min.y) / 2, z: (max.z - min.z) / 2 },
  };
}

/**
 * The first building the body touches, the solid of it that was hit, and a point on or in the
 * building next to the vehicle; null when it touches none.
 * STUB until #262: always null.
 * @template {Collidable} B
 * @param {readonly B[]} _buildings
 * @param {Body} _body
 * @param {HitCount} [_count] when given, the work done is added to it
 * @returns {{ readonly building: B; readonly solid: Solid; readonly at: Vec3 } | null}
 */
export function firstHit(_buildings, _body, _count) {
  return null;
}
